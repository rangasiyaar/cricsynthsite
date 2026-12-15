"""Read-only probe of livescore.sportzwiki.com for the source switch (Phase 0). A handful of polite requests.

    python3 scripts/sportzwiki_probe.py discover <match url>
        the page's scripts, the EntitySport plugin's settings and the admin-ajax actions its scripts use, and what the
        squads / scorecard / commentary tabs hold
    python3 scripts/sportzwiki_probe.py capture [YYYY-MM-DD]
        saves pages for the adapter's offline tests into the job log (gzip + base64 between markers): the fixtures
        page for the day and the day after, and for up to 2 upcoming, 2 live and 3 finished matches their main,
        squads and scorecard pages (rebuild them with scripts/sportzwiki_unpack.py)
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


def day_matches(day: str) -> list[str]:
    s, h = get(f"{BASE}/fixtures/{day}/")
    out = []
    for m in re.findall(r'(?:https://livescore\.sportzwiki\.com)?(/matches/[a-z0-9-]+-\d+)/?["\'#?]', h):
        if BASE + m not in out:
            out.append(BASE + m)
    hints = sorted(set(re.findall(r"action[=:]\s*[\"']?([a-z_]{4,40})", h)))[:10]
    print(f"  fixtures {day}: {s}, {len(h)} bytes, '/matches/' appears {h.count('/matches/')}x, {len(out)} matches"
          + ("" if out else f"; ajax hints {hints}"))
    return out


def teams_of(slug: str) -> tuple[set, set]:
    a, _, b = re.sub(r"-\d+$", "", slug.rsplit("/", 1)[-1]).partition("-vs-")
    noise = {"women", "men", "the", "cricket", "club", "team", "cc", "u19", "under", "19s"}
    return set(a.split("-")) - noise, set(b.split("-")) - noise


def analyse(_arg: str = "") -> None:
    """Coverage against our own fixtures (today and the next 2 days), and for finished matches of the last 3 days:
    squads with player ids, scorecard totals, and whether the commentary covers every over up to the final score."""
    import glob
    from datetime import date, timedelta
    today = date.today()
    days = [today + timedelta(d) for d in range(-3, 3)]
    print("## Fixtures by day")
    by_day = {d.isoformat(): day_matches(d.isoformat()) for d in days}

    print("\n## Coverage v our fixtures (today, next 2 days)")
    ours = {}
    for p in glob.glob("cricsim/fixtures/*.json"):
        f = json.load(open(p))
        if f.get("date") in {d.isoformat() for d in days[3:]}:
            ours.setdefault(f["date"], []).append(f)
    tok = lambda n: set(re.sub(r"[^a-z0-9 ]", " ", n.lower()).split()) - {"women", "men", "the", "cricket", "club", "team", "cc"}  # noqa: E731
    for d in [x.isoformat() for x in days[3:]]:
        sw = [teams_of(u) for u in by_day[d]]
        mine = ours.get(d, [])
        found = sum(1 for f in mine if any((tok(f["teams"][0]["name"]) & (a | b)) and (tok(f["teams"][1]["name"]) & (a | b)) for a, b in sw))
        print(f"  {d}: ours {len(mine)}, Sportzwiki {len(sw)}, ours also on Sportzwiki {found}")
        for f in mine:
            if not any((tok(f["teams"][0]["name"]) & (a | b)) and (tok(f["teams"][1]["name"]) & (a | b)) for a, b in sw):
                print(f"     not on Sportzwiki: {f['title']} ({f.get('competition')})")

    print("\n## Finished matches: squads, scorecard, commentary")
    ids: dict[str, set] = {}
    checked = 0
    for d in [x.isoformat() for x in days[:3]][::-1]:
        for url in by_day[d]:
            if checked >= 12:
                break
            s, h = get(url + "/")
            t = text(h)
            if not re.search(r"won by|Finished|tied|No result", t):
                continue
            checked += 1
            _, sq = get(url + "/squads/")
            for slug, pid in re.findall(r'/players/([a-z0-9-]+)-(\d+)/', sq):
                ids.setdefault(slug, set()).add(pid)
            sqt = text(sq)
            xi = re.findall(r"\(C\)|\(WK\)", sqt)
            _, sc = get(url + "/scorecard/")
            totals = re.findall(r"Total (\d+)/(\d+) \(([\d.]+)\)", text(sc))
            _, cm = get(url + "/commentary/")
            ct = text(cm)
            balls = re.findall(r"(\d+)\.(\d+) ([A-Z][^,]{1,40}?) to ([A-Z][^,]{1,40}?), ", ct)
            ends = re.findall(r"End of over (\d+) \((\d+) runs?\)", ct)
            scores = re.findall(r"End of over \d+ \(\d+ runs?\) .{0,160}? (\d+)/(\d+) ", ct)
            print(f"\n- {url.rsplit('/', 1)[-1]}")
            nplayers = len(set(re.findall(r"/players/([a-z0-9-]+-\d+)/", sq)))
            print(f"    squads: {nplayers} player links, captain/keeper marks {len(xi)}")
            print(f"    scorecard totals: {totals}")
            print(f"    commentary: {len(balls)} ball lines, {len(ends)} end-of-over summaries, over numbers seen "
                  f"{sorted({int(o) for o, _ in ends})[:3]}..{sorted({int(o) for o, _ in ends})[-3:] if ends else ''}, "
                  f"highest score in summaries {max((int(r) for r, _ in scores), default=None)}")
            more = re.findall(r"(?i)load more|show more|view more|older", ct)
            print(f"    'load more' style links: {len(more)}")
        if checked >= 12:
            break
    clash = {k: v for k, v in ids.items() if len(v) > 1}
    print(f"\n## Player ids: {len(ids)} players seen, {len(clash)} with more than one id {list(clash.items())[:5]}")


def dump(path: str, html: str) -> None:
    import base64
    import gzip
    blob = base64.b64encode(gzip.compress(html.encode())).decode()
    print(f"=== CAPTURE {path} {len(html)}")
    for i in range(0, len(blob), 4000):
        print(blob[i:i + 4000])
    print(f"=== END {path}")


def capture(day: str = "") -> None:
    """Pages for the adapter's tests. A match's state comes from its fixture row (match-status-1 upcoming, 2 finished,
    3 live); live and the soonest upcoming first, as they show the XI and toss as they're announced."""
    from datetime import date, timedelta
    d = date.fromisoformat(day) if day else date.today()
    rows = []
    for x in (d - timedelta(1), d, d + timedelta(1)):
        s, h = get(f"{BASE}/fixtures/{x.isoformat()}/")
        dump(f"fixtures/{x.isoformat()}.html", h)
        rows += re.findall(r'class="match-row match-status-(\d)[^"]*" href= ?"(https://livescore\.sportzwiki\.com/matches/[a-z0-9-]+-\d+)', h)
    kinds = {"1": "upcoming", "2": "finished", "3": "live"}
    want = {"live": 3, "upcoming": 3, "finished": 1}
    seen = set()
    for status in ("3", "1", "2"):
        for st, url in rows:
            if st != status or url in seen or not want[kinds[st]]:
                continue
            seen.add(url)
            want[kinds[st]] -= 1
            slug = url.rstrip("/").rsplit("/", 1)[-1]
            s, h = get(url + "/")
            dump(f"matches/{kinds[st]}/{slug}/index.html", h)
            s2, h2 = get(f"{url}/squads/")
            dump(f"matches/{kinds[st]}/{slug}/squads.html", h2)
    print(f"capture done; still wanted: {want}")


if __name__ == "__main__":
    {"discover": discover, "analyse": analyse, "capture": capture}[sys.argv[1]](*sys.argv[2:])
