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
                                       writes <out>/series/index.json and <out>/series/<id>.json (each page's summary)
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


def build_index(fixtures: list[dict], published: set[str], results: dict[str, dict], cfg: dict | None = None,
                today: str | None = None) -> dict:
    """One row per series with at least one published match: name, dates, formats, teams, match ids and status."""
    cfg = cfg or config()
    today = today or date.today().isoformat()
    groups: dict[str, list[dict]] = {}
    for fx in fixtures:
        sid = canonical(fx.get("series_id"), cfg)
        if sid:
            groups.setdefault(sid, []).append(fx)
    out = []
    for sid, every in groups.items():
        # dates and status from every fixture; the page lists only the published ones
        every.sort(key=lambda f: (f.get("date") or "", f.get("start_time") or "", f["id"]))
        rows = [r for r in every if r["id"] in published]
        if not rows:
            continue
        dates = [r["date"] for r in every if r.get("date")]
        done = [r for r in every if r["id"] in results]
        # by date: a match that is never scored (abandoned) must not keep its series live for good. A series stays
        # live through the day after its last match (a late start runs past midnight) unless every match has a result.
        after_last = dates and (date.fromisoformat(dates[-1]) + timedelta(days=1)).isoformat()
        status = "upcoming" if dates and dates[0] > today else \
                 "completed" if dates and (after_last < today or (len(done) == len(every) and dates[-1] <= today)) else "live"
        teams = Counter(t["name"] for r in rows for t in r.get("teams", []) if t.get("name"))
        out.append({"id": sid, "slug": sid, "name": display_name(rows, sid, cfg),
                    "start": dates[0] if dates else None, "end": dates[-1] if dates else None,
                    "formats": sorted({r.get("format") for r in rows if r.get("format")}),
                    "gender": "female" if sum(r.get("gender") == "female" for r in rows) * 2 > len(rows) else "male",
                    "teams": [t for t, _ in teams.most_common()], "matches": [r["id"] for r in rows],
                    "played": len(done), "status": status})
    # live and upcoming: soonest first; completed: most recently finished first
    ahead = sorted((s for s in out if s["status"] != "completed"),
                   key=lambda s: (s["status"] != "live", s["start"] or "", s["name"]))
    past = sorted((s for s in out if s["status"] == "completed"), key=lambda s: (s["end"] or "", s["name"]), reverse=True)
    return {"series": ahead + past, "redirects": {a: canonical(a, cfg) for a in cfg["merged"]}}


def _balls(overs) -> int:
    o = str(overs or "0")
    whole, _, part = o.partition(".")
    return int(whole or 0) * 6 + int(part or 0)


def summary(row: dict, results: dict[str, dict], cards: dict[str, dict], top: int = 5) -> dict:
    """A series page's summary: the table (played, won, lost, no result per team), how often the forecast favourite
    won, and the leading run scorers and wicket takers from the scorecards."""
    table: dict[str, dict] = {}
    called = decided = 0
    bat: dict[tuple[str, str], dict] = {}
    bowl: dict[tuple[str, str], dict] = {}
    for mid in row["matches"]:
        r = results.get(mid)
        if r:
            for t in r.get("teams", []):
                e = table.setdefault(t["name"], {"team": t["name"], "played": 0, "won": 0, "lost": 0, "no_result": 0})
                e["played"] += 1
                w = r.get("winner")
                e["won" if w == t["name"] else "lost" if w else "no_result"] += 1
            if r.get("favourite_won") is not None:
                decided += 1
                called += bool(r["favourite_won"])
        inns = (cards.get(mid) or {}).get("innings") or []
        for k, inn in enumerate(inns):
            other = next((x.get("team") for j, x in enumerate(inns) if j != k and x.get("team") != inn.get("team")), None)
            for b in inn.get("batting") or []:
                if not b.get("name") or b.get("balls") is None:
                    continue
                e = bat.setdefault((b["name"].lower(), inn.get("team") or ""),
                                   {"name": b["name"], "team": inn.get("team"), "runs": 0, "balls": 0, "innings": 0})
                e["runs"] += int(b.get("runs") or 0)
                e["balls"] += int(b.get("balls") or 0)
                e["innings"] += 1
            for b in inn.get("bowling") or []:
                if not b.get("name"):
                    continue
                e = bowl.setdefault((b["name"].lower(), other or ""),
                                    {"name": b["name"], "team": other, "wickets": 0, "runs": 0, "balls": 0})
                e["wickets"] += int(b.get("wickets") or 0)
                e["runs"] += int(b.get("runs") or 0)
                e["balls"] += _balls(b.get("overs"))
    order = sorted(table.values(), key=lambda e: (-e["won"], e["lost"], e["team"]))
    return {**row, "table": order, "forecast": {"called": called, "decided": decided},
            "batting": sorted(bat.values(), key=lambda e: (-e["runs"], e["balls"], e["name"]))[:top],
            "bowling": sorted((e for e in bowl.values() if e["wickets"]), key=lambda e: (-e["wickets"], e["runs"], e["name"]))[:top]}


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
    cards = {c["id"]: c for c in _load(scorecards)} if scorecards.is_dir() else {}
    for row in idx["series"]:                    # one file per series: its page's summary
        (out / "series" / f"{row['id']}.json").write_text(json.dumps(summary(row, results, cards), separators=(",", ":")))
    n = stamp(out, rows, cfg)
    by = Counter(s["status"] for s in idx["series"])
    click.echo(f"series: {len(idx['series'])} ({by['live']} live, {by['upcoming']} upcoming, {by['completed']} completed); "
               f"{n} documents stamped")


if __name__ == "__main__":
    main()
