import json

from cricsim import series as S

CFG = {"aliases": {"wbbl": "women-s-big-bash-league"}, "names": {}, "merged": {}}


def fx(i, comp, d, **kw):
    return {"id": i, "competition": comp, "date": d, "format": "T20", "gender": "male",
            "teams": [{"name": "A"}, {"name": "B"}], **kw}


def test_names_without_years_and_match_numbers():
    assert S.base_name("Ireland tour of Namibia, 2026 · 2nd ODI") == "Ireland tour of Namibia"
    assert S.base_name("The Ford Trophy 2026-27 · 3rd Match") == "The Ford Trophy"
    assert S.base_name("West Indies tour of India 2026/27 · 3rd T20I") == "West Indies tour of India"
    assert S.year_label("The Ford Trophy 2026-27 · 3rd Match") == "2026-27"


def test_one_edition_whatever_the_spelling_and_a_new_one_after_a_gap():
    rows = [fx("a", "Nepal Premier League · 1st Match", "2026-10-28"),
            fx("b", "Nepal Premier League 2026 · Final", "2026-11-21"),
            fx("c", "WBBL 2026 · 3rd Match", "2026-10-30", gender="female"),
            fx("d", "Women's Big Bash League · Final", "2026-12-05", gender="female"),
            fx("e", "Nepal Premier League · 1st Match", "2027-10-28")]
    S.backfill(rows, CFG)
    ids = {r["id"]: r["series_id"] for r in rows}
    assert ids["a"] == ids["b"] == "nepal-premier-league-2026"
    assert ids["c"] == ids["d"] == "women-s-big-bash-league-2026"
    assert ids["e"] == "nepal-premier-league-2027"


def test_a_series_id_once_set_is_kept():
    rows = [fx("a", "Some Cup · 1st Match", "2026-10-01", series_id="kept-id")]
    assert S.assign(fx("b", "Renamed Cup · 2nd", "2026-10-02", series_id="kept-id"), rows, CFG) == "kept-id"
    assert S.backfill(rows, CFG) == []


def test_index_status_by_date_and_names():
    rows = [fx("a", "WBBL 2026 · 3rd Match", "2026-10-30"), fx("b", "Women's Big Bash League · Final", "2026-12-05"),
            fx("c", "Some Cup · 1st", "2026-12-10"), fx("d", "Some Cup · 2nd", "2026-12-12"),
            fx("e", "Next Cup · 1st", "2026-12-20")]
    S.backfill(rows, CFG)
    idx = S.build_index(rows, {"a", "b", "c", "d", "e"}, {"a": {}}, CFG, today="2026-12-11")
    by = {s["id"]: s for s in idx["series"]}
    # a final never scored doesn't keep the series live
    assert by["women-s-big-bash-league-2026"]["status"] == "completed"
    assert by["women-s-big-bash-league-2026"]["name"] == "Women's Big Bash League 2026"
    assert by["some-cup-2026"]["status"] == "live" and by["next-cup-2026"]["status"] == "upcoming"
    assert [s["status"] for s in idx["series"]] == ["live", "upcoming", "completed"]


def test_merged_series_shown_as_one_with_a_redirect():
    cfg = {**CFG, "merged": {"old-cup-2026": "new-cup-2026"}}
    rows = [fx("a", "Old Cup · 1st", "2026-12-01", series_id="old-cup-2026"),
            fx("b", "New Cup · 2nd", "2026-12-02", series_id="new-cup-2026")]
    idx = S.build_index(rows, {"a", "b"}, {}, cfg, today="2026-12-01")
    assert [s["id"] for s in idx["series"]] == ["new-cup-2026"] and idx["series"][0]["matches"] == ["a", "b"]
    assert idx["redirects"] == {"old-cup-2026": "new-cup-2026"}


def test_stamp_adds_only_the_series_id(tmp_path):
    (tmp_path / "matches").mkdir()
    doc = {"match": {"id": "a", "xis": True}, "summary": {"x": 1}, "sim_key": "k"}
    (tmp_path / "matches" / "a.json").write_text(json.dumps(doc))
    (tmp_path / "index.json").write_text(json.dumps({"matches": [{"id": "a"}]}))
    S.stamp(tmp_path, [fx("a", "Cup · 1st", "2026-12-01", series_id="cup-2026")], CFG)
    out = json.loads((tmp_path / "matches" / "a.json").read_text())
    assert out == {**doc, "match": {**doc["match"], "series_id": "cup-2026"}}
    assert json.loads((tmp_path / "index.json").read_text())["matches"][0]["series_id"] == "cup-2026"


def test_console_corrections_read_from_firestore():
    class R:
        def __init__(self, body): self.body = body
        def raise_for_status(self): pass
        def json(self): return self.body
    pages = [{"documents": [{"name": "p/seriesFix/cup-2026", "fields": {"name": {"stringValue": "The Cup 2026"}}}], "nextPageToken": "t"},
             {"documents": [{"name": "p/seriesFix/wbbl-2026", "fields": {"mergedInto": {"stringValue": "cup-2026"}}}]}]
    class Sess:
        def get(self, url, params=None, timeout=None): return R(pages.pop(0))
    assert S.firestore_fixes("proj", Sess()) == {"names": {"cup-2026": "The Cup 2026"}, "merged": {"wbbl-2026": "cup-2026"}}


def test_a_match_with_no_series_name_joins_the_series_its_teams_are_playing():
    rows = [fx("a", "West Indies tour of India 2026/27 · 3rd T20I", "2026-10-11",
               teams=[{"name": "India"}, {"name": "West Indies"}])]
    S.backfill(rows, CFG)
    junk = fx("b", "T20I, Ekana Stadium, Lucknow", "2026-10-07", teams=[{"name": "West Indies"}, {"name": "India"}])
    assert S.junk_name(junk["competition"]) and not S.junk_name(rows[0]["competition"])
    assert S.assign(junk, rows, CFG) == "west-indies-tour-of-india-2026"


def test_womens_series_by_name_team_or_any_fixture():
    rows = [fx("a", "Hallyburton Johnstone Shield · 13th", "2026-12-12", gender="female"),
            fx("b", "Hallyburton Johnstone Shield · 14th", "2026-12-12")]
    S.backfill(rows, CFG)
    idx = S.build_index(rows, {"a", "b"}, {}, CFG, today="2026-12-11")
    assert idx["series"][0]["gender"] == "female"


def test_every_fixture_is_listed_and_matches_without_a_forecast_carry_their_scores():
    rows = [fx("a", "Cup · 1st", "2026-11-01"), fx("b", "Cup · 2nd", "2026-11-03")]
    S.backfill(rows, CFG)
    idx = S.build_index(rows, {"b"}, {}, CFG, today="2026-12-11")      # only b has a published forecast
    row = idx["series"][0]
    assert row["fixtures"] == ["a", "b"] and row["matches"] == ["b"]
    cards = {"a": {"innings": [{"team": "A", "runs": 150, "wickets": 6, "overs": "20"}]}}
    pg = S.page(row, {r["id"]: r for r in rows}, cards)
    assert [o["id"] for o in pg["others"]] == ["a"]
    assert pg["others"][0]["scores"] == [{"team": "A", "runs": 150, "wickets": 6, "overs": "20"}]
    # a series with no published forecast at all still gets a page
    assert S.build_index(rows, set(), {}, CFG, today="2026-12-11")["series"][0]["matches"] == []
