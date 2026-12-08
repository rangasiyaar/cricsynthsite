"""Look at a website as a possible source of fixtures, XIs and scorecards, from where our jobs run (GitHub's servers).

    python3 infra/probe_source.py https://example.com/ [--pages 4]

Fetches the home page, robots.txt and the sitemaps it names, then a few match pages it links to, and prints for each:
status, size, how it's built (server-rendered, Next.js data, JSON-LD), the data endpoints it mentions, and whether the
words for toss, playing XI, squads and scorecards appear. Read-only, a handful of requests, standard library only.
"""
from __future__ import annotations

import argparse
import gzip
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
WORDS = {"toss": r"\btoss\b", "playing XI": r"playing\s*(xi|11)", "squad": r"\bsquads?\b", "scorecard": r"scorecard",
         "commentary": r"commentary", "batting": r"\bbatt(ing|er)\b", "bowling": r"\bbowl(ing|er)\b"}
MATCH = re.compile(r"(live|score|scorecard|match|vs|-v-)", re.I)


def fetch(url: str) -> tuple[int | str, dict, str]:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,application/xhtml+xml,application/xml,application/json;q=0.9,*/*;q=0.8",
                                               "Accept-Encoding": "gzip", "Accept-Language": "en-IN,en;q=0.9"})
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            body = r.read()
            if r.headers.get("Content-Encoding") == "gzip":
                body = gzip.decompress(body)
            return r.status, dict(r.headers), body.decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers or {}), (e.read() or b"").decode("utf-8", "replace")[:2000]
    except Exception as e:  # noqa: BLE001 - report any failure as the result
        return f"{type(e).__name__}: {e}", {}, ""


def describe(url: str, status, headers: dict, text: str) -> dict:
    title = re.search(r"<title[^>]*>(.*?)</title>", text, re.S | re.I)
    ld = re.findall(r'<script[^>]+application/ld\+json[^>]*>(.*?)</script>', text, re.S | re.I)
    ld_types = []
    for blob in ld:
        try:
            j = json.loads(blob)
            for x in (j if isinstance(j, list) else j.get("@graph", [j]) if isinstance(j, dict) else []):
                if isinstance(x, dict):
                    ld_types.append(str(x.get("@type")))
        except Exception:  # noqa: BLE001
            ld_types.append("unparsed")
    endpoints = sorted({m for m in re.findall(r"""["'(](https?://[^"'()\s]+?(?:/api/|\.json|graphql|/feed|/v\d/)[^"'()\s]*)""", text)})
    rel_api = sorted({m for m in re.findall(r"""["'](/[^"'\s]*?(?:/api/|\.json|graphql)[^"'\s]*)["']""", text)})
    plain = re.sub(r"<script.*?</script>|<style.*?</style>", " ", text, flags=re.S | re.I)
    plain = re.sub(r"<[^>]+>", " ", plain)
    return {
        "url": url, "status": status, "bytes": len(text), "server": headers.get("Server") or headers.get("server"),
        "cf": "cf-ray" in {k.lower() for k in headers}, "type": headers.get("Content-Type") or headers.get("content-type"),
        "title": re.sub(r"\s+", " ", title.group(1)).strip()[:120] if title else None,
        "next_data": "__NEXT_DATA__" in text, "nuxt": "__NUXT__" in text, "initial_state": "__INITIAL_STATE__" in text or "__PRELOADED_STATE__" in text,
        "json_ld": ld_types[:10], "endpoints": endpoints[:15], "relative_api": rel_api[:15],
        "words_in_text": {k: len(re.findall(p, plain, re.I)) for k, p in WORDS.items()},
        "words_in_scripts": {k: len(re.findall(p, text, re.I)) - len(re.findall(p, plain, re.I)) for k, p in WORDS.items()},
    }


def links(base: str, text: str) -> list[str]:
    host = urllib.parse.urlparse(base).netloc
    out = []
    for h in re.findall(r'href="([^"#]+)"', text):
        u = urllib.parse.urljoin(base, h)
        if urllib.parse.urlparse(u).netloc == host and u not in out:
            out.append(u)
    return out


def scripts(url: str, text: str) -> None:
    """Script files and inline snippets that look like data calls (ajax, REST, fetch)."""
    srcs = re.findall(r'<script[^>]+src="([^"]+)"', text)
    print(f"  scripts on {url}: " + ", ".join(s.split("?")[0].rsplit("/", 2)[-2] + "/" + s.split("?")[0].rsplit("/", 1)[-1] for s in srcs[:30]))
    for m in re.finditer(r"(admin-ajax\.php|wp-json[^\"'\s]*|fetch\(\s*[\"'][^\"']+|ajax_?url[\"']?\s*[:=]\s*[\"'][^\"']+|action[\"']?\s*[:=]\s*[\"'][a-z_]+|https?://[a-z0-9.-]*(api|feed|data)[a-z0-9.-]*\.[a-z]+[^\"'\s]*)", text, re.I):
        print("    data call:", text[max(0, m.start() - 60): m.end() + 80].replace("\n", " ")[:220])


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("url")
    ap.add_argument("--pages", type=int, default=4)
    ap.add_argument("--extra", default="", help="more pages to open, comma-separated")
    ap.add_argument("--grep", default="", help="a regex: print where it appears in the extra pages")
    a = ap.parse_args()
    base = a.url if a.url.endswith("/") else a.url + "/"
    report = []

    st, hd, home = fetch(base)
    report.append(describe(base, st, hd, home))
    print(f"\n### Home {base}: {st}, {len(home)} bytes")
    if not home:
        print(json.dumps(report, indent=1))
        sys.exit(0)

    st, _, robots = fetch(urllib.parse.urljoin(base, "/robots.txt"))
    print(f"\n### robots.txt: {st}\n" + "\n".join(l for l in robots.splitlines() if l and not l.startswith("#"))[:3000])
    sitemaps = re.findall(r"(?im)^sitemap:\s*(\S+)", robots)
    for sm in sitemaps[:3]:
        s2, _, body = fetch(sm)
        locs = re.findall(r"<loc>(.*?)</loc>", body)
        print(f"\n### sitemap {sm}: {s2}, {len(locs)} entries; first: {locs[:8]}")

    all_links = links(base, home)
    match_links = [u for u in all_links if MATCH.search(urllib.parse.urlparse(u).path) and urllib.parse.urlparse(u).path.count("/") >= 2]
    print(f"\n### Links on the home page: {len(all_links)}, match-like: {len(match_links)}")
    for u in match_links[:40]:
        print("  ", u)
    others = [u for u in all_links if u not in match_links]
    print("\n### Other links (first 40):")
    for u in others[:40]:
        print("  ", u)

    scripts(base, home)
    extra = [x.strip() for x in a.extra.split(",") if x.strip()]
    for u in extra:
        time.sleep(1.5)
        st, hd, body = fetch(u)
        d = describe(u, st, hd, body)
        report.append(d)
        ls = links(u, body)
        print(f"\n### {u}: {st}, {len(body)} bytes, {len(ls)} links")
        for x in ls:
            if not re.search(r"wp-content|wp-includes|\.png|\.css|feed", x):
                print("  ", x)
        scripts(u, body)
        if a.grep:
            hits = list(re.finditer(a.grep, body, re.I))
            print(f"  grep {a.grep!r}: {len(hits)} hits")
            for m in hits[:25]:
                print("    ", re.sub(r"\s+", " ", body[max(0, m.start() - 150): m.end() + 150]))
        match_links += [x for x in ls if re.search(r"/(live-score|scorecard|match|cricket-score)[^/]*/", x) and x not in match_links]
    for u in match_links[: a.pages]:
        time.sleep(1.5)
        st, hd, body = fetch(u)
        d = describe(u, st, hd, body)
        report.append(d)
        # sub-pages a match page links to (scorecard, squads, commentary tabs)
        subs = [x for x in links(u, body) if any(w in x.lower() for w in ("scorecard", "squad", "playing", "commentary", "info", "lineup"))][:8]
        d["tab_links"] = subs
        m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', body, re.S)
        if m:
            try:
                nd = json.loads(m.group(1))
                pp = nd.get("props", {}).get("pageProps", {})
                d["next_pageProps_keys"] = list(pp)[:30]
                d["next_buildId"] = nd.get("buildId")
                d["next_sample"] = json.dumps(pp)[:1500]
            except Exception as e:  # noqa: BLE001
                d["next_error"] = str(e)
        for s in subs[:2]:
            time.sleep(1.5)
            s3, h3, b3 = fetch(s)
            report.append(describe(s, s3, h3, b3))

    print("\n### Pages\n" + json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
