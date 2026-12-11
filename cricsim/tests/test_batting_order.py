"""Batting order from recent innings: the weighted median and the reordering."""
from cricsim.batting_order import reorder, usual_position


def test_median_counts_the_last_five_twice():
    # newest first: opened in the last 5, batted 6 before that; the recent role wins
    assert usual_position([1, 1, 2, 1, 1, 6, 6, 6, 6, 6]) == 1
    # one odd innings (a nightwatchman at 3) doesn't move a no. 9
    assert usual_position([9, 3, 9, 9, 9, 9, 8, 9, 9, 9]) == 9
    assert usual_position([4, 5]) is None                 # too few innings


def test_reorder_sorts_known_players_and_keeps_unknown_in_place():
    page = ["capt", "a", "b", "new", "c"]
    usual = {"capt": 5.0, "a": 1.0, "b": 2.0, "new": None, "c": 3.0}
    assert reorder(page, usual) == ["a", "b", "c", "new", "capt"]
    assert reorder(["x", "y"], {"x": 2.0, "y": 2.0}) == ["x", "y"]          # a tie keeps page order


def test_estimate_on_synthetic_matches(tmp_path):
    """The query reads real positions: in the synthetic world each XI bats in team-sheet order, so the estimate puts a
    reversed page back in order."""
    import json

    import duckdb
    import pyarrow as pa
    import pyarrow.parquet as pq

    from cricdata.build import build
    from cricsim.batting_order import estimate

    from .synthetic_world import pick_xi, write_world
    w, zp, ap = write_world(tmp_path, years=range(2022, 2025))
    out = tmp_path / "parquet"
    build(zp, out)
    (out / "attributes").mkdir()
    pq.write_table(pa.Table.from_pylist(json.loads(ap.read_text())), out / "attributes" / "attributes.parquet")
    xi = [p.pid for p in pick_xi(w["teams"]["Premier 0"])]
    order, info = estimate(duckdb.connect(), out, list(reversed(xi)), "T20", "2025-06-01")
    known = [p for p in order if info[p]["usual"] is not None]
    assert len(known) >= 6
    assert [info[p]["usual"] for p in known] == sorted(info[p]["usual"] for p in known)
    assert order.index(known[0]) < order.index(known[-1])
