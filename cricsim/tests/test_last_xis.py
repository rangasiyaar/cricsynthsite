"""Each side's latest XI in the records, for Auto's first match of a season."""
from __future__ import annotations

import json
from datetime import date

import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from cricdata.build import build
from cricsim import khelnow as kn
from cricsim import last_xis

from .synthetic_world import write_world


@pytest.fixture(scope="module")
def parquet(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("lastxi")
    w, zp, ap = write_world(tmp, years=range(2023, 2025))
    out = tmp / "parquet"
    build(zp, out)
    (out / "attributes").mkdir()
    pq.write_table(pa.Table.from_pylist(json.loads(ap.read_text())), out / "attributes" / "attributes.parquet")
    return w, out


def test_latest_xi_per_side_with_roles(parquet):
    import duckdb
    w, out = parquet
    xis = last_xis.build(out, today=date(2025, 6, 1))
    assert xis
    one = next(iter(xis.values()))
    assert len(one["players"]) == 11 and len(one["roles"]) == 11 and set(one["roles"]) <= {"BAT", "BOWL", "WK"}
    assert one["roles"].count("BOWL") >= 4                                 # the side's bowlers bowled
    # it is that side's latest match in the family
    con = duckdb.connect()
    team = one["team"]
    last = con.execute(f"""SELECT max(match_date) FROM read_parquet('{out.as_posix()}/matches/*.parquet')
                           WHERE (team1 = ? OR team2 = ?) AND format IN ('T20','T10','HUNDRED')""", [team, team]).fetchone()[0]
    assert one["date"] == str(last)
    key = next(k for k, v in xis.items() if v is one)
    assert key == f"{kn.team_key(team, 'male')}|T20"
    assert last_xis.build(out, today=date(2030, 1, 1)) == {}              # older than two years: no guide


def test_lookup_reads_the_published_file_once(monkeypatch):
    calls = []
    last_xis._cache.update(t=0.0, xis=None)
    data = {f"{kn.team_key('Melbourne Stars', 'male')}|T20": {"players": ["a"] * 11}}
    fetch = lambda path: calls.append(path) or data                       # noqa: E731
    assert last_xis.lookup("Melbourne Stars", "male", "T20", fetch=fetch)["players"] == ["a"] * 11
    assert last_xis.lookup("Melbourne Stars Women", "female", "T20", fetch=fetch) is None
    assert last_xis.lookup("Melbourne Stars", "male", "OD", fetch=fetch) is None
    assert calls == ["last-xis.json"]
