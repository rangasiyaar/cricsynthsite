"""Fetch Cricsheet downloads (all matches, or just recently added) and the player register."""
from __future__ import annotations

import logging
import re
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

log = logging.getLogger(__name__)

BASE = "https://cricsheet.org"
SOURCES = {
    "all": f"{BASE}/downloads/all_json.zip",
    "recent": f"{BASE}/downloads/recently_added_30_json.zip",
    "people": f"{BASE}/register/people.csv",
    "names": f"{BASE}/register/names.csv",
    # batting hand / bowling style keyed by Cricsheet ID (see cricdata.attributes)
    "player_meta": "https://raw.githubusercontent.com/robjhyndman/cricketdata/master/data/player_meta.rda",
}


# Around the time the source rebuilds its archives it serves a near-empty file in their place (three nights in Dec 2026):
# ask again, for up to half an hour in all, rather than lose the night's refresh.
WAITS = (60, 120, 300, 600, 720)
MIN_BYTES = {"all": 20_000_000}


def _problem(kind: str, f: Path) -> str | None:
    """What is wrong with a downloaded file, if anything."""
    size = f.stat().st_size
    if size < MIN_BYTES.get(kind, 1):
        body = f.read_text(errors="replace")            # a web page in place of the file: keep what it says
        words = " ".join(re.sub(r"<(script|style)\b.*?</\1>|<[^>]+>", " ", body, flags=re.S | re.I).split())
        return f"only {size} bytes: {words[:600]!r}"
    if f.name.endswith(".zip.part") and not zipfile.is_zipfile(f):
        return f"not a zip file ({size} bytes)"
    return None


def fetch(kind: str, dest_dir: Path, sleep=time.sleep) -> Path:
    url = SOURCES[kind]
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / url.rsplit("/", 1)[-1]
    part = dest.with_name(dest.name + ".part")          # a bad download never replaces a good file
    req = urllib.request.Request(url, headers={"User-Agent": "CricSynthesis ingest (+https://cricsynthesis.in)"})
    for wait in (*WAITS, None):
        log.info("Downloading %s", url)
        try:
            with urllib.request.urlopen(req, timeout=300) as resp, part.open("wb") as fh:
                while chunk := resp.read(1 << 20):
                    fh.write(chunk)
            problem = _problem(kind, part)
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            problem = str(e)
        if problem is None:
            break
        if wait is None:
            part.unlink(missing_ok=True)
            raise RuntimeError(f"{url}: {problem} after {len(WAITS) + 1} tries")
        log.warning("%s: %s; trying again in %d s", url, problem, wait)
        sleep(wait)
    part.replace(dest)
    log.info("Saved %s (%.1f MB)", dest, dest.stat().st_size / 1e6)
    return dest
