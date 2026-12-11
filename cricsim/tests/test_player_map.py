from cricsim import player_map as pm


def test_keys_confidence_and_status():
    assert pm.key("kn", "Abu Dhabi Knight Riders", "Andre Fletcher") == "kn.abu-dhabi-knight-riders.andre-fletcher"
    assert pm.confidence("exact") == 1.0 and pm.confidence("exact as Kranti Goud") == 1.0
    assert pm.confidence("surname+initial") == 0.85 and pm.confidence("shorter name") == 0.7
    assert pm.confidence("exact, other teams") == 0.75 and pm.confidence("unresolved, other teams") == 0.0
    assert pm.status_for(0.85, True) == "auto" and pm.status_for(0.75, True) == "review" and pm.status_for(1, False) == "review"


def test_decided_entries_only():
    assert pm.decided({"status": "corrected", "cricsheet_id": "ab12cd34"}) == "ab12cd34"
    assert pm.decided({"status": "newcomer", "name": "New Girl"}) == "new:New Girl"
    assert pm.decided({"status": "auto", "cricsheet_id": "x"}) is None and pm.decided(None) is None


FX = {"id": "m1", "date": "2026-12-20", "start_time": "19:30", "gender": "male", "series_id": "cup-2026",
      "teams": [{"name": "A", "players": ["Ann", "Bo"]}], "live": {"xis": True}}


def test_suggestions_never_overwrite_an_admin_decision():
    res = [{"key": "kn.a.ann", "team": "A", "name": "Ann", "id": "zz", "how": "surname+initial", "confidence": 0.85},
           {"key": "kn.a.bo", "team": "A", "name": "Bo", "id": "new:Bo", "how": "unresolved, other teams", "confidence": 0.0}]
    w = {k: (d, a) for k, d, a in pm.updates(res, FX, {"kn.a.ann": {"status": "corrected"}})}
    assert "status" not in w["kn.a.ann"][0] and "cricsheet_id" not in w["kn.a.ann"][0] and w["kn.a.ann"][0]["in_xi"]
    assert w["kn.a.ann"][1] == {"matches": ["m1"], "series": ["cup-2026"]}
    assert w["kn.a.bo"][0]["status"] == "review" and w["kn.a.bo"][0]["cricsheet_id"] is None
    assert w["kn.a.bo"][0]["next_start"] == "2026-12-20T14:00+00:00" and w["kn.a.bo"][0]["next_match"] == "m1"


def test_soonest_match_is_next_and_unchanged_players_are_not_written_again(tmp_path):
    import json
    (tmp_path / "matches").mkdir()
    res = [{"key": "kn.a.ann", "team": "A", "name": "Ann", "id": "zz", "how": "exact", "confidence": 1.0}]
    for mid, day in (("m2", "2026-12-22"), ("m1", "2026-12-20")):
        (tmp_path / "matches" / f"{mid}.json").write_text(json.dumps({"id": mid, "date": day, "start_time": "19:30", "resolution": res}))
    fixtures = {m: {**FX, "id": m} for m in ("m1", "m2")}
    w = pm.batch(tmp_path, fixtures, {}, "2026-12-11T00:00+00:00")
    assert w["kn.a.ann"][0]["next_match"] == "m1" and w["kn.a.ann"][1]["matches"] == ["m1", "m2"]
    sent: dict = {}
    assert len(pm.changed(w, sent)) == 1 and pm.changed(w, sent) == {}


def test_firestore_round_trip_encoding():
    v = {"s": "x", "n": 3, "f": 0.5, "b": True, "z": None, "l": ["a", 1], "m": {"k": "v"}}
    assert {k: pm._val(pm._enc(x)) for k, x in v.items()} == v
