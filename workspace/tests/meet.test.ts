import { describe, expect, it } from "vitest";
import { createLocalBackend } from "../src/data/local";
import { seedSnapshot } from "../src/data/seed";
import type { Meeting } from "../src/data/types";
import { elapsed, joinable, mbPerMinute, myMeetings, pathFor, roomFor, view } from "../src/lib/meet";

const mt = (x: Partial<Meeting>): Meeting => ({ id: "m", title: "T", hostId: "a", inviteeIds: ["b"], start: "2026-12-09T10:00:00Z", minutes: 30, createdAt: "", ...x });

describe("connection path", () => {
  it("connects up to 4 people directly, 5 or more through the server", () => {
    expect(pathFor(2)).toBe("direct");
    expect(pathFor(4)).toBe("direct");
    expect(pathFor(5)).toBe("server");
  });
  it("matches the research doc's data estimate", () => {
    expect(mbPerMinute()).toBeCloseTo(11.25);
  });
});

describe("meeting times", () => {
  const now = new Date("2026-12-09T10:10:00Z");
  it("knows upcoming, live and ended", () => {
    expect(view(mt({}), now).state).toBe("live");
    expect(view(mt({ start: "2026-12-09T11:00:00Z" }), now).state).toBe("upcoming");
    expect(view(mt({ start: "2026-12-09T09:00:00Z" }), now).state).toBe("ended");
  });
  it("lets you join 10 minutes early", () => {
    expect(joinable(view(mt({ start: "2026-12-09T10:18:00Z" }), now), now)).toBe(true);
    expect(joinable(view(mt({ start: "2026-12-09T10:25:00Z" }), now), now)).toBe(false);
  });
  it("lists your meetings, live first, without ended or cancelled ones", () => {
    const list = myMeetings([
      mt({ id: "later", start: "2026-12-09T12:00:00Z" }),
      mt({ id: "live" }),
      mt({ id: "gone", start: "2026-12-09T08:00:00Z" }),
      mt({ id: "off", start: "2026-12-09T12:00:00Z", cancelled: true }),
      mt({ id: "notmine", hostId: "x", inviteeIds: ["y"] }),
    ], "b", now);
    expect(list.map((m) => m.id)).toEqual(["live", "later"]);
  });
  it("formats call time", () => {
    expect(elapsed(65_000)).toBe("1:05");
    expect(elapsed(3_725_000)).toBe("1:02:05");
  });
});

describe("rooms", () => {
  const d = seedSnapshot(Date.parse("2026-12-09T05:00:00Z"));
  const me = d.people.find((p) => p.id === "meera")!;
  it("builds a room from a meeting, a conversation or a person", () => {
    expect(roomFor("mt-standup", d, me).people.map((p) => p.id).sort()).toEqual(["farhan", "meera", "priya", "rahul"]);
    expect(roomFor("c:c-support", d, me).title).toBe("#support call");
    expect(roomFor("c:d-meera-rohan", d, me).title).toBe("Call with Rohan Kulkarni");
    expect(roomFor("p:neha", d, me).people.map((p) => p.id)).toEqual(["meera", "neha"]);
    expect(roomFor("instant-abc", d, me).title).toBe("Instant meeting");
    expect(roomFor("mt-standup", d, me).people[0].id).toBe("meera");
  });
});

describe("scheduling in the local backend", () => {
  it("schedules, checks times and only the host cancels", async () => {
    const b = createLocalBackend(null);
    await b.signIn("meera");
    const start = new Date(Date.now() + 3600_000).toISOString();
    const m = await b.scheduleMeeting({ title: " Retro ", start, minutes: 30, inviteeIds: ["rohan", "meera", "ghost"] });
    expect(m.title).toBe("Retro");
    expect(m.inviteeIds).toEqual(["rohan"]);
    await expect(b.scheduleMeeting({ title: "x", start: new Date(Date.now() - 3600_000).toISOString(), minutes: 30, inviteeIds: [] })).rejects.toThrow(/past/);
    await expect(b.scheduleMeeting({ title: "x", start, minutes: 600, inviteeIds: [] })).rejects.toThrow(/8 hours/);
    await b.signIn("rohan");
    await expect(b.cancelMeeting(m.id)).rejects.toThrow(/host/);
    await b.signIn("meera");
    expect((await b.cancelMeeting(m.id)).cancelled).toBe(true);
  });
});
