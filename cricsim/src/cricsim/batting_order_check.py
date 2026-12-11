"""How close each batting order is to the real one, on finished matches: the order the match page listed (what the
forecasts use today) against the estimate from recent innings (batting_order.py). The real order is the scorecard's
(cricsim/results/<id>.json lists batters in the order they batted). Only fixtures whose XIs were confirmed, so the
page order is the announced XI's. The estimate uses only innings before each match.

    python -m cricsim.batting_order_check --parquet data/parquet --limit 200
"""
from __future__ import annotations

import json
from pathlib import Path

import click
import duckdb

from cricsim.batting_order import FAMILY, estimate
from cricsim.resolve import candidates, match_name
from cricsim.results import _similar, _tokens


def _ids(con, parquet: Path, team: dict, gender: str, everyone: list | None) -> tuple[list[str], list | None]:
    """Page names → player ids (new:<name> when unknown), the resolve step's rules in short."""
    cands = candidates(con, parquet, team.get("record_name") or team["name"].removesuffix(" Women"), gender)
    out, taken = [], set()
    for name in team["players"]:
        c, _ = match_name(name, cands, taken, shorter=True)
        if c is None:
            everyone = everyone if everyone is not None else candidates(con, parquet, None, gender)
            c, _ = match_name(name, everyone, taken)
        out.append(c["id"] if c else f"new:{name}")
        if c:
            taken.add(c["id"])
    return out, everyone


def _real(card_batting: list[dict], names: list[str]) -> dict[int, int]:
    """Page index → real batting position (1-based), for the page players found among the scorecard's batters."""
    out = {}
    for pos, b in enumerate(card_batting, start=1):
        bt = _tokens(b.get("name", ""))
        best = max(range(len(names)), key=lambda i: _similar(bt, _tokens(names[i])), default=None)
        if best is not None and _similar(bt, _tokens(names[best])) >= 1.5 and best not in out:
            out[best] = pos
    return out


@click.command()
@click.option("--parquet", type=click.Path(exists=True, path_type=Path), required=True)
@click.option("--fixtures", type=click.Path(exists=True, path_type=Path), default=Path("cricsim/fixtures"))
@click.option("--scorecards", type=click.Path(exists=True, path_type=Path), default=Path("cricsim/results"))
@click.option("--limit", default=200, help="Most recent finished matches to check")
def main(parquet: Path, fixtures: Path, scorecards: Path, limit: int) -> None:
    con = duckdb.connect()
    rows = []
    done = sorted((json.loads(p.read_text()) for p in fixtures.glob("*.json") if (scorecards / p.name).exists()),
                  key=lambda f: f.get("date") or "", reverse=True)
    done = [f for f in done if (f.get("live") or {}).get("xis") and f.get("format") in FAMILY and f.get("date")][:limit]
    everyone = {}
    for fx in done:
        card = json.loads((scorecards / f"{fx['id']}.json").read_text())
        for team in fx["teams"]:
            inn = next((i for i in card.get("innings", []) if _similar(_tokens(i.get("team", "")), _tokens(team["name"])) >= 1.5
                        or i.get("team", "").lower() == team["name"].lower()), None)
            if not inn or len(team.get("players", [])) != 11:
                continue
            real = _real(inn.get("batting", []), team["players"])
            if len(real) < 4:
                continue
            ids, everyone[fx["gender"]] = _ids(con, parquet, team, fx["gender"], everyone.get(fx["gender"]))
            order, info = estimate(con, parquet, ids, fx["format"], fx["date"])
            est = {ids.index(p): k + 1 for k, p in enumerate(order)}
            for i, pos in real.items():
                rows.append({"page": i + 1, "est": est[i], "real": pos, "known": info[ids[i]]["usual"] is not None,
                             "top3": pos <= 3})
        click.echo(f"{fx['id']}: {len(rows)} batters so far")
    if not rows:
        raise click.ClickException("no finished matches with confirmed XIs and scorecards")

    def stats(sel):
        n = len(sel)
        if not n:
            return "-"
        mae = lambda k: sum(abs(r[k] - r["real"]) for r in sel) / n          # noqa: E731
        exact = lambda k: sum(r[k] == r["real"] for r in sel) / n            # noqa: E731
        near = lambda k: sum(abs(r[k] - r["real"]) <= 1 for r in sel) / n    # noqa: E731
        return (f"{n} batters | average places off: page {mae('page'):.2f}, estimate {mae('est'):.2f} | "
                f"exact: page {exact('page'):.0%}, estimate {exact('est'):.0%} | within one: page {near('page'):.0%}, "
                f"estimate {near('est'):.0%}")
    click.echo(f"\n## Batting order v the scorecard ({len(done)} matches)\n")
    click.echo("- All batters: " + stats(rows))
    click.echo("- Top three (real openers and no. 3): " + stats([r for r in rows if r["top3"]]))
    click.echo("- Players with a recent record: " + stats([r for r in rows if r["known"]]))
    click.echo("- Players without (page place kept): " + stats([r for r in rows if not r["known"]]))


if __name__ == "__main__":
    main()
