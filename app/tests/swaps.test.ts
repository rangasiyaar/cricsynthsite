// node --test: the Lab's "Best swap" (lib/engine/fantasy.ts swaps) follows the same rules as cricsim/fantasy.py swaps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { swaps } from "../lib/engine/fantasy.ts";

/** n simulations of players with the given means (a fixed pseudo-random spread), row-major n × P. */
function world(means: Record<string, number>, n = 4000) {
  const pids = Object.keys(means), P = pids.length, pts = new Float64Array(n * P);
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < n; i++) pids.forEach((p, j) => {
    const g = Array.from({ length: 6 }, rnd).reduce((a, b) => a + b, 0) - 3;     // roughly normal, sd ≈ 0.7
    pts[i * P + j] = means[p] + 14 * g;
  });
  return { pids, pts, n };
}

const BASE = { b1: 50, b2: 45, b3: 30, b4: 28, b5: 20, b6: 15 };

test("top half get an alternative from below, bottom half an upgrade (not the top two)", () => {
  const { pids, pts, n } = world(BASE);
  const team = Object.fromEntries(pids.map((p) => [p, 0]));
  const s = swaps(pids, pts, n, BASE, team, Object.fromEntries(pids.map((p) => [p, "BAT"])));
  assert.equal(s.b1.id, "b2"); assert.ok(s.b1.beats < 0.5); assert.equal(s.b1.gain, -5);
  assert.equal(s.b2.id, "b3");
  assert.equal(s.b6.id, "b3"); assert.ok(s.b6.beats > 0.5);
  assert.equal(s.b4.id, "b3"); assert.equal(s.b4.gain, 2);
  assert.deepEqual(Object.keys(s).sort(), [...pids].sort());
});

test("categories stay apart; a lone keeper has no swap", () => {
  const { pids, pts, n } = world(BASE);
  const roles = { b1: "WK", b2: "BAT", b3: "BAT", b4: "BAT", b5: "BOWL", b6: "BOWL" };
  const s = swaps(pids, pts, n, BASE, Object.fromEntries(pids.map((p) => [p, 0])), roles);
  assert.equal(s.b1, undefined);
  assert.equal(s.b5.id, "b6"); assert.equal(s.b6.id, "b5");
});

test("hedge when two players' good days fall in different matches", () => {
  const n = 3000, pts = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) { const x = (i % 20) - 10; pts[i * 2] = 40 + x; pts[i * 2 + 1] = 35 - x; }
  const s = swaps(["a", "b"], pts, n, { a: 40, b: 35 }, { a: 0, b: 1 }, { a: "AR", b: "AR" });
  assert.ok(s.a.hedge && s.b.hedge);
});
