"""Read-only: decode a Next.js page's embedded data (__NEXT_DATA__), including pageProps fields that are
base64 + zlib compressed, and print its shape with samples. One request.

    python3 scripts/nextdata_probe.py <page url>
"""
import base64
import json
import re
import sys
import urllib.request
import zlib

UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"


def shape(x, depth=0, key="$", maxd=4, out=None):
    pad = "  " * depth
    if isinstance(x, dict):
        print(f"{pad}{key}: {{{len(x)} keys}} {list(x)[:40]}")
        if depth < maxd:
            for k, v in list(x.items())[:30]:
                shape(v, depth + 1, k, maxd)
    elif isinstance(x, list):
        print(f"{pad}{key}: [{len(x)} items]")
        if x and depth < maxd:
            shape(x[0], depth + 1, "[0]", maxd)
    else:
        print(f"{pad}{key}: {str(x)[:140]!r}")


def unpack(v):
    if isinstance(v, str) and len(v) > 40 and re.fullmatch(r"[A-Za-z0-9+/=_-]+", v[:200]):
        for dec in (base64.b64decode, base64.urlsafe_b64decode):
            try:
                raw = zlib.decompress(dec(v + "=" * (-len(v) % 4)))
                return json.loads(raw)
            except Exception:                    # noqa: BLE001
                continue
    return v


def main(url: str) -> None:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    html = urllib.request.urlopen(req, timeout=30).read().decode("utf-8", "replace")
    m = re.search(r'<script id="__NEXT_DATA__" type="application/json">(.*?)</script>', html, re.S)
    print(f"## {url}: {len(html)} bytes, __NEXT_DATA__ {'found' if m else 'none'}")
    if not m:
        return
    d = json.loads(m.group(1))
    pp = d.get("props", {}).get("pageProps", {})
    for k, v in pp.items():
        u = unpack(v)
        print(f"\n### pageProps.{k}{' (decoded)' if u is not v else ''}")
        shape(u)
        print("  sample:", json.dumps(u)[:1500])


if __name__ == "__main__":
    main(sys.argv[1])
