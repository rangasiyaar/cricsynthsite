"""Each side's latest XI in our match records, for Auto when a new match has neither squads on its page nor a recent XI
(the first match of a league season: the side last played months ago).

Built by the publish, which has the match records (data/parquet), into data/publish/last-xis.json; Auto, which hasn't,
reads it from the site. One entry per side, gender and format family (T20: T20, T10 and the Hundred; OD):

    "<khelnow.team_key>|<T20|OD>": {"team", "date", "competition", "players": [11 names], "roles": [BAT/BOWL/WK]}

Roles come from the match itself: the keeper is whoever made a stumping (else none), bowlers are those who bowled an
over, the rest bat. Names are the records' own, so the fixture's players resolve exactly.

    python -m cricsim.last_xis --parquet data/parquet --out data/publish/last-xis.json
"""
from __future__ import annotations

import json
import time
from datetime import date, timedelta
from pathlib import Path

import click
import duckdb

from cricsim.khelnow import team_key

YEARS = 2                       # older XIs are no guide to today's side
FAMILY = {"T20": "T20", "T10": "T20", "HUNDRED": "T20", "OD": "OD"}
URL_PATH = "last-xis.json"      # on the site, under /data/
TTL = 6 * 3600                  # Auto reads it again after this long


def build(parquet: Path, today: date | None = None) -> dict[str, dict]:
    today = today or date.today()
    con = duckdb.connect()
    p = lambda t: f"read_parquet('{(parquet / t / '*.parquet').as_posix()}')"     # noqa: E731
    since = today - timedelta(days=round(365.25 * YEARS))
    rows = con.execute(f"""
        WITH m AS (SELECT match_id, match_date, gender, format, competition FROM {p('matches')}
                   WHERE format IN ('T20', 'T10', 'HUNDRED', 'OD') AND match_date >= ? AND match_date < ?),
             bowled AS (SELECT match_id, bowler_id AS player_id FROM {p('deliveries')} WHERE NOT is_super_over
                        GROUP BY 1, 2 HAVING sum(CASE WHEN is_legal THEN 1 ELSE 0 END) >= 6),
             kept AS (SELECT DISTINCT match_id, unnest(fielder_ids) AS player_id FROM {p('wickets')} WHERE kind = 'stumped')
        SELECT m.match_id, m.match_date, m.gender, m.format, m.competition, mp.team,
               list(mp.name ORDER BY mp.list_order),
               list(CASE WHEN k.player_id IS NOT NULL THEN 'WK' WHEN b.player_id IS NOT NULL THEN 'BOWL' ELSE 'BAT' END
                    ORDER BY mp.list_order)
        FROM m JOIN {p('match_players')} mp USING (match_id)
        LEFT JOIN bowled b ON b.match_id = m.match_id AND b.player_id = mp.player_id
        LEFT JOIN kept k ON k.match_id = m.match_id AND k.player_id = mp.player_id
        GROUP BY 1, 2, 3, 4, 5, 6""", [since, today]).fetchall()
    out: dict[str, dict] = {}
    for _, day, gender, fmt, comp, team, names, roles in sorted(rows, key=lambda r: (r[1], r[0])):
        if len(names) != 11:              # an impact substitute or a short record: not an XI to copy
            continue
        out[f"{team_key(team, gender)}|{FAMILY[fmt]}"] = {"team": team, "date": str(day), "competition": comp or "",
                                                          "players": names, "roles": roles}
    return out


_cache: dict = {"t": 0.0, "xis": None}


def lookup(name: str, gender: str, fmt: str, fetch=None) -> dict | None:
    """The side's latest XI from the published file (read at most every few hours), or None."""
    if _cache["xis"] is None or time.time() - _cache["t"] > TTL:
        if fetch is None:
            from cricsim.results import _fetch as fetch
        _cache["xis"], _cache["t"] = fetch(URL_PATH) or {}, time.time()
    return _cache["xis"].get(f"{team_key(name, gender)}|{FAMILY.get(fmt, 'T20')}")


@click.command()
@click.option("--parquet", type=click.Path(exists=True, path_type=Path), required=True)
@click.option("--out", type=click.Path(path_type=Path), required=True)
def main(parquet: Path, out: Path) -> None:
    xis = build(parquet)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(xis, separators=(",", ":")))
    click.echo(f"last XIs: {len(xis)} sides → {out}")


if __name__ == "__main__":
    main()
