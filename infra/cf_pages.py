"""Cloudflare Pages settings for the static site, generated from firebase.json so the two hosts behave the same.

Writes <out>/_redirects (plus a 301 to the hub for each match page no longer in the build) and <out>/_headers (Pages reads them from the deployed folder) and checks the folder against
the Pages free-plan limits (20,000 files per deployment, 25 MiB per file).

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
import sys
from pathlib import Path

MAX_FILES, WARN_FILES, MAX_BYTES = 20_000, 18_000, 25 * 1024 * 1024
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


def gone(out: Path, ids: list[str], budget: int) -> list[str]:
    """301s for the pages of matches retired from this build (no match centre page), newest first, within `budget`."""
    lines = []
    for mid in ids:
        if (out / "match" / mid / "index.html").exists():
            continue                           # a match still in the build: its other pages come and go with it
        for src, dest in GONE:
            path = src.format(mid)
            if not (out / path.strip("/") / "index.html").exists():
                lines.append(f"{path} {dest} 301")
    if len(lines) > budget:
        print(f"::warning::{len(lines)} retired match pages but room for {budget} redirects: the oldest go without one")
        lines = lines[:budget]
    return lines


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
        msg = f"{len(files)} files: close to the Pages limit of {MAX_FILES}; move /data to R2 or retire old match pages"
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
