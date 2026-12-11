"""Read-only probe of livescore.sportzwiki.com for the source switch (Phase 0). A handful of polite requests.

    python3 scripts/sportzwiki_probe.py discover <match url>
        the page's scripts, the EntitySport plugin's settings and the admin-ajax actions its scripts use, and what the
        squads / scorecard / commentary tabs hold
"""
import json
import re
import sys
import time
import urllib.parse
import urllib.request

UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"
BASE = "https://livescore.sportzwiki.com"


def get(url: str, data: dict | None = None) -> tuple[int, str]:
    body = urllib.parse.urlencode(data).encode() if data is not None else None
    req = urllib.request.Request(url, data=body, headers={"User-Agent": UA, "Accept": "*/*", "Referer": BASE + "/",
                                                           "X-Requested-With": "XMLHttpRequest"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, (e.read() or b"").decode("utf-8", "replace")[:2000]
    finally:
        time.sleep(1.0)


def text(html: str) -> str:
    html = re.sub(r"(?s)<script.*?</script>|<style.*?</style>", " ", html)
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html)).strip()


def discover(url: str) -> None:
    url = url.rstrip("/") + "/"
    s, html = get(url)
    print(f"## {url}: {s}, {len(html)} bytes")
    scripts = re.findall(r'<script[^>]+(?:data-rocket-)?src=[\'"]([^\'"]+)[\'"]', html)
    print("all script srcs:", len(scripts), *[x for x in scripts if "wp-content" in x or "entity" in x.lower()][:20], sep="\n  ")
    print("scripts:", *[x for x in scripts if "entitysport" in x or "plugins" in x], sep="\n  ")
    for name in ("wpec", "wplb", "mpnL10n"):
        m = re.search(r"var %s = (\{.*?\});" % name, html)
        if m:
            print(f"var {name} =", m.group(1)[:800])
    inline = " ".join(re.findall(r"(?s)<script(?![^>]*src)[^>]*>(.*?)</script>", html))
    print("inline mentions:", sorted(set(re.findall(r"(?:action|match_id|matchid|mid|cid)['\"]?\s*[:=]\s*['\"]?([\w-]+)", inline)))[:40])
    print("data- attributes:", sorted(set(re.findall(r'data-(match[\w-]*|mid|cid|id|tab|type)="([^"]{1,40})"', html)))[:40])
    for src in [x for x in scripts if "entitysport" in x][:6]:
        js_url = src if src.startswith("http") else urllib.parse.urljoin(BASE, src)
        s2, js = get(js_url)
        acts = sorted(set(re.findall(r"action['\"]?\s*:\s*['\"]([\w-]+)['\"]", js)))
        keys = sorted(set(re.findall(r"\b(match_id|matchid|mid|cid|inning|innings|last_id|page|type|tab|nonce)\b\s*:", js)))
        print(f"\n### {js_url.split('?')[0]}: {s2}, {len(js)} bytes\n  actions: {acts}\n  request keys: {keys}")
        for a in acts[:12]:                                                     # how each action is called
            for m in re.finditer(re.escape(a), js):
                print("   ", a, "→", js[max(0, m.start() - 220): m.start() + 220].replace("\n", " ")[:440])
                break
    for tab in ("squads", "scorecard", "commentary"):
        s3, h = get(url + tab + "/")
        t = text(h)
        marks = {"squads": ["Playing"], "scorecard": ["Batsman", "Batter", "BATTING", "Batting", " R B "],
                 "commentary": ["Over ", "over ", "FOUR", "SIX", "OUT"]}[tab]
        i = next((t.find(m) for m in marks if t.find(m) > 0), 0)
        players = re.findall(r'/players/([a-z0-9-]+)-(\d+)/', h)
        print(f"\n### {tab}: {s3}, {len(h)} bytes, {len(set(players))} player links")
        print("  text:", t[i:i + 1400])
        if tab != "squads":
            print("  ajax/data hints:", sorted(set(re.findall(r"(?:action|data-[a-z-]+)=[\"']?([\w-]{3,40})", h)))[:40])


if __name__ == "__main__":
    {"discover": discover}[sys.argv[1]](*sys.argv[2:])
