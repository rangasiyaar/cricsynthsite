// Account → Security (sessions.ts): the device list from recent visits, labels, connected apps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { connectionsFrom, deviceLabel, devicesFrom, newConnectionId, CONNECTION_ID } from "../src/sessions.ts";

const v = (o: Record<string, unknown>) => ({ where: "web", device: "desktop", os: "Windows 11", browser: "Chrome", city: "Pune", country: "IN", ...o });

test("labels say what and where", () => {
  assert.equal(deviceLabel(v({})), "Chrome on Windows 11");
  assert.equal(deviceLabel(v({ where: "app", device: "android", os: "Android 14", browser: "App", version: "0.4.1" })), "CricSynthesis app 0.4.1 on Android 14");
  assert.equal(deviceLabel(v({ os: null, device: "ios", browser: null })), "iPhone");
});

test("visits group by device and place, newest first, and only one row is this device", () => {
  const activity = { updated: "2026-12-08T10:00:00Z", agent: { where: "web", device: "desktop", os: "Windows 11", browser: "Chrome" },
    visits: [v({ at: "2026-12-07T08:00:00Z", last: "2026-12-07T09:00:00Z" }),
             v({ at: "2026-12-07T20:00:00Z", last: "2026-12-07T21:00:00Z", where: "app", device: "android", os: "Android 14", browser: "App", version: "0.4.1" }),
             v({ at: "2026-12-08T09:00:00Z", last: "2026-12-08T10:00:00Z" }),
             v({ at: "2026-12-08T07:00:00Z", last: "2026-12-08T07:30:00Z", city: "Mumbai" })] };
  const d = devicesFrom(activity, { where: "web", device: "desktop", os: "Windows 11", browser: "Chrome" });
  assert.equal(d.length, 3);                                      // Chrome in Pune (twice) is one row; Mumbai is another
  assert.deepEqual(d.map((x) => x.place), ["Pune, India", "Mumbai, India", "Pune, India"]);
  assert.equal(d[0].last, "2026-12-08T10:00:00Z");
  assert.equal(d.filter((x) => x.current).length, 1);
  assert.equal(d[0].current, true);
  assert.equal(d[2].label, "CricSynthesis app 0.4.1 on Android 14");
});

test("the latest device counts when it is older than the recent visits", () => {
  const d = devicesFrom({ updated: "2026-11-20T10:00:00Z", agent: { where: "app", device: "android", os: "Android 13" }, appVersion: "0.3.9",
                          place: { city: "Patna", country: "IN" }, visits: [] }, null);
  assert.deepEqual(d, [{ where: "app", label: "CricSynthesis app 0.3.9 on Android 13", place: "Patna, India", last: "2026-11-20T10:00:00Z", current: false }]);
  assert.deepEqual(devicesFrom(null, null), []);
});

test("connections list newest use first, with a name even when the app gave none", () => {
  const c = connectionsFrom([{ _id: "a1b2c3d4e5", client: "Claude", host: "claude.ai", created: "2026-12-01T00:00:00Z", lastUsed: "2026-12-08T00:00:00Z" },
                             { _id: "f6g7h8i9j0", created: "2026-12-05T00:00:00Z" }]);
  assert.deepEqual(c.map((x) => x.client), ["Claude", "An AI assistant"]);
  assert.ok(CONNECTION_ID.test(newConnectionId()));
  assert.ok(!CONNECTION_ID.test("../../keys/k1"));
});
