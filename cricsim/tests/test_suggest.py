"""MatchSynth Lab suggestions: each rule compares recent real matches with their own usual level, and stays silent on
thin or unremarkable evidence."""
from __future__ import annotations

import json
from datetime import date

import duckdb
import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from cricdata.build import build
from cricsim import suggest as S

from .synthetic_world import pick_xi, write_world

def match(rng, b=0.15, w=0.05, spin=0.4, balls=230):
    """One match at the ground: per-ball boundary and wicket chances, the spin share of bowler wickets."""
    bd = int(rng.binomial(balls, b)); wk = int(rng.binomial(balls, w)); sp = int(rng.binomial(wk, spin))
    return {"balls": balls, "boundaries": bd, "wickets": wk, "spin_wk": sp, "pace_wk": wk - sp}


def test_pitch_needs_a_real_departure_and_enough_matches():
    rng = np.random.default_rng(1)
    usual = [match(rng) for _ in range(30)]
    assert S.pitch_pick([match(rng) for _ in range(8)], usual) is None                      # plays as usual
    flat = S.pitch_pick([match(rng, b=0.2, w=0.04) for _ in range(8)], usual)
    assert flat["id"] == "flat" and flat["why"].startswith("Last 8 matches here: boundaries +")
    assert S.pitch_pick([match(rng, b=0.2) for _ in range(2)], usual) is None               # too few recent matches
    assert S.pitch_pick([match(rng, b=0.2) for _ in range(8)], usual[:4]) is None           # too little usual history
    turn = S.pitch_pick([match(rng, spin=0.8, w=0.065) for _ in range(8)], usual)
    assert turn["id"] == "turner" and "spin took" in turn["why"]
    assert S.pitch_pick([match(rng, b=0.11, w=0.065) for _ in range(8)], usual)["id"] == "twopaced"
    assert S.pitch_pick([match(rng, b=0.11) for _ in range(8)], usual)["id"] == "slow"


def test_pitch_rarely_fires_on_noise():
    rng = np.random.default_rng(2)
    fired = sum(S.pitch_pick([match(rng) for _ in range(8)], [match(rng) for _ in range(30)]) is not None for _ in range(400))
    assert fired / 400 < 0.06


def test_dew_needs_easier_batting_second_beyond_the_grounds_usual():
    rng = np.random.default_rng(3)
    usual = [(bool(rng.random() < 0.5), float(rng.normal(0, 1.2))) for _ in range(30)]
    heavy = S.dew_pick([(True, 1.6)] * 7 + [(False, 1.2)], usual)
    assert heavy["id"] == "dew" and "chasing sides won 7 of 8" in heavy["why"]
    assert S.dew_pick([(True, 1.4)] * 4 + [(False, 1.4)] * 4, usual)["id"] == "dewlight"   # faster, but chases split
    assert S.dew_pick([(True, 0.0)] * 8, usual) is None                                  # chasers won, no easier batting
    assert S.dew_pick([(True, 1.6)] * 4, usual) is None                                  # too few
    assert S.dew_pick([(True, 1.6)] * 8, usual[:4]) is None                              # too little usual history


def test_toss_marks_both_sides_and_never_picks_a_winner():
    t = S.toss_pick(["field"] * 8 + ["bat"] * 2, "dew", None)
    assert [x["id"] for x in t] == ["chasedew0", "chasedew1"] and all(x["toss"] for x in t)
    assert [x["id"] for x in S.toss_pick(["bat"] * 7 + ["field"], None, "turner")] == ["defturn0", "defturn1"]
    assert S.toss_pick(["field"] * 8, None, None) == []                                  # bowl first, nothing says why
    assert S.toss_pick(["bat", "field"] * 4, None, None) == []
    assert S.toss_pick(["bat"] * 4, None, None) == []


def test_batting_picks_the_strongest_part_of_the_order():
    order = [f"p{i}" for i in range(11)]
    names = {p: p.upper() for p in order}
    usual = {p: (5 * 25.0, 5, 25.0, 20.0) for p in order}
    assert S.batting_pick(0, "A", order, usual, names) is None
    hot = {**usual, "p0": (5 * 55.0, 5, 25.0, 20.0), "p1": (5 * 50.0, 5, 25.0, 20.0)}
    b = S.batting_pick(0, "A", order, hot, names)
    assert b["id"] == "open0" and "P0 and P1" in b["why"] and "52 runs an innings" in b["why"]
    mild = {**usual, "p0": (5 * 33.0, 5, 25.0, 20.0), "p1": (5 * 33.0, 5, 25.0, 20.0)}   # +32%, but within noise
    assert S.batting_pick(0, "A", order, mild, names) is None
    cold = {**usual, **{f"p{i}": (5 * 6.0, 5, 30.0, 20.0) for i in (3, 4, 5)}}
    assert S.batting_pick(1, "B", order, cold, names)["id"] == "middle1"
    assert S.batting_pick(0, "A", order, {"p0": (500.0, 5, 10.0, 8.0)}, names) is None   # one opener isn't enough


def test_bowling_seam_spin_and_the_missing_lead():
    attack = [("s1", "pace_right"), ("s2", "pace_left"), ("sp", "off_spin")]
    f = lambda w, r: {"n": 5, "balls": 120, "runs": r, "wkts": w, "u_rpb": 1.35, "u_wpb": 1 / 20, "sd_r": 8.0, "sd_w": 1.0}
    usual = {"s1": f(6, 162), "s2": f(6, 162), "sp": f(6, 162)}
    assert S.bowling_pick(0, "A", attack, usual, None, 0) is None
    seam = {**usual, "s1": f(13, 140), "s2": f(12, 150)}
    assert S.bowling_pick(0, "A", attack, seam, None, 0)["id"] == "pacefire0"
    hit = {k: f(3, 215) for k in usual}
    assert S.bowling_pick(1, "B", attack, hit, None, 0)["id"] == "hit1"
    out = S.bowling_pick(0, "A", attack, usual, "s1", 2)
    assert out["id"] == "injured0" and out["player"] == "s1"
    assert S.bowling_pick(0, "A", attack, usual, "s1", 1) is None


def test_scripts_against_the_sides_own_usual_rate():
    base = {"ppcollapse": 0.15, "flyer": 0.2, "fivedown": 0.08}
    calm = [False] * 20
    s = S.script_pick([("A", {"fivedown": ([True, True, True, False, False], calm)})], base)
    assert s["id"] == "fivedown" and "3 of their last 5" in s["why"]
    usual = [True, False, False, False] * 5                                               # their own rate: 1 in 4
    assert S.script_pick([("A", {"ppcollapse": ([True] * 3 + [False] * 2, usual)})], base) is None  # 3 of 5: chance
    assert S.script_pick([("A", {"fivedown": ([True] * 3 + [False] * 2, [True, False] * 10)})], base) is None  # their usual
    assert S.script_pick([("A", {"flyer": ([True] * 4, [])})], {}) is None
    g = S.script_pick([("", {"lastover": ([True] * 4 + [False] * 4, [False] * 20)})], {"lastover": 0.1})
    assert g["id"] == "lastover" and g["why"].startswith("In 4 of the last 8 matches at this ground, chasing sides took the chase into the final over")


@pytest.fixture(scope="module")
def world(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("suggest")
    w, zp, ap = write_world(tmp, years=range(2021, 2025))
    out = tmp / "parquet"
    build(zp, out)
    (out / "attributes").mkdir()
    pq.write_table(pa.Table.from_pylist(json.loads(ap.read_text())), out / "attributes" / "attributes.parquet")
    return w, out


def test_suggest_end_to_end_on_the_synthetic_world(world):
    from cricsim.venue_intel import Ground
    w, parquet = world
    vid = duckdb.connect().execute(f"SELECT venue_id FROM read_parquet('{parquet.as_posix()}/matches/*.parquet') "
                                   "WHERE team1 LIKE 'Premier%' GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 1").fetchone()[0]
    xis = [pick_xi(w["teams"][n]) for n in ("Premier 0", "Premier 1")]
    doc = {"match": {"id": "x", "venue_id": vid, "format": "T20", "gender": "male", "date": "2025-01-10"},
           "summary": {"teams": [{"name": f"Premier {k}", "players": [{"id": p.pid, "bowling": {"p_bowls": 0.9 if p.role == "bowl" else 0,
                                  "wickets": {"mean": 1 + j / 10}}} for j, p in enumerate(xi)]} for k, xi in enumerate(xis)]}}
    kinds = {"pace": "pace_right", "off_spin": "off_spin", "leg_spin": "leg_spin", "left_arm_orthodox": "left_arm_orthodox"}
    pack = {"teams": [{"name": f"Premier {k}", "players": [p.pid for p in xi]} for k, xi in enumerate(xis)],
            "players": {p.pid: {"name": p.name} for xi in xis for p in xi},
            "batting": [{"team": k, "order": [p.pid for p in xis[k]], "bowlers": [p.pid for p in xis[1 - k] if p.role == "bowl"],
                         "bowlerKinds": [kinds[p.kind] for p in xis[1 - k] if p.role == "bowl"],
                         "bowlWeights": [[1.0, 1.0] for p in xis[1 - k] if p.role == "bowl"]} for k in (0, 1)]}
    g = Ground(parquet)
    sd = S.SuggestData(g, {p.pid for xi in xis for p in xi})
    assert sd.side_matches([p.pid for p in xis[0]], ("T20",), date(2025, 1, 10), 5)
    assert sd.batter(xis[0][0].pid, "T20", date(2025, 1, 10))[1] == 5
    base = sd.base_rates("T20", "male", date(2025, 1, 10))
    assert set(base) == set(S.SCRIPTS) and 0 < base["ppcollapse"] < 0.6 and 0.1 < base["bigtarget"] < 0.3
    out = S.suggest(sd, doc, pack, today=date(2025, 1, 10))
    assert out["basis"]["ground_matches"] > 5 and out["as_of"] == "2025-01-10"
    groups = {"Pitch", "Weather", "Toss", "Batting", "Bowling", "Match scripts"}
    for it in out["items"]:                       # whatever the synthetic world suggests, it is well formed
        assert it["group"] in groups and it["id"] and it["why"]
    assert len([i for i in out["items"] if i["group"] == "Batting"]) <= 2
    assert S.suggest(sd, doc, None) is None


def test_teaser_venue_drops_the_suggestions():
    from cricsim.lock import teaser_venue
    assert "suggest" not in teaser_venue({"venue": {"id": "v"}, "suggest": {"items": [{"id": "flat"}]}}, "m")
