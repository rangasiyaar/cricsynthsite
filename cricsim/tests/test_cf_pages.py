"""The site's deployment stays within its file cap: prefetch files go, then the oldest matches' pages (infra/cf_pages.py)."""
import importlib.util
from datetime import date
from pathlib import Path

spec = importlib.util.spec_from_file_location("cf_pages", Path(__file__).resolve().parents[2] / "infra" / "cf_pages.py")
cf = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cf)

TODAY = date(2026, 12, 29)
OLD = [f"z{9 - k}-v-b-t20-x-2026-10-{k + 1:02d}" for k in range(4)]      # names sort against their dates
NEW = ["a-v-b-t20-x-2026-12-20", "a-v-b-t20-x-2027-01-02"]
PAGES = ["match/{}", "match/{}/playing-xi", "match/{}/fantasy", "previews/{}", "fantasy/{}", "results/{}"]


def site(tmp_path):
    for mid in [*OLD, *NEW]:
        for p in PAGES:
            d = tmp_path / p.format(mid)
            d.mkdir(parents=True, exist_ok=True)
            for f in ("index.html", "index.txt"):
                (d / f).write_text("x")
        (tmp_path / "data" / "matches").mkdir(parents=True, exist_ok=True)
        (tmp_path / "data" / "matches" / f"{mid}.json").write_text("{}")
    return tmp_path


def has(out, page, mid):
    return (out / page.format(mid) / "index.html").exists()


def test_nothing_goes_within_the_cap(tmp_path):
    out = site(tmp_path)
    n = cf.count(out)
    assert cf.retire(out, TODAY, n + cf.OWN_FILES) == {"extras": [], "whole": []} and cf.count(out) == n


def test_oldest_extra_pages_go_first(tmp_path):
    out = site(tmp_path)
    r = cf.retire(out, TODAY, cf.count(out) + cf.OWN_FILES - 9)            # one match's extras are 8 files: two must go
    assert r == {"extras": OLD[:2], "whole": []}
    assert has(out, "match/{}", OLD[0]) and has(out, "results/{}", OLD[0]) and not has(out, "previews/{}", OLD[0])
    assert all(has(out, p, OLD[2]) for p in PAGES)


def test_then_whole_matches_but_never_recent_ones_or_data(tmp_path):
    out = site(tmp_path)
    r = cf.retire(out, TODAY, 1)
    assert r == {"extras": OLD, "whole": OLD}
    assert all(has(out, p, m) for p in PAGES for m in NEW)
    assert len(list((out / "data" / "matches").iterdir())) == 6


def test_redirects_sitemap_and_404(tmp_path):
    out = site(tmp_path)
    (out / "sitemap.xml").write_text("<urlset>" + "".join(
        f"<url>\n<loc>https://cricsynthesis.in/{p}/</loc>\n</url>\n" for p in ("matches", f"match/{OLD[0]}", f"match/{NEW[0]}")) + "</urlset>")
    (out / "404.html").write_text("<html><head></head></html>")
    for p in ("match/{}", "results/{}"):
        cf.shutil.rmtree(out / p.format(OLD[0]))
    cf.shutil.rmtree(out / "previews" / OLD[1])
    lines = cf.gone(out, cf.match_ids([out / "data" / "matches"]), 100)
    assert f"/match/{OLD[0]}/ /matches/ 301" in lines and f"/previews/{OLD[1]}/ /match/{OLD[1]}/ 301" in lines
    assert not [x for x in lines if NEW[0] in x]
    assert cf.unlist(out) == 1 and OLD[0] not in (s := (out / "sitemap.xml").read_text()) and NEW[0] in s and "/matches/" in s
    cf.send_on(out)
    cf.send_on(out)
    assert (out / "404.html").read_text().count("<script>") == 1


def test_prefetch_files_are_dropped(tmp_path):
    out = site(tmp_path)
    n = cf.count(out)
    (out / "match" / NEW[0] / "__next.match.$d$id.__PAGE__.txt").write_text("x")
    (out / "__next._tree.txt").write_text("x")
    assert cf.drop_segments(out) == 2 and cf.count(out) == n
