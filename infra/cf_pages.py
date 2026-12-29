"""Cloudflare Pages settings for the static site, generated from firebase.json so the two hosts behave the same.

Writes <out>/_redirects (plus a 301 to the hub for each match page no longer in the build) and <out>/_headers (Pages reads them from the deployed folder) and checks the folder against
the Pages free-plan limits (20,000 files per deployment, 25 MiB per file).

Keeps the deployment small, in this order:
1. drops Next's prefetch segments (__next*.txt, three per page): without them the router loads a page's index.txt instead;
2. over CAP_FILES, retires finished matches' extra pages (playing XI, fantasy, preview), oldest match first;
3. still over, retires whole matches (match centre and result pages), oldest first.
Matches from the last KEEP_DAYS days, and any still to come, are never retired. /data is never touched: the next publish
reads the frozen forecasts from the live site.

    python3 infra/cf_pages.py --firebase firebase.json --out app/out

Conversions: Firebase "**" globs become Pages splats ("/*"); the one regex redirect (^/results/?$) becomes two exact
rules. Pages joins repeated headers with commas, so the cache rules are written for paths that don't overlap: the
hashed build assets (/_next/static/) get the year-long immutable cache; HTML keeps Pages' default (revalidate every
time, the edge cache is purged on each deployment).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
from datetime import date, timedelta
from pathlib import Path

MAX_FILES, WARN_FILES, MAX_BYTES = 20_000, 18_000, 25 * 1024 * 1024
CAP_FILES, KEEP_DAYS = 15_000, 14     # over the cap, the oldest matches' pages are retired; the last two weeks never are
OWN_FILES = 3                         # _redirects, _headers and data/build.json, written after the trim
MAX_STATIC_REDIRECTS = 2_000          # Pages: static rules per project (dynamic ones, with splats, have their own 100)

# A match's pages that this build no longer has (its forecast was never archived) send old links to the hub instead of a
# 404. Pages follows a redirect even when a file matches, so a rule is only written for a page that is not in the build.
GONE = [("/previews/{}/", "/previews/"), ("/fantasy/{}/", "/fantasy/"), ("/match/{}/", "/matches/"),
        ("/match/{}/fantasy/", "/matches/"), ("/match/{}/playing-xi/", "/matches/"), ("/results/{}/", "/matches/")]


def glob_to_splat(src: str) -> str:
    s = src.replace("/**", "/*").replace("**", "*")
    return s if s.startswith("/") else "/" + s


def redirects(site: dict) -> list[str]:
    out = []
    for r in site.get("redirects", []):
        dest, code = r["destination"], r.get("type", 301)
        if "regex" in r:
            if r["regex"] != "^/results/?$":
                raise SystemExit(f"cf_pages: convert this regex redirect by hand: {r['regex']}")
            out += [f"/results/ {dest} {code}", f"/results {dest} {code}"]
            continue
        out.append(f"{glob_to_splat(r['source'])} {dest} {code}")
    return out


def match_ids(dirs: list[Path]) -> list[str]:
    """Every match we have ever had a fixture or a scorecard for, newest first (ids end in the match date)."""
    ids = {p.stem for d in dirs if d.is_dir() for p in d.glob("*.json")}
    return sorted(ids, key=lambda i: (i[-10:], i), reverse=True)


EXTRAS = ["match/{}/playing-xi", "match/{}/fantasy", "fantasy/{}", "previews/{}"]      # retired first
WHOLE = ["match/{}", "results/{}"]


def count(p: Path) -> int:
    return sum(1 for x in p.rglob("*") if x.is_file())


def drop_segments(out: Path) -> int:
    """Next's prefetch segments. A page works without them (the router falls back to its index.txt)."""
    files = [p for p in out.rglob("__next*.txt") if p.is_file()]
    for p in files:
        p.unlink()
    return len(files)


def retire(out: Path, today: date, cap: int = CAP_FILES) -> dict[str, list[str]]:
    """Removes the oldest matches' pages until the folder is within `cap`: extra pages first, then whole matches."""
    done: dict[str, list[str]] = {"extras": [], "whole": []}
    total, limit = count(out) + OWN_FILES, (today - timedelta(days=KEEP_DAYS)).isoformat()
    ids = {p.name for d in ("match", "previews", "fantasy", "results") if (out / d).is_dir() for p in (out / d).iterdir() if p.is_dir()}
    # ids end in the match date; one without a date is left alone
    old = sorted((i for i in ids if re.search(r"-\d{4}-\d\d-\d\d$", i) and i[-10:] < limit), key=lambda i: (i[-10:], i))
    for step, pages in (("extras", EXTRAS), ("whole", WHOLE)):
        for mid in old:
            if total <= cap:
                return done
            dirs = [d for d in (out / p.format(mid) for p in pages) if d.is_dir()]
            for d in dirs:
                total -= count(d)
                shutil.rmtree(d)
            if dirs:
                done[step].append(mid)
    return done


def unlist(out: Path) -> int:
    """Takes match pages that are no longer in the folder out of the sitemap."""
    f = out / "sitemap.xml"
    if not f.exists():
        return 0
    n = 0

    def keep(m: re.Match) -> str:
        nonlocal n
        path = re.search(r"<loc>https?://[^/]+/((?:match|results|previews|fantasy)/[^<]+?)/?</loc>", m[0])
        if not path or (out / path[1] / "index.html").exists():
            return m[0]
        n += 1
        return ""
    f.write_text(re.sub(r"<url>.*?</url>\s*", keep, f.read_text(), flags=re.S))
    return n


def gone(out: Path, ids: list[str], budget: int) -> list[str]:
    """301s for match pages not in this build, newest first, within `budget`: to the match's own page while it has one,
    else to the hub. Older ones than the budget covers are sent on by the 404 page (send_on)."""
    lines = []
    for mid in ids:
        has_match = (out / "match" / mid / "index.html").exists()
        for src, dest in GONE:
            path = src.format(mid)
            if (out / path.strip("/") / "index.html").exists():
                continue
            if has_match:
                # its result may simply not be in yet, and recent matches' other pages come and go with it
                if src.startswith("/results/") or mid[-10:] >= (date.today() - timedelta(days=KEEP_DAYS)).isoformat():
                    continue
                dest = f"/match/{mid}/"
            lines.append(f"{path} {dest} 301")
    if len(lines) > budget:
        print(f"cf_pages: {len(lines)} retired match pages, room for {budget} redirects: the 404 page sends the oldest on")
        lines = lines[:budget]
    return lines


SEND_ON = """<script>(function(){var m=/^\\/(match|results|previews|fantasy)\\/([^\\/]+)\\/?(.*)$/.exec(location.pathname);
if(m)location.replace(m[1]==="match"&&!m[3]?"/matches/":"/match/"+m[2]+"/")})()</script>"""


def send_on(out: Path) -> None:
    """The 404 page sends an old address on to the match's page, and that one to the matches hub if it is gone too (Pages has
    room for 2,000 fixed redirects only)."""
    f = out / "404.html"
    if f.exists() and SEND_ON not in (html := f.read_text()):
        assert "<head>" in html, "cf_pages: 404.html has no <head>"
        f.write_text(html.replace("<head>", "<head>" + SEND_ON, 1))


def headers(site: dict) -> list[str]:
    by_source = {h["source"]: {x["key"]: x["value"] for x in h["headers"]} for h in site.get("headers", [])}
    blocks: list[tuple[str, dict]] = []
    security = by_source.get("**", {})
    if security:
        blocks.append(("/*", security))
    asset_cache = by_source.get("**/*.@(js|css|woff2|ttf|png|svg|webp)", {}).get("Cache-Control")
    if asset_cache:
        blocks.append(("/_next/static/*", {"Cache-Control": asset_cache}))
    for src in ("/data/**", "/download/app.json", "/pypi/**"):
        if src in by_source:
            blocks.append((glob_to_splat(src), by_source[src]))
    robots = next((v for k, v in by_source.items() if k.startswith("/@(admin|account)")), None)
    if robots:
        for p in ("/admin/*", "/account/*"):
            blocks.append((p, robots))
    lines = []
    for path, hs in blocks:
        lines.append(path)
        lines += [f"  {k}: {v}" for k, v in hs.items()]
    return lines


def check(out: Path) -> None:
    files = [p for p in out.rglob("*") if p.is_file()]
    if (out / "data").is_dir():   # for the admin console's health page: size of this deployment against the Pages limits
        (out / "data" / "build.json").write_text(json.dumps({"files": len(files) + 1, "max_files": MAX_FILES,
                                                              "bytes": sum(p.stat().st_size for p in files)}) + "\n")
        files.append(out / "data" / "build.json")
    big = [(p, p.stat().st_size) for p in files if p.stat().st_size > MAX_BYTES]
    print(f"cf_pages: {len(files)} files ({sum(p.stat().st_size for p in files) / 1e6:.0f} MB)")
    if big:
        raise SystemExit("cf_pages: files over 25 MiB (Pages refuses them): " + ", ".join(f"{p} {s}" for p, s in big))
    if len(files) > MAX_FILES:
        raise SystemExit(f"cf_pages: {len(files)} files, over the Pages limit of {MAX_FILES} per deployment")
    if len(files) > WARN_FILES:
        msg = f"{len(files)} files: close to the Pages limit of {MAX_FILES}; retiring old match pages no longer frees enough: move /data to R2"
        print(f"::warning::{msg}" if os.environ.get("GITHUB_ACTIONS") else f"cf_pages: {msg}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--firebase", type=Path, default=Path("firebase.json"))
    ap.add_argument("--out", type=Path, default=Path("app/out"))
    ap.add_argument("--matches", type=Path, nargs="*", default=[Path("cricsim/fixtures"), Path("cricsim/results")],
                    help="Folders of match files (fixtures, scorecards): every match that ever had pages")
    a = ap.parse_args()
    hosting = json.loads(a.firebase.read_text())["hosting"]
    site = next(h for h in (hosting if isinstance(hosting, list) else [hosting]) if h.get("public") == "app/out")
    print(f"cf_pages: {drop_segments(a.out)} prefetch files dropped")
    retired = retire(a.out, date.today())
    if any(retired.values()):
        print(f"cf_pages: over {CAP_FILES} files, so retired the oldest matches' pages: extra pages of "
              f"{len(retired['extras'])} matches, all pages of {len(retired['whole'])}; {unlist(a.out)} sitemap entries removed")
        for step, ids in retired.items():
            if ids:
                print(f"cf_pages:   {step}: {ids[0]} to {ids[-1]}")
    send_on(a.out)
    r, h = redirects(site), headers(site)
    g = gone(a.out, match_ids(a.matches), MAX_STATIC_REDIRECTS - len(r) - 50)
    r = g + r                                  # exact rules first, the site's splat rules after
    print(f"cf_pages: {len(g)} redirects for retired match pages")
    (a.out / "_redirects").write_text("\n".join(r) + "\n")
    (a.out / "_headers").write_text("\n".join(h) + "\n")
    print(f"cf_pages: {len(r)} redirects, {sum(1 for x in h if not x.startswith(' '))} header rules")
    check(a.out)


if __name__ == "__main__":
    sys.exit(main())
