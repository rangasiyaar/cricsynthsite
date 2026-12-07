"""MatchSynth Lab suggestions: for each preset tab, the preset recent real matches point to (never our simulations).

Written into the match's venue file (venue_intel.py → data/publish/venue/<id>.json, Pro-locked with it) as
    "suggest": {"items": [{"group", "id", "why", ...}], "basis": {...}}
and read by the Lab (app/lib/lab.ts suggestions()), which marks those presets "Suggested".

Each tab reads the last 5: the ground's last 5 matches (Pitch, Weather, Toss), each player's last 5 innings or matches
against their usual level (Batting, Bowling), and both sides' and the ground's last 5 (Match scripts), and suggests the
preset closest to what happened. Only a lack of data leaves a tab without a suggestion.

    Pitch     boundaries, wickets and spin's share of wickets in the ground's last 5 v the average ground
    Weather   (no forecast feed) how much faster the side batting second scored, and chase wins: dew / light dew
    Toss      the call most toss winners made in the last 5 here, marked on both sides' presets
    Batting   per side: the part of the order furthest from its usual level over the last 5 innings
    Bowling   per side: seam or spin, whichever outdid its usual level more; else the attack off its lengths; the
              lead bowler first when he sat out both of the side's last 2 matches
    Scripts   the script that happened most often (at least twice) against its usual rate in the format
Preset ids match app/lib/lab.ts buildPresets.
"""
from __future__ import annotations

import logging
import math
from bisect import bisect_left
from collections import defaultdict
from datetime import date, timedelta

import numpy as np

from cricsim.venue_intel import NOT_BOWLER, NOT_OUT, PHASES, YEARS, _tbl

log = logging.getLogger(__name__)

FAMILIES = {"T20": ("T20", "T10", "HUNDRED"), "OD": ("OD",)}
SPIN = {"off_spin", "leg_spin", "left_arm_orthodox", "left_arm_wrist", "slow"}
PACE = {"pace_right", "pace_left"}

RECENT_MATCHES = 5       # the ground's last matches read for Pitch, Weather and Toss
LAST = 5                 # a player's / side's last innings or matches
USUAL = 25               # and the ones before, for a player's usual level
MIN_USUAL_PLAYER = 5
SIDE_OVERLAP = 6         # a past match is this side's when at least 6 of today's XI played in it together


def pct(x: float) -> str:
    return f"{'+' if x >= 0 else '−'}{abs(round(100 * x))}%"


# ── pure rules: the last 5 in, the closest preset and its evidence out (unit-tested on their own) ────────────────────

# each pitch preset's direction: (boundary rate, wicket rate, spin share of wickets), as in lab.ts
PITCH_SHAPES = {"flat": (0.25, -0.15, 0), "slow": (-0.18, 0.05, 0), "twopaced": (-0.1, 0.15, 0),
                "green": (-0.08, 0.15, -0.15), "turner": (-0.12, 0.1, 0.2), "grip": (-0.1, 0, 0.12),
                "sporting": (0, 0.12, 0), "bounce": (0.1, 0, -0.12)}


def pitch_pick(last: list[dict], norm: dict) -> dict | None:
    """The ground's last matches ({"balls", "boundaries", "wickets", "spin_wk", "pace_wk"}) against the format's
    norm ({"b", "w", "s"}: boundary and wicket rate per ball, spin share of wickets): the preset closest in shape."""
    last = [m for m in last if m["balls"] >= 60]
    if len(last) < 3 or not norm:
        return None
    balls = sum(m["balls"] for m in last)
    b = sum(m["boundaries"] for m in last) / balls / norm["b"] - 1
    w = sum(m["wickets"] for m in last) / balls / norm["w"] - 1
    kw = sum(m["spin_wk"] + m["pace_wk"] for m in last)
    sp = sum(m["spin_wk"] for m in last) / kw if kw else norm["s"]
    x = (b, w, sp - norm["s"])
    pid = min(PITCH_SHAPES, key=lambda k: sum((x[i] - PITCH_SHAPES[k][i]) ** 2 for i in range(3)))
    return {"group": "Pitch", "id": pid,
            "why": f"Last {len(last)} matches here: boundaries {pct(b)}, wickets {pct(w)} against the average ground; "
                   f"spin took {round(100 * sp)}% of the wickets (usually {round(100 * norm['s'])}%)."}


def dew_pick(last: list[tuple[bool, float]]) -> dict | None:
    """The ground's last chases: (chasing side won, second-innings minus first-innings runs per over)."""
    if len(last) < 3:
        return None
    rr = sum(d for _, d in last) / len(last)
    won = sum(c for c, _ in last)
    if rr >= 0.8 or (rr >= 0.4 and won / len(last) >= 0.6):
        pid = "dew"
    elif rr >= 0.2 or won / len(last) >= 0.6:
        pid = "dewlight"
    else:
        return None
    gap = f"{abs(rr):.1f} an over {'faster' if rr >= 0 else 'slower'}"
    return {"group": "Weather", "id": pid,
            "why": f"Last {len(last)} matches here: the side batting second scored {gap} than the side batting first, "
                   f"and chasing sides won {won} of {len(last)}."}


def toss_pick(decisions: list[str], weather: str | None, pitch: str | None) -> list[dict]:
    """The call most toss winners made in the ground's last matches ("bat" / "field"). Marked for both sides."""
    n = len(decisions)
    if n < 3:
        return []
    bat = sum(d == "bat" for d in decisions)
    if bat * 2 < n:
        ids, call = ("chasedew0", "chasedew1"), f"chose to bowl first {n - bat} times in the last {n} here"
    elif pitch in ("turner", "grip"):
        ids, call = ("defturn0", "defturn1"), f"chose to bat first {bat} times in the last {n} here, and spin has been taking wickets"
    else:
        ids, call = ("bat0", "bat1"), f"chose to bat first {bat} times in the last {n} here"
    return [{"group": "Toss", "id": i, "toss": True, "why": f"Toss winners {call}. Who wins the toss is open."} for i in ids]


SEGMENTS = [  # (preset prefix, slice of the batting order, direction, words)
    ("open", slice(0, 2), 1, "Openers"),
    ("collapse", slice(0, 3), -1, "Nos. 1 to 3"),
    ("middle", slice(3, 6), -1, "Nos. 4 to 6"),
    ("finish", slice(4, 7), 1, "Nos. 5 to 7"),
    ("deep", slice(0, 7), 1, "The top 7"),
]


def batting_pick(k: int, team: str, order: list[str], form: dict[str, tuple[float, int, float]],
                 names: dict[str, str]) -> dict | None:
    """form: id → (runs in the last ≤5 innings, innings, usual runs an innings). The part of the order that has moved
    furthest from its usual level, in the direction its preset goes (in form for "openers fire", out of form for
    "top order fails")."""
    best = None
    for pre, sl, sign, words in SEGMENTS:
        ids = order[sl]
        have = [i for i in ids if i in form and form[i][1] >= 3]
        if len(ids) < (2 if pre == "open" else 3) or len(have) < max(2, len(ids) - 1):
            continue
        got, cnt = sum(form[i][0] for i in have), sum(form[i][1] for i in have)
        exp = sum(form[i][1] * form[i][2] for i in have)
        if exp <= 0 or got <= 0:
            continue
        move = sign * math.log(got / exp) * (0.8 if pre == "deep" else 1)       # the whole order: a slightly smaller step
        if move > 0 and (best is None or move > best[0]):
            who = " and ".join(names.get(i, "?") for i in have) if len(have) <= 2 else words.lower() if pre == "deep" else words
            best = (move, {"group": "Batting", "id": f"{pre}{k}", "team": k,
                           "why": f"{team}: {who} {'have' if len(have) > 1 else 'has'} made {got / cnt:.0f} runs an innings over "
                                  f"their last 5, usually {exp / cnt:.0f}."})
    return best and best[1]


def bowling_pick(k: int, team: str, attack: list[tuple[str, str]], form: dict[str, dict], lead: str | None,
                 lead_missed: int) -> dict | None:
    """attack: (id, kind). form: id → {"balls", "runs", "wkts", "u_rpb", "u_wpb"} (last ≤5 matches, usual rates per
    ball). Seam or spin, whichever has outdone its usual level more; the attack off its lengths when neither has; the
    lead bowler first when he sat out both of the side's last 2 matches."""
    if lead and lead_missed >= 2:
        return {"group": "Bowling", "id": f"injured{k}", "team": k, "player": lead,
                "why": f"{team}: their leading wicket-taker in our forecast didn't play in either of their last 2 matches."}

    def tot(ids):
        rows = [form[i] for i in ids if i in form]
        if not rows:
            return None
        balls = sum(r["balls"] for r in rows)
        return {"balls": balls, "runs": sum(r["runs"] for r in rows), "wkts": sum(r["wkts"] for r in rows),
                "u_runs": sum(r["balls"] * r["u_rpb"] for r in rows), "u_wkts": sum(r["balls"] * r["u_wpb"] for r in rows)}

    best = None
    for pre, kinds, words in (("pacefire", PACE, "seamers"), ("spinfire", SPIN, "spinners")):
        t = tot([i for i, kd in attack if kd in kinds])
        if t and t["balls"] >= 60 and t["u_wkts"] > 0:
            score = math.log(max(t["wkts"], 0.5) / t["u_wkts"]) - math.log(t["runs"] / t["u_runs"])
            if best is None or score > best[0]:
                best = (score, {"group": "Bowling", "id": f"{pre}{k}", "team": k,
                                "why": f"{team}: their {words} took {t['wkts']} wickets at {6 * t['runs'] / t['balls']:.1f} an over in "
                                       f"their last 5 matches; their usual rates give {t['u_wkts']:.0f} at {6 * t['u_runs'] / t['balls']:.1f}."})
    if best and best[0] > 0:
        return best[1]
    t = tot([i for i, _ in attack])
    if not t or t["balls"] < 60:
        return None
    return {"group": "Bowling", "id": f"hit{k}", "team": k,
            "why": f"{team}: the attack went at {6 * t['runs'] / t['balls']:.1f} an over with {t['wkts']} wickets in its last 5 "
                   f"matches; its usual rates give {6 * t['u_runs'] / t['balls']:.1f} and {t['u_wkts']:.0f}."}


# Match scripts: (phrase, which innings it is about: 0 either, 1 batting first, 2 chasing). Ids as in lab.ts.
SCRIPTS = {
    "flyer": ("got through the powerplay without losing a wicket, scoring fast", 0),
    "ppcollapse": ("lost 3 or more wickets in the powerplay", 0),
    "fivedown": ("were five down inside the first third of the innings", 0),
    "squeeze": ("had wickets in hand but scored slowly through the middle overs", 1),
    "launch": ("were two down or better with a quarter of the innings left", 1),
    "rescue": ("were seven down with a third of the innings left", 1),
    "bigtarget": ("made a big first-innings total", 1),
    "lowtotal": ("made a small first-innings total", 1),
    "trouble": ("were five down by halfway in the chase", 2),
    "lastover": ("took the chase into the final over", 2),
}
ROLE = {0: "innings", 1: "innings batting first", 2: "chases"}


def script_pick(sources: list[tuple[str, dict[str, list[bool]]]], base: dict[str, float]) -> dict | None:
    """sources: (who, event → its last innings, True when it happened); who is a side's name, or "" for the ground's
    last matches. The script that happened most often against how often it happens in the format (at least twice)."""
    best = None
    for who, ev in sources:
        for e, xs in ev.items():
            p, n, c = base.get(e), len(xs), sum(xs)
            if not p or n < 3 or c < 2:
                continue
            lift = c / n / p
            if best is None or lift > best[0]:
                phrase, role = SCRIPTS[e]
                usual = f"usually about 1 in {max(2, round(1 / p))}"
                if who:
                    why = f"{who} {phrase} in {c} of their last {n} {ROLE[role]} ({usual})."
                else:
                    side = {0: "sides", 1: "sides batting first", 2: "chasing sides"}[role]
                    why = f"In {c} of the last {n} {'innings' if role == 0 else 'matches'} at this ground, {side} {phrase} ({usual})."
                best = (lift, {"group": "Match scripts", "id": e, "why": why})
    return best and best[1]


# ── data ───────────────────────────────────────────────────────────────────────────────────────────────────────────

class SuggestData:
    """Loaded once for all published matches: every listed player's innings and spells match by match, the matches
    they played in (and for which side), and per format the base rates of the match-script events."""

    def __init__(self, g, players: set[str]):
        self.g, self.con, self.p = g, g.con, g.p
        self._base: dict = {}
        self.bat: dict[str, list] = defaultdict(list)      # id → [(date, family, runs)]
        self.bowl: dict[str, list] = defaultdict(list)     # id → [(date, family, balls, runs, wkts)]
        self.played: dict[str, list] = defaultdict(list)   # id → [(date, match, format, team)]
        if not players:
            return
        ids = ", ".join("'" + p.replace("'", "''") + "'" for p in players)
        fam = "CASE WHEN format = 'OD' THEN 'OD' ELSE 'T20' END"
        d = _tbl(self.p, "deliveries")
        for pid, day, f, runs in self.con.execute(f"""
                SELECT batter_id, match_date, {fam}, sum(runs_batter) FROM {d}
                WHERE batter_id IN ({ids}) AND NOT is_super_over AND format IN ('T20','T10','HUNDRED','OD')
                GROUP BY batter_id, match_id, match_date, 3 ORDER BY match_date""").fetchall():
            self.bat[pid].append((day, f, int(runs)))
        for pid, day, f, balls, runs, wk in self.con.execute(f"""
                SELECT bowler_id, match_date, {fam}, sum(CASE WHEN is_legal THEN 1 ELSE 0 END),
                       sum(runs_total - coalesce(byes, 0) - coalesce(legbyes, 0)),
                       sum(CASE WHEN is_wicket AND coalesce(wicket_kind, '') NOT IN {NOT_BOWLER} THEN 1 ELSE 0 END)
                FROM {d} WHERE bowler_id IN ({ids}) AND NOT is_super_over AND format IN ('T20','T10','HUNDRED','OD')
                GROUP BY bowler_id, match_id, match_date, 3 ORDER BY match_date""").fetchall():
            if balls:
                self.bowl[pid].append((day, f, int(balls), int(runs), int(wk)))
        for pid, day, mid, f, team in self.con.execute(f"""
                SELECT mp.player_id, m.match_date, m.match_id, m.format, mp.team
                FROM {_tbl(self.p, 'match_players')} mp JOIN {_tbl(self.p, 'matches')} m USING (match_id)
                WHERE mp.player_id IN ({ids}) ORDER BY m.match_date""").fetchall():
            self.played[pid].append((day, mid, f, team))

    # recent v usual for one player, strictly before `day`, in one format family
    def batter(self, pid: str, fam: str, day: date) -> tuple[float, int, float, float] | None:
        rows = [r[2] for r in self.bat.get(pid, []) if r[1] == fam and r[0] < day]
        if len(rows) < LAST + MIN_USUAL_PLAYER:
            return None
        recent, usual = rows[-LAST:], rows[-LAST - USUAL:-LAST]
        return float(sum(recent)), len(recent), float(np.mean(usual)), max(float(np.std(usual, ddof=1)), 5.0)

    def bowler(self, pid: str, fam: str, day: date) -> dict | None:
        rows = [r for r in self.bowl.get(pid, []) if r[1] == fam and r[0] < day]
        if len(rows) < LAST + MIN_USUAL_PLAYER:
            return None
        recent, usual = rows[-LAST:], rows[-LAST - USUAL:-LAST]
        ub = sum(r[2] for r in usual)
        if not ub:
            return None
        u_rpb, u_wpb = sum(r[3] for r in usual) / ub, max(sum(r[4] for r in usual), 0.5) / ub
        # spread per match of what the usual rates don't explain (a spell of 24 balls against one of 12)
        sd_r = float(np.std([r[3] - r[2] * u_rpb for r in usual], ddof=1))
        sd_w = float(np.std([r[4] - r[2] * u_wpb for r in usual], ddof=1))
        return {"n": len(recent), "balls": sum(r[2] for r in recent), "runs": sum(r[3] for r in recent),
                "wkts": sum(r[4] for r in recent), "u_rpb": u_rpb, "u_wpb": u_wpb,
                "sd_r": max(sd_r, 4.0), "sd_w": max(sd_w, 0.5)}

    def side_matches(self, xi: list[str], fmts: tuple[str, ...], day: date, n: int) -> list[tuple[str, str]]:
        """The side's last n matches before `day` (match id, the side's team name there): those where at least
        SIDE_OVERLAP of today's XI played together for one team."""
        count: dict[tuple[str, str], int] = defaultdict(int)
        when: dict[str, date] = {}
        for p in xi:
            for d, mid, f, team in self.played.get(p, []):
                if f in fmts and d < day:
                    count[(mid, team)] += 1
                    when[mid] = d
        hits = sorted((k for k, c in count.items() if c >= SIDE_OVERLAP), key=lambda k: when[k[0]], reverse=True)
        return hits[:n]

    def ground(self, vid: str | None, fmt: str, gender: str, since: date, until: date) -> list[dict]:
        """The ground's matches, newest first: per match the pitch counts, the toss, and how the chase went."""
        d, a = _tbl(self.p, "deliveries"), self.g.attrs
        pp, _, _ = PHASES.get(fmt, PHASES["T20"])
        kind = (f"LEFT JOIN {a} a ON a.player_id = d.bowler_id", "a.bowling_kind") if a else ("", "NULL")
        rows = self.con.execute(f"""
            SELECT d.match_id, any_value(d.match_date),
                   sum(CASE WHEN d.is_legal THEN 1 ELSE 0 END),
                   sum(CASE WHEN d.is_legal AND d.runs_batter IN (4, 6) AND NOT coalesce(d.non_boundary, false) THEN 1 ELSE 0 END),
                   sum(CASE WHEN d.is_wicket AND coalesce(d.wicket_kind, '') NOT IN {NOT_OUT} THEN 1 ELSE 0 END),
                   sum(CASE WHEN d.is_wicket AND coalesce(d.wicket_kind, '') NOT IN {NOT_BOWLER} AND {kind[1]} = 'pace' THEN 1 ELSE 0 END),
                   sum(CASE WHEN d.is_wicket AND coalesce(d.wicket_kind, '') NOT IN {NOT_BOWLER} AND {kind[1]} IS NOT NULL
                            AND {kind[1]} <> 'pace' THEN 1 ELSE 0 END),
                   sum(CASE WHEN d.innings_no = 1 AND d.legal_balls_before < $cap THEN d.runs_total ELSE 0 END),
                   sum(CASE WHEN d.innings_no = 1 AND d.legal_balls_before < $cap AND d.is_legal THEN 1 ELSE 0 END),
                   sum(CASE WHEN d.innings_no = 2 AND d.legal_balls_before < $cap THEN d.runs_total ELSE 0 END),
                   sum(CASE WHEN d.innings_no = 2 AND d.legal_balls_before < $cap AND d.is_legal THEN 1 ELSE 0 END)
            FROM {_tbl(self.p, 'deliveries')} d {kind[0]}
            WHERE d.format = '{fmt}' AND d.gender = '{gender}' {"AND d.venue_id = $v" if vid else ""} AND d.match_date >= DATE '{since}'
              AND d.match_date < DATE '{until}' AND NOT d.is_super_over AND d.innings_no <= 2
            GROUP BY d.match_id""", {"cap": self._chase_cap(fmt), **({"v": vid} if vid else {})}).fetchall()
        meta = {r[0]: r[1:] for r in self.con.execute(f"""
            SELECT m.match_id, m.toss_decision, m.winner, m.method, i1.team
            FROM {_tbl(self.p, 'matches')} m JOIN {_tbl(self.p, 'innings')} i1
              ON i1.match_id = m.match_id AND i1.innings_no = 1 AND NOT i1.is_super_over
            WHERE {"m.venue_id = $v AND" if vid else ""} m.format = '{fmt}' AND m.gender = '{gender}' AND m.match_date >= DATE '{since}'
              AND m.match_date < DATE '{until}'""", {"v": vid} if vid else {}).fetchall()}
        out = []
        for mid, day, balls, b4, wk, pw, sw, r1, b1, r2, b2 in rows:
            toss, winner, method, first = meta.get(mid, (None, None, None, None))
            out.append({"match": mid, "day": day, "balls": int(balls), "boundaries": int(b4), "wickets": int(wk), "pace_wk": int(pw),
                        "spin_wk": int(sw), "toss": toss,
                        "chase": None if method or not winner or not b1 or not b2 or b2 < 30
                        else (winner != first, 6 * r2 / b2 - 6 * r1 / b1)})
        out.sort(key=lambda m: m["day"], reverse=True)
        return out

    def norm(self, fmt: str, gender: str, today: date) -> dict:
        """The format's average ground over the last 2 years: boundary and wicket rate per ball, spin share of wickets."""
        key = ("norm", fmt, gender)
        if key not in self._base:
            ms = self.ground(None, fmt, gender, today - timedelta(days=730), today)
            balls, kw = sum(m["balls"] for m in ms), sum(m["spin_wk"] + m["pace_wk"] for m in ms)
            self._base[key] = ({"b": sum(m["boundaries"] for m in ms) / balls, "w": sum(m["wickets"] for m in ms) / balls,
                                "s": sum(m["spin_wk"] for m in ms) / kw if kw else 0.35} if balls > 5000 else {})
        return self._base[key]

    @staticmethod
    def _chase_cap(fmt: str) -> int:
        """Compare the innings over the overs most chases still reach (first 70%), so a short chase doesn't skew it."""
        return round(PHASES.get(fmt, PHASES["T20"])[2] * 6 * 0.7)

    def innings_stats(self, fmt: str, match_ids: list[str] | None = None, since: date | None = None,
                      until: date | None = None, gender: str = "male") -> list[tuple]:
        """Per batting innings: (match, team, innings no, powerplay runs, powerplay wickets, wickets by a third of the
        overs, runs and wickets by 60%, wickets by 65%, wickets by 75%, wickets by halfway, total, last over reached,
        runs before the final over, target)."""
        if match_ids is not None and not match_ids:
            return []
        pp, _, last = PHASES.get(fmt, PHASES["T20"])
        cut = lambda share: max(1, round(last * share))
        wk = f"d.is_wicket AND coalesce(d.wicket_kind, '') NOT IN {NOT_OUT}"
        w_by = lambda o: f'sum(CASE WHEN d."over" < {o} AND {wk} THEN 1 ELSE 0 END)'
        where = (f"d.match_id IN ({', '.join(repr(m) for m in match_ids)})" if match_ids is not None
                 else f"d.format = '{fmt}' AND d.gender = '{gender}' AND d.match_date >= DATE '{since}' AND d.match_date < DATE '{until}'")
        rows = self.con.execute(f"""
            SELECT d.match_id, i.team, d.innings_no,
                   sum(CASE WHEN d."over" < {pp} THEN d.runs_total ELSE 0 END), {w_by(pp)}, {w_by(cut(0.35))},
                   sum(CASE WHEN d."over" < {cut(0.6)} THEN d.runs_total ELSE 0 END), {w_by(cut(0.6))},
                   {w_by(cut(0.65))}, {w_by(cut(0.75))}, {w_by(cut(0.5))},
                   any_value(i.runs), max(d."over"),
                   sum(CASE WHEN d."over" < {last - 1} THEN d.runs_total ELSE 0 END), any_value(i.target_runs)
            FROM {_tbl(self.p, 'deliveries')} d JOIN {_tbl(self.p, 'innings')} i
              ON i.match_id = d.match_id AND i.innings_no = d.innings_no AND NOT i.is_super_over
            WHERE {where} AND NOT d.is_super_over AND d.innings_no <= 2
            GROUP BY d.match_id, d.innings_no, i.team""").fetchall()
        return [r for r in rows if r[12] is not None and r[12] >= pp - 1]       # the innings lasted the powerplay

    def events(self, fmt: str, gender: str, row: tuple) -> dict[str, bool]:
        """Which match scripts one innings matches (only the scripts about its innings: batting first or chasing)."""
        th = self._base.get(("th", fmt, gender))
        if not th:
            return {}
        last = PHASES.get(fmt, PHASES["T20"])[2]
        _, _, inn, ppr, ppw, w35, r60, w60, w65, w75, w50, total, top, before_last, target = row
        out = {"flyer": ppw == 0 and ppr >= th["fast"], "ppcollapse": ppw >= 3, "fivedown": w35 >= 5}
        if inn == 1:
            out |= {"squeeze": w60 <= 3 and r60 <= th["slow"] and top >= round(last * 0.6) - 1, "launch": w75 <= 2 and top >= round(last * 0.75) - 1,
                    "rescue": w65 >= 7, "bigtarget": total is not None and total >= th["big"],
                    "lowtotal": total is not None and total <= th["low"]}
        else:
            need = (target or 0) - before_last
            out |= {"trouble": w50 >= 5, "lastover": bool(target) and top >= last - 1 and 1 <= need <= (10 if last >= 40 else 12)}
        return out

    def base_rates(self, fmt: str, gender: str, today: date) -> dict[str, float]:
        """Each script's rate in the format over the last 2 years (and the thresholds for fast, slow, big, small)."""
        key = (fmt, gender)
        if key not in self._base:
            rows = self.innings_stats(fmt, since=today - timedelta(days=730), until=today, gender=gender)
            self._base[key] = {}
            first = [r for r in rows if r[2] == 1 and r[11] is not None]
            held = [r[6] for r in first if r[7] <= 3]
            if len(rows) >= 100 and len(first) >= 50 and len(held) >= 30:
                self._base[("th", fmt, gender)] = {"fast": float(np.percentile([r[3] for r in rows], 75)),
                                                   "slow": float(np.percentile(held, 25)),
                                                   "big": float(np.percentile([r[11] for r in first], 80)),
                                                   "low": float(np.percentile([r[11] for r in first], 20))}
                evs = [self.events(fmt, gender, r) for r in rows]
                self._base[key] = {e: float(np.mean([x[e] for x in evs if e in x])) for e in SCRIPTS}
        return self._base[key]


def _names(pack: dict) -> dict[str, str]:
    return {pid: (row.get("name") or pid).removeprefix("new:") for pid, row in (pack.get("players") or {}).items()}


def suggest(sd: SuggestData, doc: dict, pack: dict | None, today: date | None = None) -> dict | None:
    m = doc.get("match") or {}
    vid, fmt, gender = m.get("venue_id"), m.get("format") or "T20", m.get("gender") or "male"
    if not pack:
        return None
    today = today or date.today()
    day = min(date.fromisoformat(m["date"]) if m.get("date") else today, today)
    fam = "OD" if fmt == "OD" else "T20"
    teams = [t["name"] for t in pack.get("teams", [])]
    names = _names(pack)
    items: list[dict] = []
    basis: dict = {}

    # ground: pitch, dew, toss
    pitch = weather = None
    gm_ids: list[str] = []
    if vid:
        gm = sd.ground(vid, fmt, gender, day - timedelta(days=round(365.25 * YEARS)), day)
        basis["ground_matches"] = len(gm)
        gm_ids = [x["match"] for x in gm[:RECENT_MATCHES]]
        if gm:
            pitch = pitch_pick(gm[:RECENT_MATCHES], sd.norm(fmt, gender, today))
            weather = dew_pick([x["chase"] for x in gm if x["chase"]][:RECENT_MATCHES])
            items += [x for x in (pitch, weather) if x]
            items += toss_pick([x["toss"] for x in gm[:RECENT_MATCHES] if x["toss"] in ("bat", "field")],
                               weather and weather["id"], pitch and pitch["id"])

    # sides: batting by part of the order, bowling by type, match scripts
    lead = _lead_bowlers(doc)
    base = sd.base_rates(fmt, gender, today)
    sides = []
    for k, team in enumerate(teams):
        bat = next((b for b in pack.get("batting", []) if b.get("team") == k), None)
        field = next((b for b in pack.get("batting", []) if b.get("team") == 1 - k), None)
        order = list(bat["order"]) if bat else []
        form = {p: f for p in order if (f := sd.batter(p, fam, day))}
        b = batting_pick(k, team, order, form, names)
        if b:
            items.append(b)
        attack = []
        if field:
            for j, pid in enumerate(field.get("bowlers", [])):
                if sum((field.get("bowlWeights") or [[]] * (j + 1))[j] or []) > 0.5:
                    attack.append((pid, (field.get("bowlerKinds") or [])[j] if j < len(field.get("bowlerKinds") or []) else ""))
        bform = {p: f for p, _ in attack if (f := sd.bowler(p, fam, day))}
        recent = sd.side_matches(order, FAMILIES[fam], day, LAST)
        ld = lead.get(k)
        missed = 0
        if ld and not m.get("xis"):
            last2 = recent[:2]
            played = {mid for _, mid, _, _ in sd.played.get(ld, [])}
            missed = sum(mid not in played for mid, _ in last2) if len(last2) == 2 else 0
        bw = bowling_pick(k, team, attack, bform, ld, missed)
        if bw:
            items.append(bw)
        same = sd.side_matches(order, (fmt,), day, LAST)
        if same and base:
            rows = {(r[0], r[1]): r for r in sd.innings_stats(fmt, [mid for mid, _ in same])}
            sides.append((team, _events([sd.events(fmt, gender, rows[x]) for x in same if x in rows])))
    if gm_ids and base:                                       # the ground's last matches: either side
        sides.append(("", _events([sd.events(fmt, gender, r) for r in sd.innings_stats(fmt, gm_ids)])))
    s = script_pick(sides, base)
    if s:
        items.append(s)
    return {"items": items, "basis": basis, "as_of": str(day)}


def _events(hist: list[dict[str, bool]]) -> dict[str, list[bool]]:
    """event → whether it happened, over the innings each script is about."""
    return {e: [h[e] for h in hist if e in h] for e in SCRIPTS}


def _lead_bowlers(doc: dict) -> dict[int, str]:
    """Each side's leading wicket-taker in the published forecast (as the Lab's "without their lead bowler")."""
    out = {}
    for k, t in enumerate((doc.get("summary") or {}).get("teams", [])):
        rows = [p for p in t.get("players", []) if ((p.get("bowling") or {}).get("p_bowls") or 0) > 0.25]
        if rows:
            out[k] = max(rows, key=lambda p: ((p["bowling"].get("wickets") or {}).get("mean") or 0))["id"]
    return out
