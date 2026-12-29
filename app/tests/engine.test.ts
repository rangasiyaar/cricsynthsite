// node --test: the browser engine produces sane, deterministic results on a tiny hand-made pack.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { simulateMatches, type Pack } from "../lib/engine/sim.ts";
import { summarizeLab } from "../lib/engine/summary.ts";

// a published pack when the site data is there (CI publish), else the synthetic one in tests/fixtures (made-up players,
// written from the Python test world) so a clean checkout still runs both tests
const dir = "public/data/matches/";
const published = existsSync(dir) ? readdirSync(dir).find((f) => f.endsWith(".pack.json")) : undefined;
const packFile = published ? `${dir}${published}` : "tests/fixtures/sample.pack.json";

test("simulations are deterministic and summaries add up", () => {
  const pack = JSON.parse(readFileSync(packFile, "utf8")) as Pack;
  const a = summarizeLab(pack, simulateMatches(pack, 600, {}, 5));
  const b = summarizeLab(pack, simulateMatches(pack, 600, {}, 5));
  assert.deepEqual(a.win, b.win);
  assert.ok(Math.abs(a.win[0] + a.win[1] - 1) < 1e-9);
  for (const t of a.teams) {
    assert.ok(t.score.q50 > 40 && t.score.q50 < 450);
    assert.equal(t.pWicketByOver.length, pack.rules.overs);
  }
  const flat = summarizeLab(pack, simulateMatches(pack, 600, { boundaryMult: 1.3 }, 5));
  assert.ok(flat.teams[0].score.mean > a.teams[0].score.mean);
});

test("fantasy picks from the browser simulations", async () => {
  const { fantasyPicks } = await import("../lib/engine/fantasy.ts");
  const pack = JSON.parse(readFileSync(packFile, "utf8")) as Pack;
  const f = fantasyPicks(pack, simulateMatches(pack, 400, {}, 5))!;
  assert.equal(f.single.players.length, 11);
  assert.ok(f.single.players.includes(f.single.captain) && f.single.players.includes(f.single.vice_captain));
  assert.equal(f.teams.length, 6);
  for (const t of f.teams) assert.equal(new Set(t.players).size, 11);
  assert.ok(Object.values(f.players).every((p) => Number.isFinite(p.expected)));
  // teams come from the top 15 on expected points (plus the best of a role missing from them)
  const ranked = Object.keys(f.players).sort((a, b) => f.players[b].expected - f.players[a].expected);
  const roleOf = (p: string) => f.players[p].role;
  const top = new Set(ranked.slice(0, 15)), topRoles = new Set(ranked.slice(0, 15).map(roleOf));
  for (const t of [f.single, ...f.teams]) for (const p of t.players) assert.ok(top.has(p) || !topRoles.has(roleOf(p)), p);
  // each player's best swap (the Lab's Fantasy tab) is another player of the same category
  const sw = Object.entries(f.players).filter(([, r]) => r.swap);
  assert.ok(sw.length >= 18, `${sw.length} swaps`);
  for (const [p, r] of sw) {
    assert.notEqual(r.swap!.id, p);
    assert.equal(roleOf(r.swap!.id), roleOf(p));
    assert.ok(r.swap!.beats >= 0 && r.swap!.beats <= 1);
  }
});

test("the Lab's batting runs for the innings a batter plays (as the published forecast)", async () => {
  const { summarizeFull } = await import("../lib/engine/full.ts");
  const pack = JSON.parse(readFileSync(packFile, "utf8")) as Pack;
  const s = summarizeFull(pack, simulateMatches(pack, 800, {}, 5));
  const rows = s.teams.flatMap((t) => t.players).filter((p) => p.batting);
  assert.ok(rows.length >= 20);
  for (const p of rows) {
    const b = p.batting!;
    assert.ok(b.runs_if_bats, p.name);
    assert.ok((b.runs_if_bats!.mean ?? 0) >= (b.runs.mean ?? 0) - 1e-9, p.name);
  }
  const low = rows.filter((p) => p.batting!.p_bats < 0.8);
  assert.ok(low.every((p) => (p.batting!.runs_if_bats!.mean ?? 0) > (p.batting!.runs.mean ?? 0)), "lower order: higher when they bat");
});

test("win chances are pulled toward even when a player has no record", async () => {
  const { calibrate, correctWin } = await import("../lib/engine/winchance.ts");
  assert.equal(calibrate(0.78), 0.78);
  assert.ok(Math.abs(calibrate(0.78, 0.65) - 0.6948) < 1e-3);          // as cricsim/engine/winchance.py
  const r = { win: { A: 0.8, B: 0.2 }, by_toss: [{ win: { A: 0.9, B: 0.1 } }] } as Parameters<typeof correctWin>[0];
  correctWin(r, 0.65);
  assert.ok(Math.abs(r.win.A + r.win.B - 1) < 2e-4 && r.win.A < 0.72 && r.win_sim!.A === 0.8 && r.by_toss![0].win.A < 0.82);
  const same = { win: { A: 0.8, B: 0.2 } } as Parameters<typeof correctWin>[0];
  correctWin(same, undefined);
  assert.deepEqual(same, { win: { A: 0.8, B: 0.2 } });
});
