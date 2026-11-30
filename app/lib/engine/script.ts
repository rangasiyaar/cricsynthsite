// MatchSynth Lab "match scripts": a match situation used as a pre-match input. Instead of starting the match part-way
// (which would leave out the overs before it, and the fantasy points scored in them), full matches are played from the
// first ball and the ones that came closest to the script are kept, so every tab, fantasy teams included, describes
// matches that went that way. Lives outside sim.ts: the engine and its Python copy (cricmcp sim.py) are unchanged.
import { simulateMatches, type MatchSim, type Pack, type Scenario, type StartState } from "./sim.ts";

/** How many matches to play, and how many of the closest to keep, by length (a 50-over match costs about 2.5×). */
export function scriptBudget(pack: Pack): { play: number; keep: number } {
  return pack.rules.overs >= 40 ? { play: 8000, keep: 600 } : { play: 20000, keep: 1000 };
}

/** Runs and wickets of an innings after `balls` legal balls (whole overs). */
function at(inn: MatchSim["innings"][0], balls: number, bpo: number): [number, number] {
  const k = Math.min(inn.overRuns.length, Math.floor(balls / bpo));
  let r = 0, w = 0;
  for (let i = 0; i < k; i++) { r += inn.overRuns[i]; w += inn.overWkts[i]; }
  return [r, w];
}

/** How far a played match is from the script: runs scaled to the score (about 8%), a wicket counts about as much. */
export function scriptDistance(m: MatchSim, s: StartState, bpo: number): number {
  const runs = (got: number, want: number) => Math.abs(got - want) / Math.max(6, 0.08 * want);
  let d = 0;
  if (s.innings === 2) {
    d += runs(m.innings[0].runs, s.firstInningsTotal ?? 0);
    if (s.balls > 0) { const [r, w] = at(m.innings[1], s.balls, bpo); d += runs(r, s.runs) + Math.abs(w - s.wickets); }
  } else if (s.balls > 0) {
    const [r, w] = at(m.innings[0], s.balls, bpo); d += runs(r, s.runs) + Math.abs(w - s.wickets);
  }
  return d;
}

/** Full matches that went the way of the script, and whether the script is a rare one (the closest kept are far off). */
export function scriptSims(pack: Pack, script: StartState, scenario: Scenario, seed: number): { sims: MatchSim[]; rare: boolean } {
  const { play, keep } = scriptBudget(pack);
  const sc: Scenario = { ...scenario, start: undefined, script: undefined } as Scenario;
  const all = simulateMatches(pack, play, sc, seed);
  const scored = all.map((m) => ({ m, d: scriptDistance(m, script, pack.rules.bpo) })).sort((a, b) => a.d - b.d);
  const kept = scored.slice(0, keep);
  return { sims: kept.map((x) => x.m), rare: (kept[kept.length - 1]?.d ?? 0) > 2.5 };
}
