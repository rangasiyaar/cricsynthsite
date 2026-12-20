"""The website's /docs page reads app/data-static/api-reference.json; keep it in step with the API."""
import json
from pathlib import Path

from cricapi.reference import build

REF = Path(__file__).resolve().parents[2] / "app" / "data-static" / "api-reference.json"


def test_reference_is_current():
    assert json.loads(REF.read_text()) == json.loads(json.dumps(build())), \
        "regenerate: uv run python -m cricapi.reference > app/data-static/api-reference.json"


def test_reference_hides_admin():
    assert not any(e["path"].startswith("/admin") for e in build()["endpoints"])


def test_examples_use_a_match_whose_inputs_are_kept(env, tmp_path):
    """A started match (listed first, its forecast inputs no longer kept) must not be the examples' match: the match
    endpoints that re-simulate (win probability, fantasy) need the inputs, and answered 404."""
    import json
    import shutil

    from click.testing import CliRunner

    from cricapi import examples
    pub = tmp_path / "publish"
    shutil.copytree(env["tmp"] / "publish", pub)
    idx = json.loads((pub / "index.json").read_text())
    m1 = json.loads((pub / "matches" / "m1.json").read_text())
    old = {**m1, "match": {**m1["match"], "id": "old", "date": "2026-10-01"}}
    (pub / "matches" / "old.json").write_text(json.dumps(old))
    idx["matches"] = [{**idx["matches"][0], "id": "old", "date": "2026-10-01"}] + idx["matches"]
    (pub / "index.json").write_text(json.dumps(idx))
    out = tmp_path / "examples.json"
    res = CliRunner().invoke(examples.main, ["--model", str(env["tmp"] / "model"), "--publish", str(pub),
                                             "--coverage", str(env["tmp"] / "coverage"),
                                             "--patterns", str(env["tmp"] / "patterns" / "report.json"), "--out", str(out)])
    assert res.exit_code == 0, res.output
    d = json.loads(out.read_text())
    assert not d["failed"], d["failed"]
    ex = d["examples"]
    assert any(v.get("status") == 200 and "/fantasy" in v["path"] and "/matches/" in v["path"] for v in ex.values())
    assert any(v.get("status") == 200 and "/win-probability" in v["path"] and "/matches/" in v["path"] for v in ex.values())
