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


NORM = {"b": 0.15, "w": 0.05, "s": 0.4}


def test_pitch_suggests_the_closest_preset_from_the_last_5():
    rng = np.random.default_rng(1)
    flat = S.pitch_pick([match(rng, b=0.2, w=0.04) for _ in range(5)], NORM)
    assert flat["id"] == "flat" and flat["why"].startswith("Recent matches here: boundaries +")
    assert S.pitch_pick([match(rng, spin=0.75, w=0.06, b=0.13) for _ in range(5)], NORM)["id"] == "turner"
    assert S.pitch_pick([match(rng, spin=0.15, w=0.06, b=0.14) for _ in range(5)], NORM)["id"] == "green"
    assert S.pitch_pick([match(rng, b=0.12, w=0.05) for _ in range(5)], NORM)["id"] == "slow"
    assert S.pitch_pick([match(rng) for _ in range(5)], NORM) is not None                   # always a suggestion
    assert S.pitch_pick([match(rng) for _ in range(2)], NORM) is None                       # unless too few matches


def test_dew_from_the_last_5_chases():
    assert S.dew_pick([(True, 1.0)] * 4 + [(False, 0.6)])["id"] == "dew"
    light = S.dew_pick([(True, 0.3), (False, 0.2), (True, 0.4), (False, 0.1), (False, 0.2)])
    assert light["id"] == "dewlight" and "chasing sides have mostly lost" in light["why"]
    assert S.dew_pick([(False, -0.5)] * 5) is None                                         # batting first was easier
    assert S.dew_pick([(True, 1.0)] * 2) is None


def test_toss_marks_both_sides_and_never_picks_a_winner():
    t = S.toss_pick(["field"] * 4 + ["bat"], "dew", None)
    assert [x["id"] for x in t] == ["chasedew0", "chasedew1"] and all(x["toss"] for x in t)
    assert [x["id"] for x in S.toss_pick(["bat"] * 4 + ["field"], None, "turner")] == ["defturn0", "defturn1"]
    assert [x["id"] for x in S.toss_pick(["bat"] * 3 + ["field"] * 2, None, None)] == ["bat0", "bat1"]
    assert S.toss_pick(["bat"] * 2, None, None) == []


def test_batting_picks_the_part_of_the_order_that_moved_most():
    order = [f"p{i}" for i in range(11)]
    names = {p: p.upper() for p in order}
    usual = {p: (5 * 25.0, 5, 25.0) for p in order}
    hot = {**usual, "p0": (5 * 33.0, 5, 25.0), "p1": (5 * 31.0, 5, 25.0)}                 # a small rise still counts
    b = S.batting_pick(0, "A", order, hot, names)
    assert b["id"] == "open0" and "P0 and P1" in b["why"] and "32 runs an innings" in b["why"]
    cold = {**usual, **{f"p{i}": (5 * 12.0, 5, 30.0) for i in (3, 4, 5)}}
    assert S.batting_pick(1, "B", order, cold, names)["id"] == "middle1"
    assert S.batting_pick(0, "A", order, {"p0": (500.0, 5, 10.0)}, names) is None         # one opener isn't enough


def test_bowling_seam_spin_or_off_lengths_and_the_missing_lead():
    attack = [("s1", "pace_right"), ("s2", "pace_left"), ("sp", "off_spin")]
    f = lambda w, r: {"n": 5, "balls": 120, "runs": r, "wkts": w, "u_rpb": 1.35, "u_wpb": 1 / 20}
    seam = {"s1": f(8, 150), "s2": f(7, 155), "sp": f(5, 165)}
    assert S.bowling_pick(0, "A", attack, seam, None, 0)["id"] == "pacefire0"
    spin = {"s1": f(5, 170), "s2": f(6, 165), "sp": f(9, 140)}
    assert S.bowling_pick(0, "A", attack, spin, None, 0)["id"] == "spinfire0"
    hit = {k: f(3, 215) for k in seam}
    assert S.bowling_pick(1, "B", attack, hit, None, 0)["id"] == "hit1"
    out = S.bowling_pick(0, "A", attack, seam, "s1", 2)
    assert out["id"] == "injured0" and out["player"] == "s1"


def test_scripts_pick_what_happened_most_often_against_the_format():
    base = {"ppcollapse": 0.15, "flyer": 0.2, "fivedown": 0.08, "lastover": 0.1}
    s = S.script_pick([("A", {"ppcollapse": [True, True, False, False, False], "flyer": [True, True, False, False, False]})], base)
    assert s["id"] == "ppcollapse" and "often in their recent" in s["why"]
    g = S.script_pick([("", {"lastover": [True, True, False, False, False]})], base)
    assert g["why"].startswith("In recent matches at this ground, chasing sides took the chase into the final over")
    assert S.script_pick([("A", {"flyer": [True, False, False, False, False]})], base) is None   # once isn't a pattern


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
    got = {i["group"] for i in out["items"]}
    assert {"Pitch", "Batting", "Bowling"} <= got        # enough data: these always suggest (the synthetic world has no toss)
    groups = {"Pitch", "Weather", "Toss", "Batting", "Bowling", "Match scripts"}
    for it in out["items"]:                       # whatever the synthetic world suggests, it is well formed
        assert it["group"] in groups and it["id"] and it["why"]
    assert len([i for i in out["items"] if i["group"] == "Batting"]) <= 2
    assert S.suggest(sd, doc, None) is None


def test_teaser_venue_drops_the_suggestions():
    from cricsim.lock import teaser_venue
    assert "suggest" not in teaser_venue({"venue": {"id": "v"}, "suggest": {"items": [{"id": "flat"}]}}, "m")
