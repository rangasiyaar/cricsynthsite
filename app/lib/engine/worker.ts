// Web Worker: runs Scenario Lab simulations off the main thread.
// raw: true returns compact per-match results (for the live engine view) instead of a summary;
// full: true returns the whole match-centre summary (MatchSynth Lab).
import { simulateMatches, type Pack, type Scenario } from "./sim.ts";
import { summarizeFull } from "./full.ts";
import { summarizeLab } from "./summary.ts";
import { calibrate, correctWin } from "./winchance.ts";
import { fantasyPicks } from "./fantasy.ts";
import { scriptSims } from "./script.ts";
import { rate } from "../ratings.ts";

type Req = { id: number; pack: Pack; scenario: Scenario; n: number; seed: number; raw?: boolean; full?: boolean };

export type RawBatch = {
  n: number; wins: [number, number]; balls: number;
  scores: [number[], number[]];          // each team's total in every simulated match
  samples: { first: number; totals: [number, number]; wkts: [number, number]; winner: number; top: [string, number] }[];
};

self.onmessage = (e: MessageEvent<Req>) => {
  const { id, pack, scenario, n, seed, raw, full } = e.data;
  try {
    const t0 = performance.now();
    if (full) {
      // a match script: full matches from the first ball that went that way (engine/script.ts)
      const scripted = scenario.script ? scriptSims(pack, scenario.script, scenario, seed) : null;
      const sims = scripted ? scripted.sims : simulateMatches(pack, n, scenario, seed);
      let fantasy = null;
      const summary = summarizeFull(pack, sims);
      try {                                                    // picks are pre-match only; the single XI blends in MVP rank
        const mvp = Object.fromEntries(rate(summary).map((r) => [r.p.id, r.mvp]));
        fantasy = scenario.start ? null : fantasyPicks(pack, sims, 6, mvp);
      } catch { fantasy = null; }
      if (!scenario.start) correctWin(summary.result, pack.winScale);
      (self as unknown as Worker).postMessage({ id, full: summary, fantasy, rare: scripted?.rare ?? false, ms: performance.now() - t0 });
      return;
    }
    // quick runs (win chances for "what moved it") start a script part-way, which is far cheaper
    const sims = simulateMatches(pack, n, scenario.script ? { ...scenario, start: scenario.script, script: undefined } : scenario, seed);
    if (!raw) {
      const s = summarizeLab(pack, sims);
      if (!scenario.start) s.win = [calibrate(s.win[0], pack.winScale), calibrate(s.win[1], pack.winScale)];
      (self as unknown as Worker).postMessage({ id, summary: s, ms: performance.now() - t0 });
      return;
    }
    const out: RawBatch = { n: sims.length, wins: [0, 0], balls: 0, scores: [[], []], samples: [] };
    sims.forEach((m, k) => {
      out.wins[m.winner] += 1;
      const tot: [number, number] = [0, 0], wk: [number, number] = [0, 0];
      m.innings.forEach((inn, i) => {
        const team = i === 0 ? m.battingFirst : 1 - m.battingFirst;
        tot[team] = inn.runs; wk[team] = inn.wkts; out.balls += inn.legal;
        out.scores[team].push(inn.runs);
      });
      if (k < 6) {
        let best = -1, who = "";
        m.innings.forEach((inn, i) => {
          const order = pack.batting.find((b) => b.team === (i === 0 ? m.battingFirst : 1 - m.battingFirst))!.order;
          inn.batRuns.forEach((r, s) => { if (r > best) { best = r; who = order[s]; } });
        });
        out.samples.push({ first: m.battingFirst, totals: tot, wkts: wk, winner: m.winner,
                           top: [pack.players[who]?.name ?? who, best] });
      }
    });
    (self as unknown as Worker).postMessage({ id, raw: out, ms: performance.now() - t0 });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};
