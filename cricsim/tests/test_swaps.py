"""The Fantasy tab's "Best swap": alternatives for the top half of a category, upgrades for the bottom half."""
import numpy as np

from cricsim.fantasy import swaps


def _world():
    rng = np.random.default_rng(1)
    n = 4000
    base = {"b1": 50, "b2": 45, "b3": 30, "b4": 28, "b5": 20, "b6": 15}
    pts = np.column_stack([rng.normal(m, 10, n) for m in base.values()])
    return list(base), pts, {p: float(m) for p, m in base.items()}


def test_top_half_gets_an_alternative_from_below_and_bottom_half_an_upgrade():
    pids, pts, exp = _world()
    team = {p: 0 for p in pids}
    s = swaps(pids, pts, exp, team, {p: "BAT" for p in pids})
    assert s["b1"]["id"] == "b2" and s["b1"]["beats"] < 0.5 and s["b1"]["gain"] == -5.0
    assert s["b2"]["id"] == "b3"
    assert s["b6"]["id"] == "b3" and s["b6"]["beats"] > 0.5       # the top two are left out of upgrades
    assert s["b4"]["id"] == "b3" and s["b4"]["gain"] == 2.0
    assert set(s) == set(pids) and not any(v["hedge"] for v in s.values())


def test_categories_stay_apart_and_close_calls_go_to_the_other_side():
    pids, pts, exp = _world()
    roles = {"b1": "WK", "b2": "BAT", "b3": "BAT", "b4": "BAT", "b5": "BOWL", "b6": "BOWL"}
    s = swaps(pids, pts, exp, {p: 0 for p in pids}, roles)
    assert "b1" not in s                                           # a lone keeper has no swap
    assert s["b5"]["id"] == "b6" and s["b6"]["id"] == "b5"
    pts[:, 3] = pts[:, 2] + 0.001 * np.random.default_rng(2).normal(size=len(pts))  # b4 ≈ b3
    exp["b4"] = exp["b3"]
    team = {p: 0 for p in pids} | {"b4": 1}
    assert swaps(pids, pts, exp, team, roles)["b2"]["id"] == "b4"


def test_hedge_when_good_days_fall_in_different_matches():
    rng = np.random.default_rng(3)
    x = rng.normal(0, 10, 3000)
    pts = np.column_stack([40 + x, 35 - x])
    s = swaps(["a", "b"], pts, {"a": 40.0, "b": 35.0}, {"a": 0, "b": 1}, {"a": "AR", "b": "AR"})
    assert s["a"]["hedge"] and s["b"]["hedge"]
