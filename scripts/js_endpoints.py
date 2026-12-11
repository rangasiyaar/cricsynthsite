"""Read-only: which data services a page's scripts call. Fetches the page and its own script files and lists every
http(s) address that looks like an API (api, json, graphql, score, cricket, feed ...), plus the page's embedded
state keys (Nuxt / Next payloads). A few polite requests.

    python3 scripts/js_endpoints.py <page url>
"""
import re
import sys
import time
import urllib.parse
import urllib.request

UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"
API = re.compile(r"https?://[A-Za-z0-9.-]+(?:/[A-Za-z0-9_./{}:-]*)?")
LOOKS = re.compile(r"api|json|graphql|score|cricket|feed|match|entity|sportmonks|roanuz|cricbuzz|socket|wss|firebase", re.I)


def get(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.read().decode("utf-8", "replace")
    except Exception as e:                                  # noqa: BLE001
        return f"<!-- {e} -->"
    finally:
        time.sleep(0.6)


def main(url: str) -> None:
    html = get(url)
    host = urllib.parse.urlparse(url).netloc
    print(f"## {url}: {len(html)} bytes")
    for tag in ("__NUXT_DATA__", "__NUXT__", "__NEXT_DATA__", "__INIT_STATE__", "__APOLLO_STATE__"):
        if tag in html:
            i = html.find(tag)
            print(f"embedded {tag}: {html[i:i + 400]!r}")
    srcs = []
    for s in re.findall(r'(?:src|href)="([^"]+\.js)"', html):
        u = urllib.parse.urljoin(url, s)
        if urllib.parse.urlparse(u).netloc == host and u not in srcs:
            srcs.append(u)
    print(f"own scripts: {len(srcs)}")
    found: dict[str, int] = {}
    ctx: dict[str, str] = {}
    for u in srcs[:45]:
        js = get(u)
        for m in API.finditer(js):
            a = m.group(0).rstrip("/.")
            if LOOKS.search(a) and "w3.org" not in a and "schema.org" not in a:
                found[a] = found.get(a, 0) + 1
                ctx.setdefault(a, js[max(0, m.start() - 100): m.end() + 100].replace("\n", " "))
        for m in re.finditer(r"""["'`](/(?:api|v\d|graphql|feed|match|score)[A-Za-z0-9_./{}:-]{2,80})["'`]""", js):
            found["(relative) " + m.group(1)] = found.get("(relative) " + m.group(1), 0) + 1
    for a, n in sorted(found.items(), key=lambda kv: -kv[1])[:60]:
        print(f"  {n:3}  {a[:140]}" + (f"\n         …{ctx[a][:220]}" if a in ctx else ""))


if __name__ == "__main__":
    main(sys.argv[1])
