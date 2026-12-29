// The player view's reasons come from the published numbers, never invented (lib/playerView.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { playerView } from "../lib/playerView.ts";
import type { MatchDoc, PlayerRow, VenueIntel } from "../lib/types.ts";

const d = (mean: number, q10 = 1, q50 = mean, q90 = 3 * mean) => ({ mean, q: { "10": q10, "50": q50, "90": q90 } });
const batter = (id: string, slot: number, over: object = {}, row: object = {}): PlayerRow => ({
  id, name: id, known: true, profile: { balls_faced: { short: 900 }, balls_bowled: { short: 0 }, batting: { wicket: 1, four: 1, six: 1 }, hand: "left" },
  batting: { slot, p_bats: 1, runs: d(24), balls: d(17), strike_rate: 140, p_at_least: {}, p_duck: 0.06, p_out: 0.9, how_out: {}, dismissed_by: [], p_top_scorer: 0.1, ...over }, ...row } as unknown as PlayerRow);
const bowler = (id: string, over: object = {}): PlayerRow => ({
  ...batter(id, 11, { runs: d(3) }), profile: { balls_bowled: { short: 2000 }, bowling_kind: "leg_spin" },
  bowling: { p_bowls: 1, overs: 3.9, wickets: d(1.3), p_wickets: { "1": 0.7, "2": 0.4, "3": 0.1 }, runs: d(30), economy: 7, p_best_bowler: 0.25, ...over } } as unknown as PlayerRow);
const doc = (a: PlayerRow[], b: PlayerRow[]) => ({ match: { id: "m", teams: [] }, summary: { meta: { rules: { overs: 20, pp: 6, bpo: 6, quota: 4 } },
  teams: [{ name: "A", batting: { score: d(160) }, players: a }, { name: "B", batting: { score: d(170) }, players: b }] } }) as unknown as MatchDoc;
const venue = (over: object) => ({ players: { batting: [], bowling: [] }, bowling: { here: {}, all: {} }, ...over }) as unknown as VenueIntel;
const titles = (r: { title: string }[]) => r.map((x) => x.title);

test("an ordinary player gets no reasons, not made-up ones", () => {
  const v = playerView(doc([batter("p", 5)], [bowler("b")]), null, "p")!;
  assert.deepEqual([v.plus, v.minus, v.form, v.ground], [[], [], undefined, undefined]);
  assert.deepEqual([v.runs!.poor, v.runs!.usual, v.runs!.big], [1, 24, 72]);
});

test("at most two each way, strongest first", () => {
  const p = batter("p", 1, { p_top_scorer: 0.3, dismissed_by: [{ bowler: "b", name: "Bee", p: 0.3 }], p_duck: 0.15 },
    { profile: { balls_faced: { short: 900 }, batting: { wicket: 1.4, four: 1, six: 1.6 } } });
  const v = playerView(doc([p], [bowler("b")]), null, "p")!;
  assert.equal(v.plus.length, 2); assert.equal(v.minus.length, 2);
  assert.ok(v.plus[0].weight >= v.plus[1].weight && v.minus[0].weight >= v.minus[1].weight);
  assert.ok(!titles(v.plus).some((t) => titles(v.minus).includes(t)));
});

test("form and ground come from the venue file; a player with no record says so first", () => {
  const form = { last5: 60, usual: 40, n: 30, runs: [1, 2, 3, 4, 5], wickets: [] };
  const v = playerView(doc([batter("p", 5)], [bowler("b")]), venue({ players: { batting: [{ id: "p", innings: 3, runs: 120, strike_rate: 211 }], bowling: [] },
    fantasy: { players: [{ id: "p", form }] } }), "p")!;
  assert.deepEqual(titles(v.plus), ["In form"]); assert.deepEqual(v.form!.runs, [1, 2, 3, 4, 5]);
  assert.equal(v.ground!.bat, "120 runs in 3 innings, strike rate 211");
  const n = playerView(doc([batter("new:x", 2, { p_duck: 0.2 }, { known: false, profile: {} })], [bowler("b")]), null, "new:x")!;
  assert.equal(n.minus[0].title, "New to us");
});

test("a locked file shows the free part only, never its masked lists", () => {
  const v = playerView(doc([batter("p", 5)], [bowler("b")]), venue({ masked: true, fantasy: { players: [{ id: "p", form: { last5: 99, usual: 1, n: 9, runs: [9, 9, 9, 9, 9], wickets: [] } }] },
    free_players: { p: { form: { runs: [1, 0, 7, 3, 2], wickets: [] }, bat: { runs: 10, innings: 1, strike_rate: 100 } } } }), "p")!;
  assert.deepEqual(v.form!.runs, [1, 0, 7, 3, 2]); assert.equal(v.ground!.bat, "10 runs in 1 innings, strike rate 100"); assert.deepEqual(v.plus, []);
});

test("a bowler: the spell, and the batters they're likeliest to dismiss", () => {
  const out = (id: string, p: number) => batter(id, 3, { dismissed_by: [{ bowler: "b", name: "b", p }] });
  const v = playerView(doc([out("x", 0.1), out("y", 0.3), out("z", 0.2)], [bowler("b")]), null, "b")!;
  assert.equal(v.role, "bowl"); assert.deepEqual(v.targets.map((t) => t.name), ["y", "z", "x"]);
  assert.ok(titles(v.plus).includes("Hard to score off") && v.bowling!.overs === 3.9 && !v.runs);
  assert.equal(playerView(doc([], [bowler("b")]), null, "nobody"), null);
});
