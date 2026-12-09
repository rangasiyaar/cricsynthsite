// MatchSynth Lab presets as on / off switches (lib/lab.ts togglePreset).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT, labStart, suggestionsFor, togglePreset, type Preset } from "../lib/lab.ts";

const flat: Preset = { id: "flat", group: "Pitch", title: "Flat", blurb: "", set: { boundary: 1.1 } };
const green: Preset = { id: "green", group: "Pitch", title: "Green", blurb: "", set: { boundary: 0.9 } };
const dew: Preset = { id: "dew", group: "Weather", title: "Dew", blurb: "", set: { dew: 1 } };

test("a preset switches on, and off again back to normal", () => {
  const a = togglePreset(DEFAULT, [], flat);
  assert.equal(a.levers.boundary, 1.1);
  assert.deepEqual(a.on.map((p) => p.id), ["flat"]);
  const b = togglePreset(a.levers, a.on, flat);
  assert.deepEqual(b.levers, DEFAULT);
  assert.deepEqual(b.on, []);
});

test("another preset in the same group on the same lever replaces it; other groups stay", () => {
  let s = togglePreset(DEFAULT, [], flat);
  s = togglePreset(s.levers, s.on, dew);
  s = togglePreset(s.levers, s.on, green);
  assert.equal(s.levers.boundary, 0.9);
  assert.equal(s.levers.dew, 1);
  assert.deepEqual(s.on.map((p) => p.id), ["dew", "green"]);
  s = togglePreset(s.levers, s.on, dew);
  assert.equal(s.levers.dew, DEFAULT.dew);
  assert.equal(s.levers.boundary, 0.9);
});

test("a preset stays switchable off even after its value was adjusted", () => {
  let s = togglePreset(DEFAULT, [], flat);
  s = { ...s, levers: { ...s.levers, boundary: 1.05 } };      // nudged by hand after switching on
  const off = togglePreset(s.levers, s.on, flat);
  assert.equal(off.levers.boundary, DEFAULT.boundary);
  assert.deepEqual(off.on, []);
});

test("two batting presets for different players stack; the same players replace", () => {
  const top: Preset = { id: "top", group: "Batting", title: "Openers fire", blurb: "", set: { form: { a: 1.2, b: 1.2 } } };
  const mid: Preset = { id: "mid", group: "Batting", title: "Middle order", blurb: "", set: { form: { c: 0.8 } } };
  const slump: Preset = { id: "slump", group: "Batting", title: "Openers slump", blurb: "", set: { form: { a: 0.8, b: 0.8 } } };
  let s = togglePreset(DEFAULT, [], top);
  s = togglePreset(s.levers, s.on, mid);
  assert.deepEqual(s.levers.form, { a: 1.2, b: 1.2, c: 0.8 });
  s = togglePreset(s.levers, s.on, slump);
  assert.deepEqual(s.on.map((p) => p.id), ["mid", "slump"]);
  assert.deepEqual(s.levers.form, { c: 0.8, a: 0.8, b: 0.8 });
});

test("suggestions match this match's presets; the lead-bowler one only for the same bowler", () => {
  const inj: Preset = { id: "injured0", group: "Bowling", title: "Without their lead bowler", blurb: "", set: { exclude: ["b1"] } };
  const presets = [flat, green, dew, inj];
  const m = suggestionsFor(presets, { items: [
    { group: "Pitch", id: "flat", why: "boundaries +20%" },
    { group: "Weather", id: "humid", why: "not a preset here" },
    { group: "Bowling", id: "injured0", why: "missed 2", player: "b9" },
  ] });
  assert.deepEqual([...m.keys()], ["flat"]);
  assert.equal(suggestionsFor(presets, { items: [{ group: "Bowling", id: "injured0", why: "", player: "b1" }] }).has("injured0"), true);
  assert.equal(suggestionsFor(presets, null).size, 0);
});

test("Lab start: a first visit takes the suggestions", () => {
  assert.deepEqual(labStart({ fromLink: null, kept: null, keptOn: null, touchedFlag: false }), { touched: false, levers: null, on: null, suggest: true });
});

test("Lab start: suggestions the Lab switched on itself are refreshed next visit", () => {
  const r = labStart({ fromLink: null, kept: { dew: 1 }, keptOn: ["dew"], touchedFlag: false });
  assert.equal(r.suggest, true);
  assert.equal(r.levers, null);
});

test("Lab start: the person's own presets are kept, not overwritten by suggestions", () => {
  const r = labStart({ fromLink: null, kept: { boundary: 1.1 }, keptOn: ["flat"], touchedFlag: true });
  assert.deepEqual(r, { touched: true, levers: { boundary: 1.1 }, on: ["flat"], suggest: false });
});

test("Lab start: everything switched off (or Reset) stays off", () => {
  const r = labStart({ fromLink: null, kept: null, keptOn: [], touchedFlag: true });
  assert.deepEqual(r, { touched: true, levers: null, on: [], suggest: false });
});

test("Lab start: settings saved by older versions count as the person's own", () => {
  const r = labStart({ fromLink: null, kept: { dew: 1 }, keptOn: null, touchedFlag: false });
  assert.equal(r.touched, true);
  assert.equal(r.suggest, false);
  assert.deepEqual(r.levers, { dew: 1 });
});

test("Lab start: a shared link wins over what the device kept", () => {
  const r = labStart({ fromLink: { spin: 1.2 }, kept: { dew: 1 }, keptOn: ["dew"], touchedFlag: true });
  assert.deepEqual(r, { touched: true, levers: { spin: 1.2 }, on: null, suggest: false });
});
