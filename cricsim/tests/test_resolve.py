from cricsim.resolve import match_name

POOL = [{"id": "np", "name": "N Pooran", "last": "2026-09-01", "n": 120, "names": {"N Pooran", "Nicholas Pooran"}},
        {"id": "sh", "name": "SD Hope", "last": "2026-09-01", "n": 90, "names": {"SD Hope"}},
        {"id": "jn", "name": "J Nkomo", "last": "2026-09-01", "n": 99, "names": {"J Nkomo"}},
        {"id": "kusal", "name": "BKG Mendis", "last": "2026-09-27", "n": 320, "names": {"BKG Mendis", "Kusal Mendis"}},
        {"id": "kamindu", "name": "PHKD Mendis", "last": "2026-09-20", "n": 90, "names": {"PHKD Mendis"}},
        {"id": "vu", "name": "Vathila Udara", "last": "2026-09-05", "n": 19, "names": {"Vathila Udara"}},
        {"id": "hn", "name": "Hassan Nawaz", "last": "2026-10-03", "n": 28, "names": {"Hassan Nawaz"}},
        {"id": "sm", "name": "Salman Mirza", "last": "2026-02-24", "n": 16, "names": {"Salman Mirza"}},
        {"id": "aw", "name": "Abdul Wahid", "last": "2025-07-22", "n": 12, "names": {"Abdul Wahid"}},
        {"id": "sa", "name": "Syed Aziz", "last": "2026-09-24", "n": 150, "names": {"Syed Aziz"}}]


def test_full_name_and_initials():
    assert match_name("Nicholas Pooran", POOL)[0]["id"] == "np"
    assert match_name("Shai Hope", POOL)[0]["id"] == "sh"
    assert match_name("Josephine Nkomo", POOL)[0]["id"] == "jn"


def test_surname_alone_is_not_enough():
    assert match_name("Kamil Pooran", POOL)[0] is None


def test_first_name_must_agree():
    assert match_name("Lahiru Udara", POOL)[0] is None            # "l" is in "Vathila", but that's another player
    assert match_name("Hasan Nawaz", POOL)[0]["id"] == "hn"         # spelling variant, same initial
    assert match_name("Mohammad Salman Mirza", POOL)[0]["id"] == "sm"   # extra given name
    assert match_name("Aqeel Wahid", POOL)[0] is None               # same initial, different first name


def test_shorter_record_name_within_the_team():
    assert match_name("Syed Aziz Mubarak", POOL)[0] is None
    assert match_name("Syed Aziz Mubarak", POOL, shorter=True)[0]["id"] == "sa"
    assert match_name("Syed Mubarak", POOL, shorter=True)[0] is None


def test_player_taken_in_the_xi_is_skipped():
    assert match_name("Kusal Mendis", POOL)[0]["id"] == "kusal"
    assert match_name("Kamindu Mendis", POOL, {"kusal"})[0]["id"] == "kamindu"


def test_fixture_alternate_spellings_are_tried(tmp_path, monkeypatch):
    import json

    from cricsim import resolve
    cands = {"India": [{"id": "kg", "name": "K Goud", "last": "2026-09-01", "n": 20, "names": {"K Goud"}},
                       {"id": "sm", "name": "S Mandhana", "last": "2026-09-01", "n": 400, "names": {"S Mandhana"}}]}
    seen = []

    def fake(con, parquet, team, gender):
        seen.append(team)
        return cands.get(team, []) if team else [c for v in cands.values() for c in v]
    monkeypatch.setattr(resolve, "candidates", fake)
    fx = {"id": "x", "gender": "female", "teams": [
        {"name": "India Women", "players": ["Smriti Mandhana", "Kranti Gaud"], "aka": {"Kranti Gaud": ["Kranti Goud"]}},
        {"name": "Zimbabwe Women", "players": []}]}
    (tmp_path / "fx.json").write_text(json.dumps(fx))
    resolve.main.callback(tmp_path, tmp_path / "fx.json", tmp_path / "out.json")
    out = json.loads((tmp_path / "out.json").read_text())
    assert out["teams"][0]["players"] == ["sm", "kg"] and "India" in seen


def test_find_venue_prefers_the_fixture_city_even_for_a_common_word(tmp_path):
    """"stadium" matches dozens of grounds; Wellington's must still win for a Wellington fixture."""
    import duckdb
    import pyarrow as pa
    import pyarrow.parquet as pq

    from cricsim.resolve import find_venue
    rows = [(f"v{i}", f"Ground {i} Stadium", f"City{i}") for i in range(25) for _ in range(10)]
    rows += [("sky", "Sky Stadium", "Wellington")] * 2 + [("basin", "Basin Reserve", "Wellington")] * 5
    (tmp_path / "matches").mkdir()
    pq.write_table(pa.table({"venue_id": [r[0] for r in rows], "venue": [r[1] for r in rows],
                             "venue_raw": [r[1] for r in rows], "city": [r[2] for r in rows]}),
                   tmp_path / "matches" / "m.parquet")
    con = duckdb.connect()
    assert find_venue(con, tmp_path, "stadium", "Wellington") == ("sky", "Sky Stadium")
    assert find_venue(con, tmp_path, "stadium", None)[0].startswith("v")


def _venues(tmp_path, rows):
    import pyarrow as pa
    import pyarrow.parquet as pq
    (tmp_path / "matches").mkdir()
    pq.write_table(pa.table({"venue_id": [r[0] for r in rows], "venue": [r[1] for r in rows],
                             "venue_raw": [r[2] for r in rows], "city": [r[3] for r in rows]}),
                   tmp_path / "matches" / "m.parquet")


MELBOURNE = ([("melbourne-cricket-ground", "Melbourne Cricket Ground", "Melbourne Cricket Ground", "Melbourne")] * 153
             + [("junction-oval", "Junction Oval", "Junction Oval, Melbourne", "Melbourne")] * 91
             + [("marvel-stadium", "Marvel Stadium", "Marvel Stadium, Melbourne", "Melbourne")] * 45
             + [("bellerive-oval", "Bellerive Oval", "Bellerive Oval, Hobart", "Hobart")] * 60)


def test_a_city_search_does_not_pick_the_busiest_ground(tmp_path):
    """"melbourne" is in "Melbourne Cricket Ground", but a WBBL match at the Junction Oval is not at the MCG."""
    import duckdb

    from cricsim.resolve import find_ground, find_venue
    _venues(tmp_path, MELBOURNE)
    con = duckdb.connect()
    assert find_venue(con, tmp_path, "melbourne", "Melbourne") == (None, None)
    assert find_venue(con, tmp_path, "hobart", "Hobart") == ("bellerive-oval", "Bellerive Oval")   # one ground
    assert find_ground(con, tmp_path, "Junction Oval", "Melbourne") == ("junction-oval", "Junction Oval")
    assert find_ground(con, tmp_path, "Junction Oval", "Hobart") == (None, None)
    assert find_ground(con, tmp_path, "CitiPower Centre", "Melbourne") == (None, None)


def test_junction_oval_fixture_resolves_to_its_own_ground(tmp_path, monkeypatch):
    import json

    from cricsim import resolve
    _venues(tmp_path, MELBOURNE)
    monkeypatch.setattr(resolve, "candidates", lambda *a: [])
    fx = {"id": "mlrw-v-adsw", "gender": "female", "venue": "Junction Oval, Melbourne", "venue_search": "melbourne",
          "city": "Melbourne", "teams": [{"name": "Melbourne Renegades", "players": []},
                                         {"name": "Adelaide Strikers", "players": []}]}
    (tmp_path / "fx.json").write_text(json.dumps(fx))
    resolve.main.callback(tmp_path, tmp_path / "fx.json", tmp_path / "out.json")
    out = json.loads((tmp_path / "out.json").read_text())
    assert out["venue_id"] == "junction-oval" and out["venue"] == "Junction Oval, Melbourne"

    fx["venue"] = "CitiPower Centre, Melbourne"      # a ground the records don't know: unknown, never the MCG
    (tmp_path / "fx.json").write_text(json.dumps(fx))
    resolve.main.callback(tmp_path, tmp_path / "fx.json", tmp_path / "out.json")
    assert "venue_id" not in json.loads((tmp_path / "out.json").read_text())


def test_admin_decisions_win_over_name_matching_and_every_name_is_reported(tmp_path, monkeypatch):
    import json

    from cricsim import player_map as pm
    from cricsim import resolve
    cands = [{"id": "sm", "name": "S Mandhana", "last": "2026-09-01", "n": 400, "names": {"S Mandhana", "Smriti Mandhana"}},
             {"id": "kg", "name": "K Goud", "last": "2026-09-01", "n": 20, "names": {"K Goud"}},
             {"id": "kg2", "name": "K Gaud", "last": "2025-01-01", "n": 2, "names": {"K Gaud"}}]
    monkeypatch.setattr(resolve, "candidates", lambda con, parquet, team, gender: cands)
    pmap = {pm.key("kn", "India Women", "Kranti Gaud"): {"status": "corrected", "cricsheet_id": "kg"},
            pm.key("kn", "India Women", "New Girl"): {"status": "newcomer", "name": "New Girl"},
            pm.key("kn", "India Women", "Smriti Mandhana"): {"status": "auto", "cricsheet_id": "zz"}}   # a suggestion only
    (tmp_path / "map.json").write_text(json.dumps(pmap))
    monkeypatch.setenv("CRICSIM_PLAYER_MAP", str(tmp_path / "map.json"))
    fx = {"id": "x", "gender": "female", "teams": [
        {"name": "India Women", "players": ["Smriti Mandhana", "Kranti Gaud", "New Girl"]}, {"name": "Zimbabwe Women", "players": []}]}
    (tmp_path / "fx.json").write_text(json.dumps(fx))
    resolve.main.callback(tmp_path, tmp_path / "fx.json", tmp_path / "out.json")
    out = json.loads((tmp_path / "out.json").read_text())
    assert out["teams"][0]["players"] == ["sm", "kg", "new:New Girl"]
    res = {r["name"]: r for r in out["resolution"]}
    assert res["Smriti Mandhana"]["how"] == "exact" and res["Smriti Mandhana"]["confidence"] == 1.0
    assert res["Kranti Gaud"]["how"] == "admin" and res["New Girl"]["how"] == "admin"


def test_squad_players_are_mapped_without_touching_the_xi_and_decisions_carry_over_teams(tmp_path, monkeypatch):
    import json

    from cricsim import player_map as pm
    from cricsim import resolve
    team = [{"id": "sm", "name": "S Mandhana", "last": "2026-09-01", "n": 400, "names": {"S Mandhana", "Smriti Mandhana"}},
            {"id": "rg", "name": "R Ghosh", "last": "2026-09-01", "n": 50, "names": {"R Ghosh", "Richa Ghosh"}},
            {"id": "rg2", "name": "R Ghosh", "last": "2026-01-01", "n": 3, "names": {"R Ghosh"}}]
    monkeypatch.setattr(resolve, "candidates", lambda con, parquet, t, gender: team)
    # Richa Ghosh decided for India; she has played for this team too (rg2 is another R Ghosh), so it carries over
    pmap = {pm.key("kn", "India Women", "Richa Ghosh"): {"status": "corrected", "cricsheet_id": "rg2"},
            pm.key("kn", "India Women", "Nobody"): {"status": "corrected", "cricsheet_id": "zzzz9999"}}
    (tmp_path / "map.json").write_text(json.dumps(pmap))
    monkeypatch.setenv("CRICSIM_PLAYER_MAP", str(tmp_path / "map.json"))
    fx = {"id": "x", "gender": "female", "teams": [
        {"name": "Royal Challengers Women", "players": ["Smriti Mandhana", "Richa Ghosh"], "squad": ["Smriti Mandhana", "Richa Ghosh", "Nobody"]},
        {"name": "Zimbabwe Women", "players": []}]}
    (tmp_path / "fx.json").write_text(json.dumps(fx))
    resolve.main.callback(tmp_path, tmp_path / "fx.json", tmp_path / "out.json")
    out = json.loads((tmp_path / "out.json").read_text())
    assert out["teams"][0]["players"] == ["sm", "rg2"]                     # the XI: the bench player changed nothing
    res = {r["name"]: r for r in out["resolution"]}
    assert res["Richa Ghosh"]["how"] == "admin, other team"
    assert res["Nobody"]["squad"] is True and res["Nobody"]["id"] == "new:Nobody"   # zzzz9999 never played here


BRISBANE = ([("brisbane-cricket-ground", "Brisbane Cricket Ground", "Brisbane Cricket Ground, Woolloongabba", "Brisbane")] * 80
            + [("allan-border-field", "Allan Border Field", "Allan Border Field, Brisbane", "Brisbane")] * 60
            + [("basin-reserve", "Basin Reserve", "Basin Reserve", "Wellington")] * 40
            + [("westpac-stadium", "Sky Stadium", "Westpac Stadium", "Wellington")] * 30
            + [("carrara-oval", "Carrara Oval", "Carrara Oval", "Gold Coast")] * 10)


def test_feed_names_for_known_grounds(tmp_path):
    """The Gabba, a sponsor's name in front, a renamed stadium, and a state given as the city all find their ground;
    a ground in the wrong city and a name nothing fits still find none."""
    import duckdb

    from cricsim.resolve import find_ground
    _venues(tmp_path, BRISBANE + MELBOURNE)
    con = duckdb.connect()
    assert find_ground(con, tmp_path, "The Gabba", "Brisbane") == ("brisbane-cricket-ground", "Brisbane Cricket Ground")
    assert find_ground(con, tmp_path, "Gabba", "Brisbane")[0] == "brisbane-cricket-ground"
    assert find_ground(con, tmp_path, "Woolloongabba", "Brisbane")[0] == "brisbane-cricket-ground"
    assert find_ground(con, tmp_path, "Allan Border Field", "Brisbane")[0] == "allan-border-field"
    assert find_ground(con, tmp_path, "Cello Basin Reserve", "Wellington")[0] == "basin-reserve"
    assert find_ground(con, tmp_path, "Hnry Stadium", "Wellington")[0] == "westpac-stadium"
    assert find_ground(con, tmp_path, "Carrara Oval", "Queensland")[0] == "carrara-oval"
    assert find_ground(con, tmp_path, "The Gabba", "Melbourne") == (None, None)            # wrong city
    assert find_ground(con, tmp_path, "Junction Oval", "Hobart") == (None, None)
    assert find_ground(con, tmp_path, "Phillip Oval", "Canberra") == (None, None)          # not in the records
    assert find_ground(con, tmp_path, "Some New Stadium", "Brisbane") == (None, None)


def test_an_attack_from_listed_roles_is_marked_a_hint_and_a_bowling_plan_is_not(tmp_path, monkeypatch):
    import json

    from cricsim import resolve
    surnames = ["Adams", "Brown", "Clarke", "Dutta", "Evans", "Fraser", "Gupta", "Hughes", "Iqbal", "Jones", "Khan"]
    names = [f"{s[0]}{s[1]} {s}" for s in surnames]
    cands = [{"id": f"p{i}", "name": nm, "last": "2026-09-01", "n": 50, "names": {nm}} for i, nm in enumerate(names)]
    monkeypatch.setattr(resolve, "candidates", lambda con, parquet, team, gender: cands)
    monkeypatch.setenv("CRICSIM_PLAYER_MAP", str(tmp_path / "none.json"))
    roles = ["WK"] + ["BAT"] * 4 + ["AR"] * 2 + ["BOWL"] * 4
    for team, hint, first in (({"name": "A", "players": names, "roles": roles}, True, 5),
                              ({"name": "A", "players": names, "bowlers": names[6:]}, None, 6)):
        fx = {"id": "x", "gender": "male", "teams": [team, {"name": "B", "players": []}]}
        (tmp_path / "fx.json").write_text(json.dumps(fx))
        resolve.main.callback(tmp_path, tmp_path / "fx.json", tmp_path / "out.json")
        out = json.loads((tmp_path / "out.json").read_text())["teams"][0]
        assert out["bowlers"] == [f"p{i}" for i in range(first, 11)]
        assert out.get("bowlers_hint") is hint
        assert out.get("keepers") == (["p0"] if hint else None)


def test_a_name_listed_under_two_players_goes_to_the_one_whose_initials_agree():
    jamie = {"id": "jo", "name": "J Overton", "last": "2026-12-26", "n": 9, "names": {"J Overton", "Craig Overton"}}
    craig = {"id": "co", "name": "C Overton", "last": "2026-12-26", "n": 3, "names": {"C Overton", "Craig Overton"}}
    assert match_name("Craig Overton", [jamie, craig])[0]["id"] == "co"
    assert match_name("Jamie Overton", [jamie, craig], {"co"})[0]["id"] == "jo"


def test_the_registers_wrong_overton_name_is_ignored(tmp_path):
    from datetime import date

    import duckdb

    from cricsim.resolve import candidates
    con = duckdb.connect()
    for d in ("match_players", "matches", "players"):
        (tmp_path / d).mkdir()
    con.execute(f"""COPY (SELECT * FROM (VALUES (1, '59559bc2', 'J Overton', 'Melbourne Stars'), (1, 'e9987a94', 'C Overton', 'Melbourne Stars'))
        t(match_id, player_id, name, team)) TO '{tmp_path}/match_players/a.parquet'""")
    con.execute(f"COPY (SELECT 1 AS match_id, DATE '{date(2026, 12, 26)}' AS match_date, 'male' AS gender) TO '{tmp_path}/matches/a.parquet'")
    con.execute(f"""COPY (SELECT * FROM (VALUES ('59559bc2', 'J Overton', 'J Overton', ['Craig Overton', 'Jamie Overton']),
        ('e9987a94', 'C Overton', 'C Overton', ['C Overton'])) t(player_id, name, unique_name, aliases)) TO '{tmp_path}/players/a.parquet'""")
    cands = candidates(con, tmp_path, "Melbourne Stars", "male")
    assert match_name("Craig Overton", cands)[0]["id"] == "e9987a94"
    assert match_name("Jamie Overton", cands)[0]["id"] == "59559bc2"


def test_team_sheet_names_the_register_does_not_have(tmp_path):
    """Once linked to their real record, these players must also be found by the name on the team sheet."""
    import duckdb

    from cricsim.resolve import candidates
    con = duckdb.connect()
    for d in ("match_players", "matches", "players"):
        (tmp_path / d).mkdir()
    con.execute(f"""COPY (SELECT * FROM (VALUES (1, '583ce32c', 'N Shree Charani', 'India'), (1, '7298db76', 'Renuka Singh', 'India'),
        (1, 'zz', 'SN Thakur', 'India')) t(match_id, player_id, name, team)) TO '{tmp_path}/match_players/a.parquet'""")
    con.execute(f"COPY (SELECT 1 AS match_id, DATE '2026-12-29' AS match_date, 'female' AS gender) TO '{tmp_path}/matches/a.parquet'")
    con.execute(f"""COPY (SELECT * FROM (VALUES ('583ce32c', 'N Shree Charani', 'N Shree Charani', ['x'])) t(player_id, name, unique_name, aliases))
        TO '{tmp_path}/players/a.parquet'""")
    cands = candidates(con, tmp_path, "India", "female")
    assert match_name("Shree Charani", cands)[0]["id"] == "583ce32c" and match_name("Renuka Thakur", cands)[0]["id"] == "7298db76"


def test_every_hand_link_has_a_team_sheet_name():
    import json
    from pathlib import Path

    import cricsim
    d = json.loads((Path(cricsim.__file__).parent / "player_links.json").read_text())
    assert {v for k, v in d.items() if not k.startswith("_")} <= {k for k in d["_names"] if not k.startswith("_")}
