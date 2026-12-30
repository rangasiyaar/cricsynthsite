"""Turn a fixture written with player names into a coverage file with player IDs.

    python -m cricsim.resolve --parquet data/parquet --fixture fixture.json --out coverage/matches/<id>.json

The fixture is a coverage document whose team "players" are names in batting order, plus an optional
"venue_search" (text matched against known venue names; the ground named in "venue" is tried first). Each name is matched against players who have
played for that team (same gender), by full name, registry aliases, then surname + initials; the most
recent appearance wins ties. A name not found in the team falls back to every player of that gender
(same rules), so league records count for players not yet capped. A name that matches nobody is kept as a new player (simulated as a
league-average newcomer) and reported.
"""
from __future__ import annotations

import json
import os
import re
import unicodedata
from pathlib import Path

import click
import duckdb

try:                                    # same city spellings as the data build
    from cricdata.names import canonical_city
except ImportError:                     # pragma: no cover
    def canonical_city(city):
        return city
try:                                    # names the register lists under the wrong person
    from cricdata.build import WRONG_ALIASES
except ImportError:                     # pragma: no cover
    WRONG_ALIASES = set()


def _norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return " ".join(re.sub(r"[^a-z ]", " ", s).split())


def _keys(name: str) -> tuple[str, str, str]:
    """(full, surname, first initial)"""
    w = _norm(name).split()
    return " ".join(w), (w[-1] if w else ""), (w[0][0] if w else "")


def candidates(con, parquet: Path, team: str | None, gender: str) -> list[dict]:
    """Players who have played for `team` (or, with team=None, for anyone) in matches of this gender."""
    mp = (parquet / "match_players" / "*.parquet").as_posix()
    m = (parquet / "matches" / "*.parquet").as_posix()
    pl = (parquet / "players" / "*.parquet").as_posix()
    rows = con.execute(f"""
        SELECT x.player_id, any_value(x.name), max(m.match_date) AS last, count(*) AS n,
               any_value(p.name), any_value(p.unique_name), any_value(p.aliases)
        FROM read_parquet('{mp}') x JOIN read_parquet('{m}') m USING (match_id)
        LEFT JOIN read_parquet('{pl}') p ON p.player_id = x.player_id
        WHERE (x.team = ? OR ? IS NULL) AND m.gender = ? AND x.player_id IS NOT NULL
        GROUP BY x.player_id""", [team, team, gender]).fetchall()
    sheet = json.loads(Path(__file__).with_name("player_links.json").read_text())["_names"]     # checked by hand
    out = []
    for pid, scored, last, n, reg, uniq, aliases in rows:
        names = {x for x in [scored, reg, uniq, *(aliases or [])] if x and (pid, x) not in WRONG_ALIASES}
        if pid in sheet:
            names.add(sheet[pid])
        out.append({"id": pid, "name": scored or reg, "last": str(last), "n": n, "names": names})
    return out


def _loose(name: str, variant: str) -> bool:
    """Same surname, and the first name agrees: initials ("BKG Mendis") must contain the first initial; a written
    first name must share its first three letters ("Hassan" for "Hasan", not "Abdul" for "Aqeel"), or every word
    of the variant appears in the name ("Salman Mirza" for "Mohammad Salman Mirza")."""
    full, sur, ini = _keys(name)
    words = _norm(variant).split()
    if len(words) < 2 or words[-1] != sur:
        return False
    raw = variant.split()[0]
    if raw.isalpha() and raw.isupper() and len(raw) <= 4:      # registry initials
        return ini in raw.lower()
    first = full.split()[0]
    return words[0][:3] == first[:3] or set(words) <= set(full.split())


def _shorter(name: str, variant: str) -> bool:
    """The record uses a shorter form of the name: same first name, every word in the full name ("Syed Aziz" for
    "Syed Aziz Mubarak", "Muhammad Amir" for "Muhammad Amir Azim"). Only within the player's own team."""
    full = _keys(name)[0].split()
    words = _norm(variant).split()
    return len(words) >= 2 and len(words) < len(full) and words[0] == full[0] and set(words) <= set(full)


def match_name(name: str, cands: list[dict], taken: set[str] = frozenset(), shorter: bool = False) -> tuple[dict | None, str]:
    """Full name / alias, else surname + first initial. Never surname alone: "Kamil Pooran" is not "N Pooran".
    Players in `taken` (already matched in this XI) are skipped, so two Mendises don't both become Kusal."""
    full, _, _ = _keys(name)
    pool = [c for c in cands if c["id"] not in taken]
    exact = [c for c in pool if any(_keys(x)[0] == full for x in c["names"])]
    if exact:
        # listed under two players: the one whose scorecard name agrees ("C Overton" for "Craig", not "J Overton")
        agree = [c for c in exact if _loose(name, c["name"])] if len(exact) > 1 else []
        return max(agree or exact, key=lambda c: (c["last"], c["n"])), "exact"
    loose = [c for c in pool if any(_loose(name, x) for x in c["names"])]
    if loose:
        return max(loose, key=lambda c: (c["last"], c["n"])), "surname+initial"
    short = [c for c in pool if any(_shorter(name, x) for x in c["names"])] if shorter else []
    if len(short) == 1:
        return short[0], "shorter name"
    return None, "unresolved"


def _words(s: str, dot: str = "") -> set[str]:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower().replace(".", dot)
    return set(re.sub(r"[^a-z0-9 ]", " ", s).split()) - {"the"}


def _readings(s: str) -> list[set[str]]:
    """A name's words, read with a full stop joining ("Y.S." → "ys") and separating ("M.Chinnaswamy" → "m chinnaswamy")."""
    return [_words(s), _words(s, " ")]


ALIASES = Path(__file__).resolve().parents[2] / "venue_aliases.json"


def _aliases(name: str) -> list[str]:
    """Other names our records may know the fixture's ground by: the feeds' names (venue_aliases.json), then the data
    build's own spellings and renames (cricdata's venue aliases)."""
    out = []
    try:
        table = {k.lower(): v for k, v in json.loads(ALIASES.read_text()).items() if not k.startswith("_")}
        out += table.get(name.strip().lower(), [])
    except (OSError, ValueError):
        pass
    try:
        from cricdata.names import canonical_venue
        out.append(canonical_venue(name))
    except Exception:
        pass
    return [x for x in dict.fromkeys(out) if x and x.lower() != name.strip().lower()]


def find_ground(con, parquet: Path, name: str, city: str | None = None) -> tuple[str | None, str | None]:
    """The ground the fixture names ("Junction Oval" of "Junction Oval, Melbourne"), only grounds in the fixture's city
    when it has one (most matches first). Tried in order, each step only when the one before finds nothing:
      1. every word of the name (or of another name for it: venue_aliases.json, cricdata's aliases) in a known venue
         name, so "Al Amerat Cricket Ground (Ministry Turf 2)" finds "… Oman Cricket (Ministry Turf 2)";
      2. every word inside a word of a known name ("Gabba" in "Brisbane Cricket Ground, Woolloongabba"), if exactly
         one ground in the city fits;
      3. without a leading sponsor's word ("Cello Basin Reserve" → "Basin Reserve"), two words or more left, if
         exactly one ground in the city fits;
      4. when the "city" has no grounds at all (a state, "Queensland"), the exact words in any city, if exactly one
         ground fits.
    None if nothing fits: a renamed or new ground is better unknown than guessed."""
    names = [name, *_aliases(name)]
    wants = [w for n in names for w in _readings(n) if w]
    if not wants:
        return None, None
    m = (parquet / "matches" / "*.parquet").as_posix()

    def grounds(c: str | None):
        return [(vid, venue, [set().union(*_readings(x)) for x in [venue, *(raws or [])] if x]) for vid, venue, raws, _ in con.execute(
            f"""SELECT venue_id, any_value(venue), list(DISTINCT venue_raw), count(*) n FROM read_parquet('{m}')
                WHERE venue_id IS NOT NULL AND (? IS NULL OR lower(city) = ?) GROUP BY 1 ORDER BY n DESC""", [c, c]).fetchall()]

    def one(rows, fits):
        hits = [(vid, venue) for vid, venue, known in rows if fits(known)]
        return hits[0] if len(hits) == 1 else None

    c = (canonical_city(city.strip()) or city.strip()).lower() if city else None
    rows = grounds(c)
    for vid, venue, known in rows:                                         # 1
        if any(w <= k for w in wants for k in known):
            return vid, venue
    inside = lambda w, k: all(any(x == y or (len(x) >= 4 and x in y) for y in k) for x in w)
    hit = one(rows, lambda known: any(inside(w, k) for w in wants for k in known))   # 2
    if hit:
        return hit
    first = re.sub(r"[^a-z0-9 ]", " ", unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()).split()
    tails = [set(first[1:]) - {"the"}] if len(first) >= 3 else []
    hit = one(rows, lambda known: any(t <= k for t in tails for k in known)) if tails else None       # 3
    if hit:
        return hit
    if c and not rows:                                                     # 4
        hit = one(grounds(None), lambda known: any(w <= k for w in wants for k in known))
        if hit:
            return hit
    return None, None


def _city_grounds(con, parquet: Path, text: str) -> int:
    """How many grounds the city called `text` has (0 if `text` isn't a city)."""
    m = (parquet / "matches" / "*.parquet").as_posix()
    t = text.strip()
    c = (canonical_city(t) or t).lower()
    return con.execute(f"SELECT count(DISTINCT venue_id) FROM read_parquet('{m}') WHERE lower(city) IN (?, ?)",
                       [c, t.lower()]).fetchone()[0]


def find_venue(con, parquet: Path, text: str, city: str | None = None) -> tuple[str | None, str | None]:
    """The ground whose name contains `text`, most matches first. With a city (the fixture's own, or the part of its
    venue after the last comma) only grounds in that city count, so a name several cities share can't pick the wrong
    one; without a usable city, a search matching grounds in several cities is reported.
    A search that is only a city name says nothing about the ground: it resolves only when the city has one ground
    (else "melbourne" would pick the Melbourne Cricket Ground for a match at the Junction Oval)."""
    m = (parquet / "matches" / "*.parquet").as_posix()
    if _city_grounds(con, parquet, text) > 1:
        click.echo(f"  warning: venue search {text!r} is a city with several grounds; ground left unknown")
        return None, None
    like = f"%{text.lower()}%"
    if city:       # the city's own grounds first: a common word ("stadium") must not lose them below the top 20
        c = (canonical_city(city.strip()) or city.strip()).lower()
        local = con.execute(f"""SELECT venue_id, any_value(venue) FROM read_parquet('{m}')
                                WHERE (lower(venue) LIKE ? OR lower(venue_raw) LIKE ?)
                                  AND (lower(city) = ? OR lower(venue) LIKE ?)
                                GROUP BY 1 ORDER BY count(*) DESC LIMIT 1""", [like, like, c, f"%{c}%"]).fetchall()
        if local:
            return local[0][0], local[0][1]
    rows = con.execute(f"""SELECT venue_id, any_value(venue), lower(any_value(city)), count(*) n FROM read_parquet('{m}')
                           WHERE lower(venue) LIKE ? OR lower(venue_raw) LIKE ? GROUP BY 1 ORDER BY n DESC LIMIT 20""",
                       [like, like]).fetchall()
    if not rows:
        return None, None
    cities = {r[2] for r in rows if r[2] and r[3] >= max(3, rows[0][3] // 4)}
    if len(cities) > 1:
        click.echo(f"  warning: venue search {text!r} matches grounds in {', '.join(sorted(cities))}; "
                   "add the city to the fixture's venue")
    return rows[0][0], rows[0][1]


def recent_matches(con, parquet: Path, ids: set[str], n: int = 3) -> dict[str, list[str]]:
    """Each player's last `n` matches as "2026-12-02 Gulf Giants v MI Emirates"; {} when the data can't be read."""
    if not ids:
        return {}
    mp = (parquet / "match_players" / "*.parquet").as_posix()
    m = (parquet / "matches" / "*.parquet").as_posix()
    try:
        rows = con.execute(f"""
            WITH x AS (SELECT p.player_id, p.match_id, p.team, mm.match_date FROM read_parquet('{mp}') p
                       JOIN read_parquet('{m}') mm USING (match_id) WHERE p.player_id IN (SELECT unnest(?))),
                 r AS (SELECT *, row_number() OVER (PARTITION BY player_id ORDER BY match_date DESC) rn FROM x),
                 t AS (SELECT DISTINCT match_id, team FROM read_parquet('{mp}') WHERE match_id IN (SELECT match_id FROM r WHERE rn <= {n}))
            SELECT r.player_id, r.match_date, r.team, (SELECT any_value(t.team) FROM t WHERE t.match_id = r.match_id AND t.team <> r.team)
            FROM r WHERE rn <= {n} ORDER BY r.player_id, r.match_date DESC""", [sorted(ids)]).fetchall()
    except Exception:                      # noqa: BLE001 (no data: the console just shows less)
        return {}
    out: dict[str, list[str]] = {}
    for pid, day, team, opp in rows:
        out.setdefault(pid, []).append(f"{day} {team}" + (f" v {opp}" if opp else ""))
    return out


BOWLING_ROLES = {"BOWL", "AR"}   # backtest: telling the engine who bowls, 2+ wickets Brier -0.002 to -0.003
# The XI in usual batting order (median of each player's last 10 innings in the format, the last 5 counted twice)
# instead of the order the match page lists. On since Dec 2026: on 200 finished matches it was closer to the real
# order (1.22 places off v 1.54; top three 1.03 v 1.54). CRICSIM_BAT_ORDER=0 switches it off.
BAT_ORDER = os.environ.get("CRICSIM_BAT_ORDER", "1") != "0"


@click.command()
@click.option("--parquet", type=click.Path(exists=True, path_type=Path), required=True)
@click.option("--fixture", type=click.Path(exists=True, path_type=Path), required=True)
@click.option("--out", type=click.Path(path_type=Path), required=True)
def main(parquet: Path, fixture: Path, out: Path) -> None:
    fx = json.loads(fixture.read_text())
    con = duckdb.connect()
    missing = []
    everyone = None
    from cricsim import player_map as pm
    pmap = pm.load()                     # the admin console's decisions (CRICSIM_PLAYER_MAP), before any name matching
    resolution: list[dict] = []
    for team in fx["teams"]:
        # records name women's sides like men's ("India", not "India Women")
        cands = candidates(con, parquet, team.get("record_name") or re.sub(r"\s+Women$", "", team["name"]), fx["gender"])
        aka = team.get("aka") or {}            # other spellings to try, e.g. {"Kranti Gaud": ["Kranti Goud"]}

        def match(name, pool, taken=frozenset(), shorter=False):
            for variant in [name, *aka.get(name, [])]:
                c, how = match_name(variant, pool, taken, shorter)
                if c is not None:
                    return c, how if variant == name else f"{how} as {variant}"
            return None, "unresolved"
        # exact names first, so a loose match can't take a player who is named in full elsewhere in the XI
        found: dict[str, tuple[dict | None, str]] = {}
        fixed = {n: d for n in team["players"] if (d := pm.decided(pmap.get(pm.key("kn", team["name"], n))))}
        # a decision made for the same name under another team (a national player in a league XI, say) counts here
        # too when that player has played for this team: their record proves it's the same person
        played = {c["id"] for c in cands}
        elsewhere = {n: d for n in team["players"] if n not in fixed and (d := pm.decided_elsewhere(pmap, n, played))}
        for name in team["players"]:
            if name in fixed or name in elsewhere:
                continue
            c, how = match(name, cands)
            if how.startswith("exact"):
                found[name] = (c, how)
        taken = {c["id"] for c, _ in found.values()} | {d for d in [*fixed.values(), *elsewhere.values()] if not d.startswith("new:")}
        ids = []

        def near(name: str, chosen: str | None) -> list[dict]:
            """Other records with the same surname in this team, for the review screen."""
            sur = _keys(name)[1]
            same = [c for c in cands if c["id"] != chosen and any(_keys(x)[1] == sur for x in c["names"])]
            return [{"id": c["id"], "name": c["name"], "n": c["n"], "last": c["last"]}
                    for c in sorted(same, key=lambda c: (c["last"], c["n"]), reverse=True)[:3]]
        for name in team["players"]:
            k = pm.key("kn", team["name"], name)
            if name in fixed:                  # decided in the admin console: used as it is
                ids.append(fixed[name])
                resolution.append({"key": k, "team": team["name"], "name": name, "id": fixed[name], "how": "admin",
                                   "confidence": 1.0})
                click.echo(f"  {team['name']:12} {name:28} → {fixed[name]} (admin console)")
                continue
            if name in elsewhere:              # decided for this name under another team, and played for this one
                ids.append(elsewhere[name])
                resolution.append({"key": k, "team": team["name"], "name": name, "id": elsewhere[name],
                                   "how": "admin, other team", "confidence": 0.95, "candidates": near(name, elsewhere[name])})
                click.echo(f"  {team['name']:12} {name:28} → {elsewhere[name]} (admin console, other team)")
                continue
            c, how = found.get(name) or match(name, cands, taken, shorter=True)
            if c is None:      # not capped for this team yet: their league / domestic record still counts
                everyone = everyone or candidates(con, parquet, None, fx["gender"])
                c, how = match(name, everyone, taken)
                how = f"{how}, other teams"
            if c is None:
                missing.append(f"{team['name']}: {name}")
                click.echo(f"  {team['name']:12} {name:28} → no record, simulated as a newcomer")
                ids.append(f"new:{name}")
                resolution.append({"key": k, "team": team["name"], "name": name, "id": f"new:{name}", "how": how,
                                   "confidence": 0.0, "candidates": near(name, None)})
                continue
            taken.add(c["id"])
            ids.append(c["id"])
            resolution.append({"key": k, "team": team["name"], "name": name, "id": c["id"], "how": how,
                               "confidence": pm.confidence(how), "record_name": c["name"], "n": c["n"], "last": c["last"],
                               "candidates": near(name, c["id"])})
            click.echo(f"  {team['name']:12} {name:28} → {c['id']} {c['name']:24} ({how}; {c['n']} matches, last {c['last']})")
        # the rest of the squad, for the player map only (so a bench player can be checked before the toss); nothing
        # here changes the XI or the forecast
        xi_ids = set(ids)
        for name in team.get("squad") or []:
            if name in team["players"]:
                continue
            k = pm.key("kn", team["name"], name)
            if pm.decided(pmap.get(k)):
                resolution.append({"key": k, "team": team["name"], "name": name, "id": pm.decided(pmap.get(k)),
                                   "how": "admin", "confidence": 1.0, "squad": True})
                continue
            c, how = match(name, cands, xi_ids, shorter=True)
            resolution.append({"key": k, "team": team["name"], "name": name, "squad": True,
                               **({"id": c["id"], "how": how, "confidence": pm.confidence(how), "record_name": c["name"],
                                   "n": c["n"], "last": c["last"], "candidates": near(name, c["id"])} if c else
                                  {"id": f"new:{name}", "how": "unresolved", "confidence": 0.0, "candidates": near(name, None)})})
        by_name = dict(zip(team["players"], ids))
        if team.get("bowlers"):      # bowling plan, written as names from the XI
            team["bowlers"] = [by_name[b] for b in team["bowlers"]]
        if team.get("roles"):        # listed keepers (engine ROLE_HINT keeps those who don't bowl out of the attack)
            team["keepers"] = [by_name[n] for n, r in zip(team["players"], team["roles"]) if str(r).upper() == "WK"]
        if not team.get("bowlers") and team.get("roles"):   # else who may bowl comes from the roles: bowlers, all-rounders
            listed = [by_name[n] for n, r in zip(team["players"], team["roles"]) if str(r).upper() in BOWLING_ROLES]
            if len(listed) >= 5:     # a full attack, else leave it to the players' records
                team["bowlers"] = listed
                team["bowlers_hint"] = True        # from roles, not a bowling plan (engine ROLE_HINT)
        team["players"] = ids
    if (fx.get("venue_search") or fx.get("venue")) and not fx.get("venue_id"):   # a pinned ground ID wins over the search
        city = fx.get("city") or (fx["venue"].rsplit(",", 1)[1] if "," in (fx.get("venue") or "") else None)
        vid = vname = None
        if fx.get("venue"):           # the ground the fixture names, before any looser search
            vid, vname = find_ground(con, parquet, fx["venue"].split(",")[0], city)
        if not vid and fx.get("venue_search"):
            vid, vname = find_venue(con, parquet, fx["venue_search"], city)
        click.echo(f"  venue → {vid} ({vname})")
        if vid:
            fx["venue_id"], fx["venue"] = vid, fx.get("venue") or vname
    fx.pop("venue_search", None)
    if BAT_ORDER and fx.get("date") and fx.get("format"):   # batting order from recent innings (batting_order.py)
        from cricsim.batting_order import estimate
        for team in fx["teams"]:
            page = list(team["players"])
            order, info = estimate(con, parquet, page, fx["format"], fx["date"])
            if order != page:
                at = {p: i for i, p in enumerate(page)}
                if team.get("roles") and len(team["roles"]) == len(page):
                    team["roles"] = [team["roles"][at[p]] for p in order]
                team["page_order"], team["players"] = page, order
            for k, p in enumerate(order):
                i = info[p]
                moved = f"page {page.index(p) + 1} → {k + 1}" if page.index(p) != k else f"stays {k + 1}"
                click.echo(f"  {team['name']:12} {p:28} {moved}"
                           + (f" (median {i['usual']:g} of {i['innings']} inns, {i['over']})" if i["usual"] is not None
                              else f" (only {i['innings']} inns: page place kept)"))
    if fx.get("date") and fx.get("format"):    # recent real fantasy points, for the learned fantasy pick
        from datetime import date as _date

        from cricsim import fantasy_history
        ids = {p for t in fx["teams"] for p in t["players"] if not p.startswith("new:")}
        hist = fantasy_history.build(con, parquet, fantasy_history.family(fx["format"]), players=ids)
        day = _date.fromisoformat(fx["date"])
        fx["form"] = {p: hist.features(p, day) for p in sorted(ids)}
        click.echo(f"  fantasy form: {sum(f['n'] > 0 for f in fx['form'].values())}/{len(ids)} players with past matches")
        fam = fantasy_history.family(fx["format"])
        from cricsim.stack import families
        if fam in families():                  # recent real wickets, for the bowlers' blended forecasts
            stats = fantasy_history.build_stats(con, parquet, fam, players=ids)
            fx["bowl_form"] = {p: fantasy_history.form(stats["wkts"], p, day, hit=2) for p in sorted(ids)}
            click.echo(f"  bowling form: {sum(f['n'] > 0 for f in fx['bowl_form'].values())}/{len(ids)} players have bowled")
    if missing:
        click.echo("  newcomers: " + "; ".join(missing))
    # each record's last 3 matches, so the console can show at a glance whether it's the right person
    want = {r["id"] for r in resolution if not str(r.get("id", "")).startswith("new:")} | \
           {c["id"] for r in resolution for c in r.get("candidates") or []}
    recent = recent_matches(con, parquet, want)
    for r in resolution:
        if r.get("id") in recent:
            r["recent"] = recent[r["id"]]
        for c in r.get("candidates") or []:
            if c["id"] in recent:
                c["recent"] = recent[c["id"]]
    fx["resolution"] = resolution          # for the player map (player_map.py push): how each name was matched
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(fx, indent=2))


if __name__ == "__main__":
    main()
