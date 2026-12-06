// node --test: the fantasy article's must-haves, in-form and suits-this-ground sections.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFantasy } from "../lib/preview.ts";
import type { MatchDoc, VenueIntel } from "../lib/types.ts";

function doc(): MatchDoc {
  // a small made-up match in the published shape (no files needed: CI has no sample data)
  const row = (id: string, k: number) => ({
    id, name: id.toUpperCase(),
    batting: { p_bats: 0.95, runs: { mean: 30 - k }, strike_rate: 130, p_at_least: { "30": 0.3, "50": 0.1 } },
    bowling: { p_bowls: k > 5 ? 0.9 : 0.1, wickets: { mean: 1 }, p_wickets: { "2": 0.2, "3": 0.05 }, economy: 8, overs: 3 },
  });
  const ids = [0, 1].map((t) => Array.from({ length: 11 }, (_, i) => `t${t}p${i}`));
  const d = {
    match: { id: "sample", title: "Alpha v Beta", date: "2026-11-01", format: "T20", competition: "Sample League · Match 1",
             teams: [{ name: "Alpha", short: "ALP", players: ids[0] }, { name: "Beta", short: "BET", players: ids[1] }] },
    summary: { meta: { simulations: 2000, rules: { overs: 20 } }, result: { win: { Alpha: 0.55, Beta: 0.45 } },
               teams: [{ name: "Alpha", players: ids[0].map(row) }, { name: "Beta", players: ids[1].map(row) }] },
    insights: [], generated_at: "2026-11-01T00:00:00Z", model: "test",
  } as unknown as MatchDoc;
  const players: NonNullable<MatchDoc["fantasy"]>["players"] = {};
  d.summary.teams.forEach((t, k) => t.players.forEach((p, i) => {
    players[p.id] = { team: k, role: i === 0 ? "WK" : i < 5 ? "BAT" : i < 7 ? "AR" : "BOWL", expected: 60 - 2 * i - k, p_solid: 0.4 + 0.02 * i };
  }));
  const top = Object.keys(players).slice(0, 11);
  const team = { players: top, captain: top[0], vice_captain: top[1], expected: 500 };
  return { ...d, fantasy: { players, single: team, teams: [team], solid: 25, simulations: 2000 } };
}

function venue(d: MatchDoc): VenueIntel {
  const [a, b] = d.summary.teams;
  return {
    venue: { id: "g" }, format: "T20", gender: "male", since: "2020-01-01", model: null, history: null,
    phases: { here: {}, all: {} }, bowling: { here: {}, all: {} }, players: { batting: [], bowling: [] },
    fantasy: {
      ground: { id: "g", name: "Big Ground", matches: 30, label: "High-scoring, helps pace", runs_per_over: 9, boundary_pct: 0.2,
                balls_per_wicket: 18, pace_wicket_share: 0.6,
                similar: [{ id: "x", name: "Lake Oval, Town", matches: 12 }, { id: "y", name: "Hill Park", matches: 9 }] },
      players: [
        { id: a.players[3].id, name: a.players[3].name, team: a.name, form: { last5: 50, usual: 30, n: 40, runs: [10, 20, 30, 40, 70], wickets: [0, 0] } },
        { id: b.players[2].id, name: b.players[2].name, team: b.name, form: { last5: 33, usual: 30, n: 40, runs: [1, 2, 3, 4, 5], wickets: [] } },
        { id: b.players[8].id, name: b.players[8].name, team: b.name, fit: { n: 12, mean: 44, usual: 30, n_all: 50, n_ground: 3, mean_ground: 50, score: 9.3 } },
      ],
    },
  } as unknown as VenueIntel;
}

test("must-haves rank the XI by how often they have a decent game", () => {
  const a = buildFantasy(doc(), null, null)!;
  const s = a.sections.find((x) => x.id === "safe")!;
  assert.equal(s.heading, "Must-haves");
  const items = (s.blocks[1] as { list: string[] }).list;
  assert.equal(items.length, 4);
  assert.match(items[0], /25\+ points in \d+% of simulations/);
});

test("in form lists only clear risers, latest innings first; suits ground names similar grounds and the fit", () => {
  const d = doc();
  const a = buildFantasy(d, venue(d), null, new Date(), true)!;   // played: the key points name the picks
  const form = a.sections.find((x) => x.id === "form")!;
  const items = (form.blocks[1] as { list: string[] }).list;
  assert.equal(items.length, 1);
  assert.match(items[0], /50 a match, up from 30 \(runs 70, 40, 30, 20, 10, latest first\)/);
  const g = a.sections.find((x) => x.id === "ground")!;
  assert.equal(g.heading, "Suits Big Ground");
  assert.match((g.blocks[0] as { p: string }).p, /High-scoring, helps pace\.\*\* Plays most like Lake Oval and Hill Park/);
  assert.match((g.blocks[2] as { list: string[] }).list[0], /44 points a match at these grounds v 30 overall \(12 matches, 3 here\)/);
  assert.ok(a.keypoints.some((k) => k.startsWith("In form:")));
});

test("no fantasy reads: the article keeps its old shape", () => {
  const a = buildFantasy(doc(), null, null)!;
  assert.ok(!a.sections.some((x) => x.id === "form" || x.id === "ground"));
});

test("until the match is played, the parts anyone can read never name the picks", () => {
  const d = doc();
  const f = d.fantasy!, names = (ids: string[]) => ids.map((id) => id.toUpperCase());
  const picks = names([f.single.captain, f.single.vice_captain, ...f.single.players]);
  const open = (a: NonNullable<ReturnType<typeof buildFantasy>>) => [a.description, ...a.keypoints, ...a.faq.map((x) => x.a),
    ...a.sections.find((x) => x.id === "team")!.blocks.filter((b) => "p" in b).map((b) => (b as { p: string }).p)].join(" ");
  const upcoming = buildFantasy(d, venue(d), null)!;
  for (const n of picks) assert.ok(!new RegExp(`\\b${n}\\b`).test(open(upcoming)), `${n} named in the open text`);
  assert.equal(upcoming.faq.length, 5);   // same questions, so the FAQ markup still matches the page
  const played = buildFantasy(d, venue(d), null, new Date(), true)!;
  assert.match(open(played), new RegExp(`\\b${picks[0]}\\b`));
  assert.deepEqual(upcoming.faq.map((x) => x.q), played.faq.map((x) => x.q));
});
