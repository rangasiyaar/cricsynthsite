"""Batting order from each player's recent innings, for the simulation of an upcoming match.

The XI a match page lists isn't always in batting order (captain first, alphabetical, keeper last). Each player's
usual position is the median of their last LAST innings in the same format, before the match (the last RECENT of
them count double, so a new role shows up sooner); positions are the order they came to the crease. A player with
fewer than MIN_INNINGS there is tried over the related formats (T20 / T10 / Hundred together; ODIs alone); with still
too few, they keep their place from the page. The XI is then sorted by usual position, page order breaking ties.
"""
from __future__ import annotations

from pathlib import Path

LAST, RECENT, MIN_INNINGS = 10, 5, 3
FAMILY = {"T20": ("T20", "T10", "HUNDRED"), "T10": ("T20", "T10", "HUNDRED"), "HUNDRED": ("T20", "T10", "HUNDRED"),
          "OD": ("OD",)}


def recent_positions(con, parquet: Path, players: list[str], formats: tuple[str, ...], before: str) -> dict[str, list[int]]:
    """Each player's batting positions (1 = opened, first to face or at the non-striker's end), newest first, over
    their last LAST innings in these formats before the given day (ISO date)."""
    pids = [p for p in players if p and not p.startswith("new:")]
    if not pids:
        return {}
    deliveries = (parquet / "deliveries" / "*.parquet").as_posix()
    fm = ", ".join(f"'{f}'" for f in formats)
    ph = ", ".join("?" for _ in pids)
    rows = con.execute(f"""
        WITH d AS (
          SELECT match_id, match_date, innings_no, batter_id, non_striker_id,
                 row_number() OVER (PARTITION BY match_id, innings_no ORDER BY "over", ball_seq) AS seq
          FROM read_parquet('{deliveries}')
          WHERE NOT is_super_over AND innings_no IN (1, 2) AND format IN ({fm}) AND match_date < CAST(? AS DATE)
            AND match_id IN (SELECT DISTINCT match_id FROM read_parquet('{deliveries}')      -- their matches only
                             WHERE batter_id IN ({ph}) OR non_striker_id IN ({ph}))
        ), ent AS (
          SELECT match_id, match_date, innings_no, pid, min(seq * 2 + ns) AS first
          FROM (SELECT match_id, match_date, innings_no, batter_id AS pid, seq, 0 AS ns FROM d
                UNION ALL SELECT match_id, match_date, innings_no, non_striker_id, seq, 1 FROM d)
          WHERE pid IS NOT NULL GROUP BY ALL
        ), pos AS (
          SELECT *, row_number() OVER (PARTITION BY match_id, innings_no ORDER BY first) AS pos FROM ent
        ), mine AS (
          SELECT pid, pos, row_number() OVER (PARTITION BY pid ORDER BY match_date DESC, match_id DESC, innings_no DESC) AS k
          FROM pos WHERE pid IN ({ph})
        )
        SELECT pid, pos FROM mine WHERE k <= {LAST} ORDER BY pid, k""", [before, *pids, *pids, *pids]).fetchall()
    out: dict[str, list[int]] = {}
    for pid, pos in rows:
        out.setdefault(pid, []).append(int(pos))
    return out


def usual_position(positions: list[int]) -> float | None:
    """Weighted median of positions given newest first: the last RECENT count twice. None with too few innings."""
    if len(positions) < MIN_INNINGS:
        return None
    pairs = sorted((p, 2 if i < RECENT else 1) for i, p in enumerate(positions[:LAST]))
    total, run = sum(w for _, w in pairs), 0
    for k, (p, w) in enumerate(pairs):
        run += w
        if run * 2 > total:
            return float(p)
        if run * 2 == total:                       # exactly half: halfway to the next position
            return (p + pairs[k + 1][0]) / 2
    return float(pairs[-1][0])


def reorder(players: list[str], usual: dict[str, float | None]) -> list[str]:
    """Players sorted by usual position (page order breaks ties). Those with none keep their place on the page."""
    keep = {i for i, p in enumerate(players) if usual.get(p) is None}
    ranked = sorted((i for i in range(len(players)) if i not in keep), key=lambda i: (usual[players[i]], i))
    out, it = [], iter(ranked)
    for i in range(len(players)):
        out.append(players[i] if i in keep else players[next(it)])
    return out


def estimate(con, parquet: Path, players: list[str], fmt: str, before: str) -> tuple[list[str], dict[str, dict]]:
    """The estimated batting order and, per player, what it came from: {"usual", "innings", "over"}."""
    exact = recent_positions(con, parquet, players, (fmt,), before)
    short = [p for p in players if len(exact.get(p, [])) < MIN_INNINGS]
    related = FAMILY.get(fmt, (fmt,))
    wider = recent_positions(con, parquet, short, related, before) if short and related != (fmt,) else {}
    info, usual = {}, {}
    for p in players:
        pos, over = exact.get(p, []), fmt
        if len(pos) < MIN_INNINGS and len(wider.get(p, [])) >= MIN_INNINGS:
            pos, over = wider[p], "/".join(related)
        usual[p] = usual_position(pos)
        info[p] = {"usual": usual[p], "innings": len(pos), "over": over}
    return reorder(players, usual), info
