"""Win chances when an XI holds players we have no record of.

The simulator gives such a player the numbers of a league-average newcomer and carries that guess as if it were
knowledge, so its favourites were too strong: in 489 published matches (17 Nov to 29 Dec 2026) sides given 70% or more
won 68% of the time against 78% forecast, nearly all of the gap in matches with unrecorded players. The win chance of
such a match is pulled toward even on the log-odds scale. Fitted day by day on earlier matches only, this took the
70%+ favourites from 78.5% forecast to 70.7%, with 70% winning. Scores and player numbers are not changed.

Mirrored in app/lib/engine/winchance.ts and cricmcp (through the engine pack's `winScale`).
"""
from __future__ import annotations

import math

UNKNOWN_SCALE = 0.65                    # log-odds multiplier when either XI has a player without a record
NO_RECORD = ("new:", "kn:")             # ids of players our records don't hold (named on a team sheet or match page only)


def scale_for(pids) -> float:
    return UNKNOWN_SCALE if any(str(p).startswith(NO_RECORD) for p in pids) else 1.0


def calibrate(p: float, scale: float) -> float:
    if scale == 1.0 or not 0 < p < 1:
        return p
    return 1 / (1 + math.exp(-scale * math.log(p / (1 - p))))
