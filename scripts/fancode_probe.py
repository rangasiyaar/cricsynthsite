"""Read-only probe of www.fancode.com for the data-source question: decodes the state a page embeds
(window.__INIT_STATE__) and prints where the cricket data sits (scorecard, commentary, squads, toss, players).

    python3 scripts/fancode_probe.py discover <match url without the tab> [tab ...]
"""
import json
import re
import sys
import time
import urllib.request

UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"
WORDS = re.compile(r"score|inning|commentar|ball|squad|player|toss|batt|bowl|playing|xi|wicket|over|lineup", re.I)


def get(url: str) -> tuple[int, str]:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,*/*"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, (e.read() or b"").decode("utf-8", "replace")[:2000]
    finally:
        time.sleep(1.5)


def init_state(html: str):
    i = html.find("window.__INIT_STATE__")
    if i < 0:
        return None
    j = html.find("{", i)
    depth, k, inq, esc = 0, j, False, False
    while k < len(html):                      # the object's end: balanced braces outside strings
        ch = html[k]
        if inq:
            esc = (ch == "\\") and not esc
            if ch == '"' and not esc:
                inq = False
        elif ch == '"':
            inq = True
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                break
        if ch != "\\":
            esc = esc and inq and False
        k += 1
    try:
        return json.loads(html[j:k + 1])
    except json.JSONDecodeError as e:
        print("  state not JSON:", e, html[j:j + 200])
        return None


def walk(x, path="$", out=None, depth=0):
    out = out if out is not None else []
    if depth > 8:
        return out
    if isinstance(x, dict):
        for k, v in x.items():
            p = f"{path}.{k}"
            if WORDS.search(k):
                size = len(v) if isinstance(v, (list, dict, str)) else ""
                out.append((p, type(v).__name__, size, json.dumps(v)[:300]))
            walk(v, p, out, depth + 1)
    elif isinstance(x, list) and x:
        walk(x[0], path + "[0]", out, depth + 1)
    return out


def discover(base: str, *tabs: str) -> None:
    for tab in tabs or ("live-match-info", "scorecard", "commentary", "squad"):
        url = base.rstrip("/") + "/" + tab
        s, html = get(url)
        st = init_state(html)
        print(f"\n## {tab}: {s}, {len(html)} bytes, state {'found' if st is not None else 'none'}"
              + (f", top keys {list(st)[:25]}" if isinstance(st, dict) else ""))
        if st is None:
            continue
        seen = set()
        for p, t, n, sample in walk(st):
            key = re.sub(r"\[0\]", "", p)
            if key in seen:
                continue
            seen.add(key)
            print(f"  {p[:110]:110} {t:5} {n!s:>6}  {sample[:200]}")
            if len(seen) > 60:
                break


if __name__ == "__main__":
    {"discover": discover}[sys.argv[1]](*sys.argv[2:])
