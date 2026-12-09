import { describe, expect, it } from "vitest";
import { seedSnapshot } from "../src/data/seed";
import { notifications, unseenCount } from "../src/lib/notify";
import { search } from "../src/lib/search";

const now = Date.parse("2026-12-09T09:00:00Z");
const d = seedSnapshot(now);
const who = (id: string) => d.people.find((p) => p.id === id)!;

describe("search", () => {
  it("finds people, tickets and pages", () => {
    const r = search(d, who("meera"), "rohan");
    expect(r[0]).toMatchObject({ kind: "person", title: "Rohan Kulkarni" });
    expect(search(d, who("meera"), "T-1042").some((x) => x.kind === "ticket" && x.link === "/tickets/T-1042")).toBe(true);
    expect(search(d, who("meera"), "leave")[0]).toMatchObject({ kind: "page", link: "/leave" });
  });
  it("needs every word to match", () => {
    expect(search(d, who("meera"), "api key upgrading").some((x) => x.id === "t-T-1042")).toBe(true);
    expect(search(d, who("meera"), "api zebra")).toEqual([]);
  });
  it("doesn't show private channels or their messages to non-members", () => {
    const rohan = who("rohan");
    expect(search(d, rohan, "headcount").length).toBe(0);
    expect(search(d, rohan, "leads").some((x) => x.kind === "channel")).toBe(false);
    expect(search(d, who("meera"), "headcount").some((x) => x.kind === "message")).toBe(true);
  });
  it("hides the admin page from non-admins", () => {
    expect(search(d, who("rohan"), "admin").some((x) => x.kind === "page")).toBe(false);
    expect(search(d, who("arjun"), "admin").some((x) => x.kind === "page")).toBe(true);
  });
  it("returns nothing for an empty query", () => {
    expect(search(d, who("meera"), "   ")).toEqual([]);
  });
});

describe("notifications", () => {
  it("collects what matters for the HR lead", () => {
    const list = notifications(d, who("meera"), new Date(now));
    const kinds = new Set(list.map((n) => n.kind));
    expect(kinds.has("dm")).toBe(true);
    expect(kinds.has("announcement")).toBe(true);
    expect(kinds.has("leave-request")).toBe(true);
    expect(list.map((n) => n.at)).toEqual([...list.map((n) => n.at)].sort().reverse());
  });
  it("tells people about decisions on their leave", () => {
    const list = notifications(d, who("aditya"), new Date(now));
    expect(list.some((n) => n.kind === "leave-decision" && /declined/.test(n.title))).toBe(true);
  });
  it("counts only what's newer than the last time you looked", () => {
    const list = [{ at: "2026-12-09T08:00:00Z" }, { at: "2026-12-09T06:00:00Z" }] as never[];
    expect(unseenCount(list, undefined)).toBe(2);
    expect(unseenCount(list, "2026-12-09T07:00:00Z")).toBe(1);
  });
  it("drops chat notifications once the conversation is read", () => {
    const read = structuredClone(d);
    for (const c of read.channels) read.reads.meera[c.id] = new Date(now).toISOString();
    const list = notifications(read, who("meera"), new Date(now));
    expect(list.some((n) => n.kind === "dm" || n.kind === "mention")).toBe(false);
  });
});
