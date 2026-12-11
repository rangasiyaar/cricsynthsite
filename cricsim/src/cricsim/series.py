"""Series: which series (one edition of a league, tour or tournament) each match belongs to.

Every fixture carries a `series_id`, set once when the fixture is made and never derived again, so a series page keeps
its address whatever the sources later call it. A new fixture joins the edition of the same series that has a match
within GAP_DAYS of it; otherwise it starts a new edition, named by its year.

    "Nepal Premier League · 12th Match" and "Nepal Premier League 2026 · Final"  → nepal-premier-league-2026
    "Ireland tour of Namibia, 2026 · 2nd ODI"                                    → ireland-tour-of-namibia-2026

cricsim/series.json (edited by hand or from the admin console) holds the corrections:
    aliases  base slug → base slug   two names for one series ("wbbl" → "women-s-big-bash-league")
    names    series id → display name
    merged   series id → series id   one series split in two: the first is shown as the second, its page redirects

python -m cricsim.series backfill      gives every fixture without one a series_id (written to the fixture file)
python -m cricsim.series index --out data/publish
                                       writes <out>/series/index.json and <out>/series/<id>.json (one per page, with scores for matches
                                       that have no published forecast)
                                       and adds series_id to the published documents
"""
from __future__ import annotations

import json
import re
import unicodedata
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

import click

CONFIG = Path(__file__).resolve().parents[2] / "series.json"
GAP_DAYS = 45
_YEAR = r"(?:19|20)\d{2}(?:\s*[-/]\s*(?:19|20)?\d{2})?"
_TRAILING_YEAR = re.compile(rf"(?:,?\s*{_YEAR})+\s*$")


def slug(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    s = s.lower().replace("&", " and ")
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def raw_name(competition: str | None) -> str:
    """The series part of a fixture's competition text: "Ireland tour of Namibia, 2026 · 2nd ODI" → "Ireland tour of
    Namibia, 2026"."""
    return re.sub(r"\s+", " ", (competition or "").split(" · ")[0]).strip()


def base_name(competition: str | None) -> str:
    """The series name without its year: "Ireland tour of Namibia, 2026" → "Ireland tour of Namibia"."""
    return _TRAILING_YEAR.sub("", raw_name(competition)).strip(" ,")


def year_label(competition: str | None) -> str | None:
    """The season written in the name, if any: "The Ford Trophy 2026-27" → "2026-27"."""
    m = re.search(rf"({_YEAR})\s*$", raw_name(competition))
    return re.sub(r"\s+", "", m.group(1)).replace("/", "-") if m else None


def config(path: Path = CONFIG) -> dict:
    try:
        c = json.loads(path.read_text())
    except (OSError, ValueError):
        c = {}
    return {"aliases": c.get("aliases", {}), "names": c.get("names", {}), "merged": c.get("merged", {})}


def firestore_fixes(project: str, session=None) -> dict:
    """The corrections made in the admin console (seriesFix/{series id}: name, mergedInto), read with the workflow's
    Google credentials. They win over cricsim/series.json."""
    if session is None:
        import google.auth
        from google.auth.transport.requests import AuthorizedSession
        creds, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/datastore"])
        session = AuthorizedSession(creds)
    url = f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents/seriesFix"
    out: dict = {"names": {}, "merged": {}}
    token = None
    while True:
        r = session.get(url, params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30)
        r.raise_for_status()
        body = r.json()
        for d in body.get("documents", []):
            sid = d["name"].rsplit("/", 1)[-1]
            f = {k: v.get("stringValue") for k, v in d.get("fields", {}).items()}
            if f.get("name"):
                out["names"][sid] = f["name"]
            if f.get("mergedInto") and f["mergedInto"] != sid:
                out["merged"][sid] = f["mergedInto"]
        token = body.get("nextPageToken")
        if not token:
            return out


_JUNK = re.compile(r"^(?:T20Is?|ODIs?|T20|T10|Tests?|One-?Day)\b\s*,", re.I)


def junk_name(competition: str | None) -> bool:
    """A competition the source left out and filled with the match's format and ground ("T20I, Ekana Stadium,
    Lucknow"): no series name to go on."""
    return bool(_JUNK.match(raw_name(competition))) or not base_name(competition)


def _teams(fx: dict) -> frozenset[str]:
    return frozenset(t.get("name", "").lower() for t in fx.get("teams", []) if t.get("name"))


def base_key(fx: dict, cfg: dict) -> str | None:
    """The series' key without its edition (women's series carry "Women" in their names; the gender field is not
    reliable enough to split by)."""
    b = slug(base_name(fx.get("competition")))
    if not b:
        return None
    seen = set()
    while b in cfg["aliases"] and b not in seen:
        seen.add(b)
        b = cfg["aliases"][b]
    return b


def _day(fx: dict) -> date | None:
    try:
        return date.fromisoformat(fx.get("date") or "")
    except ValueError:
        return None


def assign(fx: dict, others: list[dict], cfg: dict | None = None) -> str | None:
    """The series id for `fx`: its own if it has one, else the edition of the same series with a match within
    GAP_DAYS among `others` (fixtures that already have one), else a new edition."""
    if fx.get("series_id"):
        return fx["series_id"]
    cfg = cfg or config()
    b, d = base_key(fx, cfg), _day(fx)
    if junk_name(fx.get("competition")) and d:
        # no series name: the series the same two teams are playing within GAP_DAYS, if there is one
        same = Counter(o["series_id"] for o in others if o.get("series_id") and _teams(o) == _teams(fx)
                       and (od := _day(o)) and abs((od - d).days) <= GAP_DAYS)
        if same:
            return same.most_common(1)[0][0]
    if not b:
        return None
    near: Counter[str] = Counter()
    taken = set()
    for o in others:
        sid = o.get("series_id")
        if not sid:
            continue
        taken.add(sid)
        od = _day(o)
        if base_key(o, cfg) == b and d and od and abs((od - d).days) <= GAP_DAYS:
            near[sid] += 1
    if near:
        return near.most_common(1)[0][0]
    sid = f"{b}-{d.year if d else 'tba'}"
    n = 2
    while sid in taken:                                  # a second edition in the same year
        sid = f"{b}-{d.year if d else 'tba'}-{n}"
        n += 1
    return sid


def backfill(fixtures: list[dict], cfg: dict | None = None) -> list[dict]:
    """Every fixture without a series_id gets one, oldest first, so an edition is named by its first match."""
    cfg = cfg or config()
    done = [f for f in fixtures if f.get("series_id")]
    changed = []
    for fx in sorted((f for f in fixtures if not f.get("series_id")), key=lambda f: (f.get("date") or "", f.get("id") or "")):
        sid = assign(fx, done, cfg)
        if sid:
            fx["series_id"] = sid
            done.append(fx)
            changed.append(fx)
    return changed


def canonical(sid: str | None, cfg: dict) -> str | None:
    seen = set()
    while sid in cfg["merged"] and sid not in seen:
        seen.add(sid)
        sid = cfg["merged"][sid]
    return sid


def display_name(rows: list[dict], sid: str, cfg: dict) -> str:
    if sid in cfg["names"]:
        return cfg["names"][sid]
    bases = Counter(base_name(r.get("competition")) for r in rows if base_name(r.get("competition")))
    key = base_key(rows[0], cfg) if rows else None
    # a name that is the series' own (not one of its aliases) first, then the commonest, then the longest
    longest = max(bases, key=lambda n: (slug(n) == key, bases[n], len(n))) if bases else sid
    labels = Counter(y for r in rows if (y := year_label(r.get("competition"))))
    if labels:
        label = labels.most_common(1)[0][0]
    else:
        years = sorted({d.year for r in rows if (d := _day(r))})
        label = (str(years[0]) if len(years) == 1 else f"{years[0]}-{str(years[-1])[2:]}") if years else ""
    return f"{longest} {label}".strip()


def is_women(rows: list[dict], name: str) -> bool:
    """Women's if the name or a team says so, or any fixture is marked women's (the source marks some women's
    matches as men's, never the other way round)."""
    return "women" in name.lower() or any(r.get("gender") == "female" for r in rows) or \
        any("women" in (t.get("name") or "").lower() for r in rows for t in r.get("teams", []))


def build_index(fixtures: list[dict], published: set[str], results: dict[str, dict], cfg: dict | None = None,
                today: str | None = None) -> dict:
    """One row per series: name, dates, formats, teams, status, every match (`fixtures`) and the ones with a
    published forecast (`matches`)."""
    cfg = cfg or config()
    today = today or date.today().isoformat()
    groups: dict[str, list[dict]] = {}
    for fx in fixtures:
        sid = canonical(fx.get("series_id"), cfg)
        if sid:
            groups.setdefault(sid, []).append(fx)
    out = []
    for sid, every in groups.items():
        every.sort(key=lambda f: (f.get("date") or "", f.get("start_time") or "", f["id"]))
        dates = [r["date"] for r in every if r.get("date")]
        done = [r for r in every if r["id"] in results]
        # by date: a match that is never scored (abandoned) must not keep its series live for good. A series stays
        # live through the day after its last match (a late start runs past midnight) unless every match has a result.
        after_last = dates and (date.fromisoformat(dates[-1]) + timedelta(days=1)).isoformat()
        status = "upcoming" if dates and dates[0] > today else \
                 "completed" if dates and (after_last < today or (len(done) == len(every) and dates[-1] <= today)) else "live"
        teams = Counter(t["name"] for r in every for t in r.get("teams", []) if t.get("name"))
        name = display_name(every, sid, cfg)
        out.append({"id": sid, "slug": sid, "name": name,
                    "start": dates[0] if dates else None, "end": dates[-1] if dates else None,
                    "formats": sorted({r.get("format") for r in every if r.get("format")}),
                    "gender": "female" if is_women(every, name) else "male",
                    "teams": [t for t, _ in teams.most_common()], "fixtures": [r["id"] for r in every],
                    "matches": [r["id"] for r in every if r["id"] in published],
                    "played": len(done), "status": status})
    # live and upcoming: soonest first; completed: most recently finished first
    ahead = sorted((s for s in out if s["status"] != "completed"),
                   key=lambda s: (s["status"] != "live", s["start"] or "", s["name"]))
    past = sorted((s for s in out if s["status"] == "completed"), key=lambda s: (s["end"] or "", s["name"]), reverse=True)
    return {"series": ahead + past, "redirects": {a: canonical(a, cfg) for a in cfg["merged"]}}


def page(row: dict, fixtures: dict[str, dict], cards: dict[str, dict]) -> dict:
    """A series page's file: the index row, plus the matches with no published forecast (an older match, or one
    whose forecast didn't publish), each with its scores when we have the scorecard."""
    others = []
    for mid in row["fixtures"]:
        if mid in row["matches"] or mid not in fixtures:
            continue
        fx = fixtures[mid]
        inns = (cards.get(mid) or {}).get("innings") or []
        others.append({"id": mid, "title": fx.get("title"), "date": fx.get("date"), "start_time": fx.get("start_time"),
                       "competition": fx.get("competition"), "format": fx.get("format"),
                       "teams": [{"name": t.get("name"), "short": t.get("short") or (t.get("name") or "")[:3].upper()}
                                 for t in fx.get("teams", [])],
                       "scores": [{"team": i.get("team"), "runs": i.get("runs"), "wickets": i.get("wickets"),
                                   "overs": str(i.get("overs") or "")} for i in inns if i.get("team")] or None})
    # every match's title and start, for the admin console's match picker
    titles = {mid: {"title": fixtures[mid].get("title"), "date": fixtures[mid].get("date"),
                    "start_time": fixtures[mid].get("start_time")} for mid in row["fixtures"] if mid in fixtures}
    return {**row, "others": others, "titles": titles}


def _load(dir_: Path) -> list[dict]:
    return [json.loads(p.read_text()) for p in sorted(dir_.glob("*.json"))]


def stamp(out: Path, fixtures: list[dict], cfg: dict) -> int:
    """Adds series_id to the published match documents and to the cards in index.json, results/index.json and
    archive.json, so the site groups by it. Only that one field is added; nothing else in a frozen forecast changes."""
    sid = {f["id"]: canonical(f.get("series_id"), cfg) for f in fixtures if f.get("series_id")}
    n = 0
    for p in (out / "matches").glob("*.json"):
        if p.name.endswith(".pack.json"):
            continue
        doc = json.loads(p.read_text())
        s = sid.get(p.stem)
        if s and doc.get("match", {}).get("series_id") != s:
            doc["match"]["series_id"] = s
            p.write_text(json.dumps(doc, separators=(",", ":")))
            n += 1
    for name, key in (("index.json", "matches"), ("results/index.json", "matches"), ("archive.json", "matches")):
        p = out / name
        if not p.exists():
            continue
        idx = json.loads(p.read_text())
        for row in idx.get(key, []):
            if sid.get(row.get("id")):
                row["series_id"] = sid[row["id"]]
        p.write_text(json.dumps(idx, separators=(",", ":")))
    return n


@click.group()
def main() -> None:
    pass


@main.command("backfill")
@click.option("--fixtures", type=click.Path(exists=True, path_type=Path), default=Path("cricsim/fixtures"))
@click.option("--dry-run", is_flag=True)
def backfill_cmd(fixtures: Path, dry_run: bool) -> None:
    """Give every fixture without a series_id one, written into its file."""
    paths = {}
    rows = []
    for p in sorted(fixtures.glob("*.json")):
        fx = json.loads(p.read_text())
        paths[fx["id"]] = p
        rows.append(fx)
    changed = backfill(rows)
    for fx in changed:
        if not dry_run:
            paths[fx["id"]].write_text(json.dumps(fx, indent=2, ensure_ascii=False) + "\n")
    ids = Counter(f["series_id"] for f in changed)
    for sid, n in sorted(ids.items()):
        click.echo(f"{n:4d}  {sid}")
    click.echo(f"{len(changed)} fixtures given a series ({len(ids)} series){' (dry run)' if dry_run else ''}")


@main.command("index")
@click.option("--fixtures", type=click.Path(exists=True, path_type=Path), default=Path("cricsim/fixtures"))
@click.option("--scorecards", type=click.Path(path_type=Path), default=Path("cricsim/results"))
@click.option("--out", type=click.Path(exists=True, path_type=Path), default=Path("data/publish"))
@click.option("--firestore", "project", default=None, help="Firestore project: also apply the admin console's corrections")
def index_cmd(fixtures: Path, scorecards: Path, out: Path, project: str | None) -> None:
    """Write <out>/series/index.json from the fixtures and the published documents, and stamp series_id on them."""
    cfg = config()
    if project:
        try:
            fix = firestore_fixes(project)
            cfg["names"].update(fix["names"])
            cfg["merged"].update(fix["merged"])
            click.echo(f"console corrections: {len(fix['names'])} names, {len(fix['merged'])} merges")
        except Exception as e:                       # the pages still build, just without the latest corrections
            click.echo(f"::warning::series corrections not read from Firestore: {e}")
    rows = _load(fixtures)
    backfill(rows, cfg)                     # fixtures written by hand since the last backfill: named for this run only
    published = {p.stem for p in (out / "matches").glob("*.json") if not p.name.endswith(".pack.json")}
    res = json.loads((out / "results" / "index.json").read_text()) if (out / "results" / "index.json").exists() else {}
    results = {r["id"]: r for r in res.get("matches", [])}
    idx = build_index(rows, published, results, cfg)
    (out / "series").mkdir(parents=True, exist_ok=True)
    (out / "series" / "index.json").write_text(json.dumps(idx, separators=(",", ":")))
    by_id = {f["id"]: f for f in rows}
    cards = {c["id"]: c for c in _load(scorecards)} if scorecards.is_dir() else {}
    for row in idx["series"]:                    # one file per series, for its page
        (out / "series" / f"{row['id']}.json").write_text(json.dumps(page(row, by_id, cards), separators=(",", ":")))
    n = stamp(out, rows, cfg)
    by = Counter(s["status"] for s in idx["series"])
    click.echo(f"series: {len(idx['series'])} ({by['live']} live, {by['upcoming']} upcoming, {by['completed']} completed); "
               f"{n} documents stamped")


if __name__ == "__main__":
    main()
