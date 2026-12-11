"""The player ID map: each source player linked once to a Cricsheet player, and the link reused for every match.

Firestore playerMap/{key}, one per source player. Khel Now gives names, not player IDs, so its key is its team and
name ("kn.abu-dhabi-knight-riders.andre-fletcher"); Sportzwiki's will be its own player ID ("sw.12345").

    status       auto (matched with confidence >= THRESHOLD), review (below it, or no match), confirmed or corrected
                 (an admin's decision), newcomer (an admin says there's no Cricsheet record yet)
    cricsheet_id the Cricsheet player (suggested, or decided by an admin)
    method, confidence, suggested_name, n, last   how the suggestion was made; the record's matches and last match
    candidates   the next best records, for the review screen
    check_at     the match start, on players to check only (the console's queue and the phone alert read it alone)
    recent       the record's last 3 matches; candidates carry theirs too
    source, team, name, name_lc, words, gender, matches, series, next_start, next_match, in_xi (in the listed eleven),
    xi_named, last_seen
    changed_by, changed_at, pending   set by the admin console; pending = a site update should pick the change up

The matcher never overwrites an admin's decision: confirmed, corrected and newcomer entries only get their matches
and series added. resolve.py reads the map first (CRICSIM_PLAYER_MAP, written by `pull`) and falls back to names.

    python -m cricsim.player_map pull --project P --out data/player_map.json
    python -m cricsim.player_map push --project P --coverage data/coverage --fixtures cricsim/fixtures
    python -m cricsim.player_map pending --project P      prints how many decisions wait for a site update; clears them
    python -m cricsim.player_map register --parquet data/parquet --out data/publish/players/register.json
"""
from __future__ import annotations

import hashlib
import json
import os
from datetime import datetime, timezone
from pathlib import Path

import click

from cricsim.series import slug

THRESHOLD = 0.85
SUGGESTION = ("status", "cricsheet_id", "method", "confidence", "suggested_name", "n", "last", "recent", "candidates", "check_at")
DECIDED = ("confirmed", "corrected", "newcomer")
# how sure a name match is, from resolve.match_name's method (an alias written in the fixture counts as exact)
CONFIDENCE = {"exact": 1.0, "surname+initial": 0.85, "shorter name": 0.7}
OTHER_TEAMS = 0.25          # found only among other teams' players: worth a look


def key(source: str, team: str, name: str) -> str:
    return f"{source}.{slug(team)}.{slug(name)}"


def confidence(how: str) -> float:
    if how.startswith("unresolved"):
        return 0.0
    base = next((v for k, v in CONFIDENCE.items() if how.startswith(k)), 0.5)
    return round(max(0.0, base - (OTHER_TEAMS if "other teams" in how else 0.0)), 2)


def status_for(conf: float, found: bool) -> str:
    return "auto" if found and conf >= THRESHOLD else "review"


def load(path: str | Path | None = None) -> dict[str, dict]:
    """The map as `pull` wrote it (CRICSIM_PLAYER_MAP); empty when there's none."""
    p = path or os.environ.get("CRICSIM_PLAYER_MAP")
    if not p:
        return {}
    try:
        return json.loads(Path(p).read_text())
    except (OSError, ValueError):
        return {}


def decided(entry: dict | None) -> str | None:
    """The player ID an admin decided for this entry ("new:<name>" for a newcomer), else None."""
    if not entry or entry.get("status") not in DECIDED:
        return None
    if entry["status"] == "newcomer":
        return f"new:{entry.get('name', '')}"
    return entry.get("cricsheet_id") or None


def decided_elsewhere(pmap: dict[str, dict], name: str, played: set[str]) -> str | None:
    """A Cricsheet player an admin linked to this name under another team, if that player has played for this team
    (`played`: the team's record holders). Newcomer decisions don't carry over."""
    want = f".{slug(name)}"
    ids = {e.get("cricsheet_id") for k, e in pmap.items() if k.endswith(want) and e.get("status") in ("confirmed", "corrected")}
    ids = {i for i in ids if i and i in played}
    return ids.pop() if len(ids) == 1 else None


def words(name: str) -> list[str]:
    """The name's words, lower case, for the console's search on any one of them."""
    return sorted(set(slug(name).split("-")) - {""})


# ── Firestore ──────────────────────────────────────────────────────────────────────────────────────────────────────

def _session():
    import google.auth
    from google.auth.transport.requests import AuthorizedSession
    creds, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/datastore"])
    return AuthorizedSession(creds)


def _root(project: str) -> str:
    return f"projects/{project}/databases/(default)/documents"


def _val(v: dict):
    if "stringValue" in v: return v["stringValue"]
    if "integerValue" in v: return int(v["integerValue"])
    if "doubleValue" in v: return float(v["doubleValue"])
    if "booleanValue" in v: return v["booleanValue"]
    if "nullValue" in v: return None
    if "arrayValue" in v: return [_val(x) for x in v["arrayValue"].get("values", [])]
    if "mapValue" in v: return {k: _val(x) for k, x in v["mapValue"].get("fields", {}).items()}
    if "timestampValue" in v: return v["timestampValue"]
    return None


def _enc(v) -> dict:
    if v is None: return {"nullValue": None}
    if isinstance(v, bool): return {"booleanValue": v}
    if isinstance(v, int): return {"integerValue": str(v)}
    if isinstance(v, float): return {"doubleValue": v}
    if isinstance(v, (list, tuple)): return {"arrayValue": {"values": [_enc(x) for x in v]}}
    if isinstance(v, dict): return {"mapValue": {"fields": {k: _enc(x) for k, x in v.items()}}}
    return {"stringValue": str(v)}


def pull(project: str, session=None) -> dict[str, dict]:
    """The admin's decisions only (confirmed, corrected, newcomer): what resolve.py needs, and a few hundred documents
    at most, where the whole map grows by every squad player of every match."""
    s = session or _session()
    url = f"https://firestore.googleapis.com/v1/{_root(project)}:runQuery"
    q = {"structuredQuery": {"from": [{"collectionId": "playerMap"}], "where": {"fieldFilter": {
        "field": {"fieldPath": "status"}, "op": "IN", "value": {"arrayValue": {"values": [{"stringValue": x} for x in DECIDED]}}}}}}
    r = s.post(url, json=q, timeout=60)
    r.raise_for_status()
    return {x["document"]["name"].rsplit("/", 1)[-1]: {k: _val(v) for k, v in x["document"].get("fields", {}).items()}
            for x in r.json() if x.get("document")}


def commit(project: str, writes: list[tuple[str, dict]], session=None, appends: dict[str, dict] | None = None) -> int:
    """Set the given fields of each document (others untouched), 400 documents per commit. `appends` adds values to
    array fields without reading them (a match id to `matches`)."""
    s = session or _session()
    url = f"https://firestore.googleapis.com/v1/{_root(project)}:commit"
    appends = appends or {}
    for i in range(0, len(writes), 400):
        body = {"writes": [{"update": {"name": f"{_root(project)}/playerMap/{k}", "fields": {f: _enc(v) for f, v in d.items()}},
                            "updateMask": {"fieldPaths": [f"`{f}`" if not f.isidentifier() else f for f in d]},
                            **({"updateTransforms": [{"fieldPath": f, "appendMissingElements": {"values": [_enc(x) for x in v]}}
                                                     for f, v in appends[k].items() if v]} if appends.get(k) else {})}
                           for k, d in writes[i:i + 400]]}
        r = s.post(url, json=body, timeout=60)
        r.raise_for_status()
    return len(writes)


# ── what the matcher found, sent to the map ─────────────────────────────────────────────────────────────────────────

def utc_start(fixture: dict) -> str | None:
    if not fixture.get("date"):
        return None
    try:
        return datetime.fromisoformat(f"{fixture['date']}T{fixture.get('start_time') or '23:59'}:00+05:30") \
            .astimezone(timezone.utc).isoformat(timespec="minutes")
    except ValueError:
        return None


def updates(resolutions: list[dict], fixture: dict, decided_map: dict[str, dict]) -> list[tuple[str, dict, dict]]:
    """(key, fields to set, values to append) for one fixture's resolutions (resolve.py writes them into the coverage
    file as `resolution`). Nothing is read: the matcher's suggestion is left out for players an admin has decided."""
    out = []
    named = bool((fixture.get("live") or {}).get("xis"))          # the XIs are named (not probable)
    xi = {(t["name"], p) for t in fixture.get("teams", []) for p in (t.get("players") or [])}
    start = utc_start(fixture)
    for r in resolutions:
        in_team = (r["team"], r["name"]) in xi and not r.get("squad")
        d = {"source": r.get("source", "kn"), "team": r["team"], "name": r["name"], "name_lc": r["name"].lower(),
             "words": words(r["name"]), "gender": fixture.get("gender") or "male",
             "in_xi": in_team,                       # in the eleven listed for the match (named or probable)
             "xi_named": named and in_team}          # and the XIs are named
        if start:
            d["next_start"], d["next_match"] = start, fixture["id"]
        if r["key"] not in decided_map and r.get("how") != "admin":   # an admin's decision is never overwritten
            found = not str(r.get("id") or "").startswith("new:")
            st = status_for(r["confidence"], found)
            d.update({"status": st, "cricsheet_id": r["id"] if found else None,
                      "method": r["how"], "confidence": r["confidence"], "suggested_name": r.get("record_name"),
                      "n": r.get("n"), "last": r.get("last"), "recent": r.get("recent") or [],
                      "candidates": r.get("candidates") or [],
                      # set only on players to check: the console's queue and the phone alert read this field alone
                      "check_at": start if st == "review" else None})
        out.append((r["key"], d, {"matches": [fixture["id"]], "series": [fixture["series_id"]] if fixture.get("series_id") else []}))
    return out


def batch(coverage: Path, fixtures: dict[str, dict], decided_map: dict[str, dict], now: str) -> dict[str, tuple[dict, dict]]:
    """Every upcoming fixture's players: one write each, the soonest match as the player's next one."""
    writes: dict[str, tuple[dict, dict]] = {}
    for p in sorted((coverage / "matches").glob("*.json")):
        cov = json.loads(p.read_text())
        if not cov.get("resolution"):
            continue
        fx = fixtures.get(cov["id"], {})
        f = {**fx, **{k: cov.get(k) for k in ("id", "date", "start_time", "gender", "series_id") if cov.get(k)},
             "teams": fx.get("teams") or [], "live": fx.get("live") or {}}
        for k, d, add in updates(cov["resolution"], f, decided_map):
            held = writes.get(k)
            if held:                         # the same player in two fixtures: the next match is the soonest to come
                pair = [x for x in ((held[0].get("next_start"), held[0].get("next_match")),
                                    (d.get("next_start"), d.get("next_match"))) if x[0]]
                ahead = sorted(x for x in pair if x[0] >= now[:16])
                pick = ahead[0] if ahead else max(pair, default=(None, None))
                if pick[0]:
                    d = {**d, "next_start": pick[0], "next_match": pick[1]}
                add = {f: list(dict.fromkeys([*held[1].get(f, []), *v])) for f, v in add.items()}
            writes[k] = (d, add)
    return writes


def changed(writes: dict[str, tuple[dict, dict]], sent: dict[str, str]) -> dict[str, tuple[dict, dict]]:
    """Only what differs from the last publish (sent: key → fingerprint, kept between runs in the Actions cache)."""
    out = {}
    for k, (d, add) in writes.items():
        fp = hashlib.sha1(json.dumps([d, add], sort_keys=True).encode()).hexdigest()[:16]
        if sent.get(k) != fp:
            out[k] = (d, add)
            sent[k] = fp
    return out


def _fixtures(path: Path) -> dict[str, dict]:
    return {json.loads(p.read_text())["id"]: json.loads(p.read_text()) for p in sorted(path.glob("*.json"))}


@click.group()
def main() -> None:
    pass


@main.command("pull")
@click.option("--project", required=True)
@click.option("--out", type=click.Path(path_type=Path), required=True)
def pull_cmd(project: str, out: Path) -> None:
    """Write the admin's decisions to a file for resolve.py (CRICSIM_PLAYER_MAP)."""
    m = pull(project)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(m))
    by = {}
    for e in m.values():
        by[e.get("status", "?")] = by.get(e.get("status", "?"), 0) + 1
    click.echo(f"player map: {len(m)} decisions ({', '.join(f'{v} {k}' for k, v in sorted(by.items())) or 'none yet'})")


@main.command("push")
@click.option("--project", required=True)
@click.option("--coverage", type=click.Path(exists=True, path_type=Path), required=True)
@click.option("--fixtures", type=click.Path(exists=True, path_type=Path), default=Path("cricsim/fixtures"))
@click.option("--map", "map_path", type=click.Path(path_type=Path), default=None, help="The decisions as pulled")
@click.option("--sent", "sent_path", type=click.Path(path_type=Path), default=None,
              help="What earlier runs sent (kept in the Actions cache): unchanged players aren't written again")
def push_cmd(project: str, coverage: Path, fixtures: Path, map_path: Path | None, sent_path: Path | None) -> None:
    """Send what the matcher found for the coming fixtures to the map (and so to the admin console)."""
    decided_map = load(map_path) if map_path else pull(project)
    now = datetime.now(timezone.utc).isoformat(timespec="minutes")
    writes = batch(coverage, _fixtures(fixtures), decided_map, now)
    sent = load(sent_path) if sent_path else {}
    todo = changed(writes, sent)
    # decisions made while this publish ran (a minute or two): read again just before writing, so a suggestion never
    # lands on a player an admin has just decided
    late = {k for k in pull(project) if k in todo and k not in decided_map}
    for k in late:
        d, a = todo[k]
        todo[k] = ({f: v for f, v in d.items() if f not in SUGGESTION}, a)
        sent.pop(k, None)
    for d, _ in todo.values():
        d["last_seen"] = now
    n = commit(project, [(k, d) for k, (d, _) in todo.items()], appends={k: a for k, (_, a) in todo.items()}) if todo else 0
    if sent_path:
        sent_path.parent.mkdir(parents=True, exist_ok=True)
        sent_path.write_text(json.dumps(sent))
    review = sum(1 for d, _ in todo.values() if d.get("status") == "review")
    click.echo(f"player map: {len(writes)} players in the coming matches, {n} written ({review} to check)")


@main.command("pending")
@click.option("--project", required=True)
def pending_cmd(project: str) -> None:
    """How many admin decisions wait for a site update (printed), and clears the flag on them."""
    s = _session()
    url = f"https://firestore.googleapis.com/v1/{_root(project)}:runQuery"
    q = {"structuredQuery": {"from": [{"collectionId": "playerMap"}],
                             "where": {"fieldFilter": {"field": {"fieldPath": "pending"}, "op": "EQUAL", "value": {"booleanValue": True}}},
                             "limit": 200}}
    r = s.post(url, json=q, timeout=30)
    r.raise_for_status()
    keys = [x["document"]["name"].rsplit("/", 1)[-1] for x in r.json() if x.get("document")]
    if keys:
        commit(project, [(k, {"pending": False}) for k in keys], s)
    click.echo(len(keys))


@main.command("register")
@click.option("--parquet", type=click.Path(exists=True, path_type=Path), required=True)
@click.option("--out", type=click.Path(path_type=Path), required=True)
def register_cmd(parquet: Path, out: Path) -> None:
    """Every Cricsheet player we have, for the admin console's ID check: {id: [name, cricinfo id, last team, last
    match date, matches]}. Cricsheet's register is public."""
    import duckdb
    con = duckdb.connect()
    pl, mp, m = ((parquet / d / "*.parquet").as_posix() for d in ("players", "match_players", "matches"))
    rows = con.execute(f"""
        WITH apps AS (SELECT x.player_id, x.team, m.match_date FROM read_parquet('{mp}') x JOIN read_parquet('{m}') m USING (match_id)
                      WHERE x.player_id IS NOT NULL)
        SELECT p.player_id, p.name, p.key_cricinfo, arg_max(a.team, a.match_date), max(a.match_date), count(a.match_date)
        FROM read_parquet('{pl}') p LEFT JOIN apps a USING (player_id) GROUP BY 1, 2, 3""").fetchall()
    reg = {pid: [name, ci, team, str(last) if last else None, n] for pid, name, ci, team, last, n in rows if pid}
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(reg, separators=(",", ":")))
    click.echo(f"register: {len(reg)} players ({sum(1 for v in reg.values() if v[1])} with a Cricinfo ID) → {out}")


if __name__ == "__main__":
    main()
