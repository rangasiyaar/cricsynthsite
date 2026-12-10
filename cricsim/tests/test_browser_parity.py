"""The browser Scenario Lab engine (app/lib/engine) must agree with the Python engine."""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest

from cricsim.engine import states as S
from cricsim.engine.pack import engine_pack
from cricsim.engine.simulate import simulate
from cricsim.engine.spec import Scenario
from cricsim.engine.summary import summarize

from .test_engine import _spec, world  # noqa: F401  (module fixture)

APP = Path(__file__).resolve().parents[2] / "app"


@pytest.mark.skipif(shutil.which("node") is None or not (APP / "lib" / "engine" / "sim.ts").exists(),
                    reason="node / app not available")
@pytest.mark.parametrize("scenario", [{}, {"boundaryMult": 1.25, "dew": 0.6, "battingFirst": 0}, {"oversPlan": True},
                                      {"phase": True}, {"context": True}])
def test_browser_engine_matches_python(world, tmp_path, scenario):  # noqa: F811
    m = world["model"]
    spec = _spec(world["world"])
    pack = tmp_path / "pack.json"
    m.meta["sim"] = {"overs_plan": bool(scenario.pop("oversPlan", False))}
    if scenario.pop("phase", False):        # player × stage factors: death hitters, powerplay bowlers
        g = np.random.default_rng(0)
        for name in ("bat_phase", "bowl_phase"):
            m.factors[name] = (g.normal(0, 0.25, (len(m.players) * 3, m.factors["bat"].shape[1]))).astype(np.float32)
    saved_ctx = {k: m.factors[k] for k in S.CONTEXT if k in m.factors}
    strong_ctx = scenario.pop("context", False)
    if strong_ctx:                          # ball context, strong enough that ignoring it would show
        g = np.random.default_rng(1)
        for name, nl in S.CONTEXT.items():
            m.factors[name] = g.normal(0, 0.4, (2 * nl, m.factors["bat"].shape[1])).astype(np.float32)
    try:
        pk = engine_pack(m, spec)
        assert ("context" in pk and "hands" in pk["batting"][0]) == bool(strong_ctx or saved_ctx)
        assert ("bowlOvers" in pk["batting"][0]) == m.meta["sim"]["overs_plan"]
        pack.write_text(json.dumps(pk))
        _check(m, spec, pack, scenario, tmp_path)
    finally:
        m.meta.pop("sim")
        m.factors.pop("bat_phase", None)
        m.factors.pop("bowl_phase", None)
        for k in S.CONTEXT:
            m.factors.pop(k, None)
        m.factors.update(saved_ctx)


def _check(m, spec, pack, scenario, tmp_path):
    sc_file = tmp_path / "sc.json"
    sc_file.write_text(json.dumps(scenario))
    out = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", str(APP / "tests" / "parity_cli.ts"),
                          str(pack), str(sc_file)], capture_output=True, text=True, check=True, cwd=APP)
    js = json.loads(out.stdout)
    if scenario.get("battingFirst") is not None:
        spec.batting_first = scenario["battingFirst"]
    py_sc = Scenario(boundary_mult=scenario.get("boundaryMult", 1.0), dew=scenario.get("dew", 0.0))
    sims = simulate(m, spec, n=20000, seed=3, scenario=py_sc)
    first = np.concatenate([p.innings[0].runs for p in sims.parts])
    wk = np.concatenate([p.innings[0].wkts for p in sims.parts])
    legal = np.concatenate([p.innings[0].legal for p in sims.parts])
    s = summarize(sims, m)
    assert abs(js["first_runs"] - first.mean()) < 2.0, (js, first.mean())
    assert abs(js["first_wkts"] - wk.mean()) < 0.15
    assert abs(js["first_legal"] - legal.mean()) < 1.5
    assert abs(js["win0"] - s["result"]["win"][spec.teams[0].name]) < 0.025
    assert abs(js["pp_runs0"] - s["teams"][0]["batting"]["phases"][0]["runs"]["mean"]) < 1.5
