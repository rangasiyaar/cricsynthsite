// Win chances when an XI holds players we have no record of: pulled toward even (cricsim/engine/winchance.py).
// The engine pack says by how much (`winScale`, absent when every player is known).
export function calibrate(p: number, scale = 1): number {
  if (scale === 1 || p <= 0 || p >= 1) return p;
  return 1 / (1 + Math.exp(-scale * Math.log(p / (1 - p))));
}

type Result = { win: Record<string, number>; win_sim?: Record<string, number>; by_toss?: { win: Record<string, number> }[] };

/** A pre-match summary's win chances, corrected in place (scenarios that start mid-match keep the simulations' own). */
export function correctWin(result: Result, scale = 1): void {
  if (scale === 1) return;
  const fix = (w: Record<string, number>) => Object.fromEntries(Object.entries(w).map(([k, p]) => [k, Math.round(1e4 * calibrate(p, scale)) / 1e4]));
  result.win_sim = result.win;
  result.win = fix(result.win);
  for (const b of result.by_toss ?? []) b.win = fix(b.win);
}
