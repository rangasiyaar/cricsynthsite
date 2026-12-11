import test from "node:test";
import assert from "node:assert/strict";
import { seriesDates, seriesPath, seriesStatus } from "../lib/series.ts";

const at = (iso: string) => Date.parse(iso);

test("series status by date (IST): upcoming, live through the day after the last match, then completed", () => {
  const s = { start: "2026-12-10", end: "2026-12-12", status: "upcoming" as const };
  assert.equal(seriesStatus(s, at("2026-12-09T12:00:00+05:30")), "upcoming");
  assert.equal(seriesStatus(s, at("2026-12-10T09:00:00+05:30")), "live");
  assert.equal(seriesStatus(s, at("2026-12-13T23:00:00+05:30")), "live");
  assert.equal(seriesStatus(s, at("2026-12-14T00:30:00+05:30")), "completed");
  // the published status counts results too: completed wins
  assert.equal(seriesStatus({ ...s, status: "completed" }, at("2026-12-12T12:00:00+05:30")), "completed");
});

test("series dates and address", () => {
  assert.equal(seriesDates({ start: "2026-11-22", end: "2026-12-12" }), "22 Nov – 12 Dec 2026");
  assert.equal(seriesDates({ start: "2026-12-28", end: "2027-01-05" }), "28 Dec 2026 – 5 Jan 2027");
  assert.equal(seriesDates({ start: "2026-12-05", end: "2026-12-05" }), "5 Dec 2026");
  assert.equal(seriesPath("ilt20-2026"), "/series/ilt20-2026/");
});
