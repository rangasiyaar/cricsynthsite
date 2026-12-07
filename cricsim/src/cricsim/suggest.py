"""MatchSynth Lab suggestions: for each preset tab, the preset recent real matches point to (never our simulations).

Written into the match's venue file (venue_intel.py → data/publish/venue/<id>.json, Pro-locked with it) as
    "suggest": {"items": [{"group", "id", "why", ...}], "basis": {...}}
and read by the Lab (app/lib/lab.ts suggestions()), which marks those presets "Suggested".

Every rule compares RECENT matches with the same ground's / player's / side's OWN usual level, never raw levels: the
forecast already knows how a ground or a player usually plays, so only a recent departure from it is new. Small
samples are shrunk towards no change and must clear a threshold; below the minimum data a tab suggests nothing.

    Pitch     the ground's last RECENT matches v its earlier ones: boundary rate, wickets per ball, spin share of wickets
    Weather   (no forecast feed) the ground's recent chases v its usual: chase wins and second-innings scoring rate
    Toss      the usual call at the ground, marked on both sides' matching presets (who wins the toss stays open)
    Batting   per side: batters' last 5 innings v their previous 25, by part of the order (the pack's batting order)
    Bowling   per side: bowlers' last 5 matches v their previous 25, seam and spin; the lead bowler sat out 2 games
    Scripts   the side's last 5 innings: an event (powerplay collapse, fast start, five down early) far above its
              usual rate in the format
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

RECENT_MATCHES = 8       # the ground's recent matches
MIN_RECENT, MIN_USUAL = 3, 6
LAST = 5                 # a player's / side's recent innings or matches
USUAL = 25               # and the ones before, for their usual level
MIN_USUAL_PLAYER = 5
SIDE_OVERLAP = 6         # a past match is this side's when at least 6 of today's XI played in it together

# A suggestion needs BOTH a big enough change and one unlikely to be chance: |z| ≥ Z against the usual spread (under
# 1% one-sided chance each). Checked on a synthetic world where nothing changes (tests/test_suggest.py null test).
Z = 2.5
Z_PLAYER = 2.6           # players' innings and spells are heavier-tailed than a normal spread: a stricter bar
SCRIPT_P = 0.01          # a match-script event's repeat: binomial tail chance against the side's usual rate
PITCH_B, PITCH_W, PITCH_S = 0.10, 0.12, 0.12      # boundary rate ±10%, wicket rate ±12%, spin share of wickets ±12 pts
DEW_RR = 0.3             # the second innings scoring 0.3 an over faster (against the first) than it usually does
TOSS_SHARE, TOSS_MIN = 0.7, 6
BAT_UP, BAT_DOWN, BAT_DEEP = 1.3, 0.7, 1.2
BOWL_UP, BOWL_HIT_ECON, BOWL_HIT_WKT = 1.3, 1.12, 0.9


def pct(x: float) -> str:
    return f"{'+' if x >= 0 else '−'}{abs(round(100 * x))}%"


def zdiff(recent: list[float], usual: list[float]) -> tuple[float, float, float]:
    """Recent mean, usual mean, and how many standard errors apart (spread taken from the usual matches)."""
    r, u = float(np.mean(recent)), float(np.mean(usual))
    sd = max(float(np.std(usual, ddof=1)) if len(usual) > 1 else 0.0, 1e-9)
    return r, u, (r - u) / (sd * math.sqrt(1 / len(recent) + 1 / len(usual)))


def tail(c: int, n: int, p: float) -> float:
    """Chance of c or more in n at rate p."""
    return sum(math.comb(n, i) * p ** i * (1 - p) ** (n - i) for i in range(c, n + 1))


# ── pure rules (numbers in, a preset id and its evidence out); unit-tested on their own ───────────────────────────────

def pitch_pick(recent: list[dict], usual: list[dict]) -> dict | None:
    """Per match (newest first): {"balls", "boundaries", "wickets", "spin_wk", "pace_wk"}."""
    recent, usual = [m for m in recent if m["balls"] >= 60], [m for m in usual if m["balls"] >= 60]
    if len(recent) < MIN_RECENT or len(usual) < MIN_USUAL:
        return None
    rb, ub, zb = zdiff([m["boundaries"] / m["balls"] for m in recent], [m["boundaries"] / m["balls"] for m in usual])
    rw, uw, zw = zdiff([m["wickets"] / m["balls"] for m in recent], [m["wickets"] / m["balls"] for m in usual])
    if not ub or not uw:
        return None
    db, dw = rb / ub - 1, rw / uw - 1
    share = lambda ms: [m["spin_wk"] / (m["spin_wk"] + m["pace_wk"]) for m in ms if m["spin_wk"] + m["pace_wk"] >= 4]
    sr, su = share(recent), share(usual)
    rs, us, zs = zdiff(sr, su) if len(sr) >= MIN_RECENT and len(su) >= MIN_USUAL else (0.0, 0.0, 0.0)
    up_b, down_b = db >= PITCH_B and zb >= Z, db <= -PITCH_B and zb <= -Z
    up_w = dw >= PITCH_W and zw >= Z
    spin_up, spin_down = rs - us >= PITCH_S and zs >= Z, us - rs >= PITCH_S and zs <= -Z
    if spin_up:
        pid = "turner" if up_w else "grip"
    elif spin_down:
        pid = "bounce" if up_b else "green"
    elif up_b:
        pid = "bounce" if up_w else "flat"
    elif down_b:
        pid = "twopaced" if up_w else "slow"
    elif up_w:
        pid = "sporting"
    else:
        return None
    bits = [f"boundaries {pct(db)}", f"wickets {pct(dw)}"]
    if spin_up or spin_down:
        bits.append(f"spin took {round(100 * rs)}% of the wickets (usually {round(100 * us)}%)")
    return {"group": "Pitch", "id": pid, "score": round(max(abs(zb), abs(zw), abs(zs)), 2),
            "why": f"Last {len(recent)} matches here: {', '.join(bits)} against this ground's usual."}


def dew_pick(recent: list[tuple[bool, float]], usual: list[tuple[bool, float]]) -> dict | None:
    """Each match: (chasing side won, second-innings minus first-innings runs per over, over the overs both reached).
    Easier batting second, beyond the ground's usual, is what dew does; chase wins back it up."""
    n = len(recent)
    if n < 5 or len(usual) < MIN_USUAL:
        return None
    rr, ur, z = zdiff([d for _, d in recent], [d for _, d in usual])
    if rr - ur < DEW_RR or z < Z:
        return None
    won = sum(c for c, _ in recent)
    p0 = (sum(c for c, _ in usual) + 5) / (len(usual) + 10)
    pid = "dew" if won / n >= 0.65 and tail(won, n, p0) <= 0.1 else "dewlight"
    gap = lambda x: f"{abs(x):.1f} an over {'faster' if x >= 0 else 'slower'}"
    return {"group": "Weather", "id": pid, "score": round(z, 2),
            "why": f"In the last {n} matches here the side batting second scored {gap(rr)} than the side batting first "
                   f"(usually {gap(ur)}), and chasing sides won {won} of {n}."}


def toss_pick(decisions: list[str], weather: str | None, pitch: str | None) -> list[dict]:
    """The usual call at the ground (recent toss decisions, "bat" / "field"). Marked for both sides."""
    n = len(decisions)
    if n < TOSS_MIN:
        return []
    bat = sum(d == "bat" for d in decisions)
    if (n - bat) / n >= TOSS_SHARE and weather in ("dew", "dewlight"):
        ids, call = ("chasedew0", "chasedew1"), f"chose to bowl first {n - bat} times in the last {n} here, and chasing has been easier"
    elif bat / n >= TOSS_SHARE:
        ids = ("defturn0", "defturn1") if pitch in ("turner", "grip") else ("bat0", "bat1")
        call = f"chose to bat first {bat} times in the last {n} here" + (", and spin has been taking more wickets" if pitch in ("turner", "grip") else "")
    else:
        return []
    return [{"group": "Toss", "id": i, "toss": True, "why": f"Toss winners {call}. Who wins the toss is open."} for i in ids]


def group_change(rows: list[tuple[float, int, float, float]]) -> tuple[float, float, float, float] | None:
    """rows: (recent total, recent count, usual per unit, usual sd per unit). The group's recent total against what its
    usual rates expect: (ratio, z, recent per unit, usual per unit)."""
    rows = [r for r in rows if r[1] > 0]
    if not rows:
        return None
    got, cnt = sum(r[0] for r in rows), sum(r[1] for r in rows)
    exp, var = sum(r[1] * r[2] for r in rows), sum(r[1] * r[3] ** 2 for r in rows)
    if exp <= 0 or var <= 0:
        return None
    return got / exp, (got - exp) / math.sqrt(var), got / cnt, exp / cnt


SEGMENTS = [  # (preset prefix, slice of the batting order, direction, threshold, words)
    ("open", slice(0, 2), 1, BAT_UP, "Openers"),
    ("collapse", slice(0, 3), -1, BAT_DOWN, "Nos. 1 to 3"),
    ("middle", slice(3, 6), -1, BAT_DOWN, "Nos. 4 to 6"),
    ("finish", slice(4, 7), 1, BAT_UP, "Nos. 5 to 7"),
    ("deep", slice(0, 7), 1, BAT_DEEP, "The top 7"),
]


def batting_pick(k: int, team: str, order: list[str], form: dict[str, tuple[float, int, float, float]],
                 names: dict[str, str]) -> dict | None:
    """form: id → (runs in the last ≤5 innings, innings, usual runs an innings, their spread). The part of the order
    furthest from its usual, past both thresholds."""
    best = None
    for pre, sl, sign, thr, words in SEGMENTS:
        ids = order[sl]
        if len(ids) < (2 if pre == "open" else 3):
            continue
        have = [i for i in ids if i in form and form[i][1] >= 3]
        if len(have) < (len(ids) if len(ids) <= 2 else len(ids) - 1):
            continue
        r = group_change([form[i] for i in have])
        if not r:
            continue
        ratio, z, now, usual = r
        if sign * (ratio - thr) < 0 or sign * z < Z_PLAYER:
            continue
        if pre == "deep" and sum(form[i][0] / form[i][1] > form[i][2] for i in have) < 5:
            continue
        if best is None or abs(z) > best[0]:
            who = " and ".join(names.get(i, "?") for i in have) if len(have) <= 2 else words.lower() if pre == "deep" else words
            best = (abs(z), {"group": "Batting", "id": f"{pre}{k}", "team": k, "score": round(abs(z), 2),
                             "why": f"{team}: {who} {'have' if len(have) > 1 else 'has'} made {now:.0f} runs an innings over "
                                    f"their last 5, usually {usual:.0f}."})
    return best and best[1]


def bowling_pick(k: int, team: str, attack: list[tuple[str, str]], form: dict[str, dict], lead: str | None,
                 lead_missed: int) -> dict | None:
    """attack: (id, kind). form: id → {"n", "balls", "runs", "wkts", "u_rpb", "u_wpb", "sd_r", "sd_w"}: the last ≤5
    matches, the usual rates per ball and the usual spread per match. lead_missed: of the side's last 2 matches, how
    many the lead bowler sat out."""
    if lead and lead_missed >= 2:
        return {"group": "Bowling", "id": f"injured{k}", "team": k, "player": lead, "score": 9.0,
                "why": f"{team}: their leading wicket-taker in our forecast didn't play in either of their last 2 matches."}

    def change(ids):
        rows = [form[i] for i in ids if i in form and form[i]["n"] >= 3]
        if not rows or len(rows) < len(ids) - 1:
            return None
        per = lambda r, key, rate, sd: (r[key], r["n"], r["balls"] / r["n"] * r[rate], r[sd])
        w = group_change([per(r, "wkts", "u_wpb", "sd_w") for r in rows])
        e = group_change([per(r, "runs", "u_rpb", "sd_r") for r in rows])
        balls = sum(r["balls"] for r in rows)
        return w and e and (w, e, sum(r["wkts"] for r in rows), balls, sum(r["runs"] for r in rows),
                            sum(r["balls"] * r["u_rpb"] for r in rows), sum(r["balls"] * r["u_wpb"] for r in rows))

    cands = []
    for pre, kinds, words in (("pacefire", PACE, "seamers"), ("spinfire", SPIN, "spinners")):
        ids = [i for i, kd in attack if kd in kinds]
        r = change(ids) if ids else None
        if r:
            (wr, wz, _, _), (er, _, _, _), wk, balls, runs, u_runs, u_wk = r
            if wr >= BOWL_UP and wz >= Z_PLAYER and er <= 1.0:
                cands.append((wz, {"group": "Bowling", "id": f"{pre}{k}", "team": k,
                              "why": f"{team}: their {words} took {wk} wickets at {6 * runs / balls:.1f} an over in their last 5 "
                                     f"matches; at their usual rates that would be {u_wk:.0f} wickets at {6 * u_runs / balls:.1f}."}))
    r = change([i for i, _ in attack]) if attack else None
    if r:
        (wr, _, _, _), (er, ez, _, _), wk, balls, runs, u_runs, u_wk = r
        if er >= BOWL_HIT_ECON and ez >= Z_PLAYER and wr <= BOWL_HIT_WKT:
            cands.append((ez, {"group": "Bowling", "id": f"hit{k}", "team": k,
                          "why": f"{team}: the attack went at {6 * runs / balls:.1f} an over with {wk} wickets in its last 5 matches; "
                                 f"its usual rates give {6 * u_runs / balls:.1f} and {u_wk:.0f}."}))
    if not cands:
        return None
    z, item = max(cands, key=lambda c: c[0])
    return {**item, "score": round(z, 2)}


SCRIPTS = {"ppcollapse": "lost 3 or more wickets in the powerplay", "flyer": "got through the powerplay without losing "
           "a wicket and scoring fast", "fivedown": "were five down early"}


def script_pick(sides: list[tuple[str, dict[str, tuple[list[bool], list[bool]]]]], base: dict[str, float]) -> dict | None:
    """sides: (team, event → (its last ≤5 innings, the ones before), True when it happened). base: the format's rate.
    The side's usual rate is its own earlier innings, pulled towards the format's rate by 10 innings."""
    best = None
    for team, ev in sides:
        for e, (xs, before) in ev.items():
            pf, n, c = base.get(e), len(xs), sum(xs)
            if not pf or n < 4 or c < 3:
                continue
            p = (sum(before) + 10 * pf) / (len(before) + 10)
            t = tail(c, n, p)
            if t <= SCRIPT_P and (best is None or t < best[0]):
                best = (t, {"group": "Match scripts", "id": e, "score": round(-math.log10(t), 2),
                            "why": f"{team} {SCRIPTS[e]} in {c} of their last {n} innings (usually about 1 in {max(2, round(1 / p))})."})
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

    def ground(self, vid: str, fmt: str, gender: str, since: date, until: date) -> list[dict]:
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
            WHERE d.format = '{fmt}' AND d.gender = '{gender}' AND d.venue_id = $v AND d.match_date >= DATE '{since}'
              AND d.match_date < DATE '{until}' AND NOT d.is_super_over AND d.innings_no <= 2
            GROUP BY d.match_id""", {"v": vid, "cap": self._chase_cap(fmt)}).fetchall()
        meta = {r[0]: r[1:] for r in self.con.execute(f"""
            SELECT m.match_id, m.toss_decision, m.winner, m.method, i1.team
            FROM {_tbl(self.p, 'matches')} m JOIN {_tbl(self.p, 'innings')} i1
              ON i1.match_id = m.match_id AND i1.innings_no = 1 AND NOT i1.is_super_over
            WHERE m.venue_id = $v AND m.format = '{fmt}' AND m.gender = '{gender}' AND m.match_date >= DATE '{since}'
              AND m.match_date < DATE '{until}'""", {"v": vid}).fetchall()}
        out = []
        for mid, day, balls, b4, wk, pw, sw, r1, b1, r2, b2 in rows:
            toss, winner, method, first = meta.get(mid, (None, None, None, None))
            out.append({"day": day, "balls": int(balls), "boundaries": int(b4), "wickets": int(wk), "pace_wk": int(pw),
                        "spin_wk": int(sw), "toss": toss,
                        "chase": None if method or not winner or not b1 or not b2 or b2 < 30
                        else (winner != first, 6 * r2 / b2 - 6 * r1 / b1)})
        out.sort(key=lambda m: m["day"], reverse=True)
        return out

    @staticmethod
    def _chase_cap(fmt: str) -> int:
        """Compare the innings over the overs most chases still reach (first 70%), so a short chase doesn't skew it."""
        return round(PHASES.get(fmt, PHASES["T20"])[2] * 6 * 0.7)

    def innings_events(self, fmt: str, match_ids: list[str] | None = None, since: date | None = None,
                       until: date | None = None, gender: str = "male") -> list[tuple[str, str, dict[str, bool]]]:
        """Per batting innings (match, team, event → happened)."""
        pp, _, last = PHASES.get(fmt, PHASES["T20"])
        early = max(1, round(last * 0.35))
        where = (f"d.match_id IN ({', '.join(repr(m) for m in match_ids)})" if match_ids is not None
                 else f"d.format = '{fmt}' AND d.gender = '{gender}' AND d.match_date >= DATE '{since}' AND d.match_date < DATE '{until}'")
        if match_ids is not None and not match_ids:
            return []
        rows = self.con.execute(f"""
            SELECT d.match_id, i.team,
                   sum(CASE WHEN d."over" < {pp} THEN d.runs_total ELSE 0 END),
                   sum(CASE WHEN d."over" < {pp} AND d.is_wicket AND coalesce(d.wicket_kind, '') NOT IN {NOT_OUT} THEN 1 ELSE 0 END),
                   sum(CASE WHEN d."over" < {early} AND d.is_wicket AND coalesce(d.wicket_kind, '') NOT IN {NOT_OUT} THEN 1 ELSE 0 END),
                   max(d."over")
            FROM {_tbl(self.p, 'deliveries')} d JOIN {_tbl(self.p, 'innings')} i
              ON i.match_id = d.match_id AND i.innings_no = d.innings_no AND NOT i.is_super_over
            WHERE {where} AND NOT d.is_super_over AND d.innings_no <= 2
            GROUP BY d.match_id, d.innings_no, i.team""").fetchall()
        rows = [r for r in rows if r[5] is not None and r[5] >= pp - 1]       # the innings lasted the powerplay
        fast = self._fast_pp(fmt, gender)
        return [(m, t, {"ppcollapse": w >= 3, "flyer": w == 0 and runs >= fast, "fivedown": e >= 5})
                for m, t, runs, w, e, _ in rows]

    def _fast_pp(self, fmt: str, gender: str) -> float:
        return self._base.get(("fast", fmt, gender), 10 ** 9)

    def base_rates(self, fmt: str, gender: str, today: date) -> dict[str, float]:
        key = (fmt, gender)
        if key not in self._base:
            since = today - timedelta(days=730)
            pp = PHASES.get(fmt, PHASES["T20"])[0]
            runs = [r[0] for r in self.con.execute(f"""
                SELECT sum(runs_total) FROM {_tbl(self.p, 'deliveries')}
                WHERE format = '{fmt}' AND gender = '{gender}' AND match_date >= DATE '{since}' AND NOT is_super_over
                  AND innings_no <= 2 AND "over" < {pp} GROUP BY match_id, innings_no""").fetchall()]
            self._base[("fast", fmt, gender)] = float(np.percentile(runs, 75)) if len(runs) >= 30 else 10 ** 9
            ev = self.innings_events(fmt, since=since, until=today, gender=gender)
            self._base[key] = ({e: float(np.mean([x[2][e] for x in ev])) for e in SCRIPTS} if len(ev) >= 100 else {})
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
    if vid:
        gm = sd.ground(vid, fmt, gender, day - timedelta(days=round(365.25 * YEARS)), day)
        basis["ground_matches"] = len(gm)
        if gm:
            pitch = pitch_pick(gm[:RECENT_MATCHES], gm[RECENT_MATCHES:])
            chases = [x["chase"] for x in gm if x["chase"]]
            weather = dew_pick(chases[:RECENT_MATCHES], chases[RECENT_MATCHES:])
            items += [x for x in (pitch, weather) if x]
            items += toss_pick([x["toss"] for x in gm[:10] if x["toss"] in ("bat", "field")],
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
        same = sd.side_matches(order, (fmt,), day, LAST + USUAL)
        if same and base:
            ev = {(mm, t): e for mm, t, e in sd.innings_events(fmt, [mid for mid, _ in same])}
            hist = [ev[x] for x in same if x in ev]           # newest first
            sides.append((team, {e: ([h[e] for h in hist[:LAST]], [h[e] for h in hist[LAST:]]) for e in SCRIPTS}))
    s = script_pick(sides, base)
    if s:
        items.append(s)
    return {"items": items, "basis": basis, "as_of": str(day)}


def _lead_bowlers(doc: dict) -> dict[int, str]:
    """Each side's leading wicket-taker in the published forecast (as the Lab's "without their lead bowler")."""
    out = {}
    for k, t in enumerate((doc.get("summary") or {}).get("teams", [])):
        rows = [p for p in t.get("players", []) if ((p.get("bowling") or {}).get("p_bowls") or 0) > 0.25]
        if rows:
            out[k] = max(rows, key=lambda p: ((p["bowling"].get("wickets") or {}).get("mean") or 0))["id"]
    return out
