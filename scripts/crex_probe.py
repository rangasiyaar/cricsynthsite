"""Read-only probe of crex.com (CREX) for the data-source question. A few polite requests per run.

    python3 scripts/crex_probe.py discover <match url>
        decodes the data the page embeds (Angular transfer state) and prints its shape: which feeds it holds
        (scorecard, squads, commentary), and samples of each
"""
import json
import re
import sys
import time
import urllib.request

UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"


def get(url: str) -> tuple[int, str]:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,*/*"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, (e.read() or b"").decode("utf-8", "replace")[:2000]
    finally:
        time.sleep(1.0)


def state(html: str) -> dict:
    m = re.search(r'<script id="[^"]*state"[^>]*type="application/json">(.*?)</script>', html, re.S)
    if not m:
        return {}
    s = m.group(1)
    for a, b in (("&q;", '"'), ("&s;", "'"), ("&l;", "<"), ("&g;", ">"), ("&a;", "&")):
        s = s.replace(a, b)
    return json.loads(s)


def shape(x, depth=0, key="$", maxd=3):
    pad = "  " * depth
    if isinstance(x, dict):
        print(f"{pad}{key}: {{{len(x)} keys}} {list(x)[:30]}")
        if depth < maxd:
            for k, v in list(x.items())[:20]:
                shape(v, depth + 1, k, maxd)
    elif isinstance(x, list):
        print(f"{pad}{key}: [{len(x)} items]")
        if x and depth < maxd:
            shape(x[0], depth + 1, "[0]", maxd)
    else:
        print(f"{pad}{key}: {str(x)[:120]!r}")


def discover(url: str) -> None:
    s, html = get(url)
    print(f"## {url}: {s}, {len(html)} bytes")
    st = state(html)
    print(f"transfer state: {len(st)} entries")
    for k, v in st.items():
        print(f"\n### entry: {k[:160]}")
        shape(v, maxd=3)
        txt = json.dumps(v)
        print("  sample:", txt[:700])


if __name__ == "__main__":
    {"discover": discover}[sys.argv[1]](*sys.argv[2:])
