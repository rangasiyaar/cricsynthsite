// MatchSynth Lab match scripts (lib/engine/script.ts): full matches from the first ball, the closest to the script kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { scriptDistance, scriptSims } from "../lib/engine/script.ts";
import { fantasyPicks } from "../lib/engine/fantasy.ts";

const pack = JSON.parse(readFileSync("tests/fixtures/sample.pack.json", "utf8"));
const bpo = pack.rules.bpo;
const after = (inn: { overRuns: Int16Array; overWkts: Int8Array }, overs: number) => {
  let r = 0, w = 0; for (let i = 0; i < overs; i++) { r += inn.overRuns[i]; w += inn.overWkts[i]; } return [r, w];
};

test("a first-innings script keeps full matches that pass close to it, with fantasy picks", () => {
  const script = { innings: 1 as const, runs: 30, wickets: 3, balls: 6 * bpo };
  const { sims, rare } = scriptSims(pack, script, { battingFirst: 0 }, 11);
  assert.equal(sims.length, 1000);
  const mean = (f: (m: (typeof sims)[0]) => number) => sims.reduce((a, m) => a + f(m), 0) / sims.length;
  assert.ok(Math.abs(mean((m) => after(m.innings[0], 6)[0]) - 30) < 6, "runs after 6 overs near 30");
  assert.ok(Math.abs(mean((m) => after(m.innings[0], 6)[1]) - 3) < 0.8, "wickets after 6 overs near 3");
  assert.ok(sims.every((m) => m.innings[0].legal > 6 * bpo || m.innings[0].wkts === 10), "played from the first ball");
  assert.equal(typeof rare, "boolean");
  assert.ok(fantasyPicks(pack, sims, 6), "fantasy teams are built from the scripted matches");
});

test("a chase script fixes the first-innings total; distance grows with the gap", () => {
  const script = { innings: 2 as const, runs: 0, wickets: 0, balls: 0, firstInningsTotal: 200 };
  const { sims } = scriptSims(pack, script, { battingFirst: 1 }, 11);
  const avg = sims.reduce((a, m) => a + m.innings[0].runs, 0) / sims.length;
  assert.ok(Math.abs(avg - 200) < 15, `first innings near 200 (got ${avg.toFixed(0)})`);
  const near = sims[0], far = { ...near, innings: [{ ...near.innings[0], runs: 120 }, near.innings[1]] } as typeof near;
  assert.ok(scriptDistance(far, script, bpo) > scriptDistance(near, script, bpo));
});
