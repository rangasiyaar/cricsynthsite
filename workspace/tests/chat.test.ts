import { describe, expect, it } from "vitest";
import { chatBadge, channelNameError, dayLabel, findMentions, segments, startsGroup, unreadCount, unreadSummary } from "../src/lib/chat";
import { seedSnapshot } from "../src/data/seed";
import type { Message } from "../src/data/types";

const people = [
  { id: "meera", name: "Meera Shah" },
  { id: "ishaan", name: "Ishaan Verma" },
  { id: "ish", name: "Ish" },
];
const msg = (x: Partial<Message>): Message => ({ id: "x", channelId: "c", authorId: "a", text: "", at: "2026-12-09T10:00:00Z", mentions: [], reactions: {}, ...x });

describe("unread counting", () => {
  const list = [
    msg({ id: "1", at: "2026-12-09T10:00:00Z" }),
    msg({ id: "2", at: "2026-12-09T10:05:00Z" }),
    msg({ id: "3", at: "2026-12-09T10:06:00Z", authorId: "me" }),
    msg({ id: "4", at: "2026-12-09T10:07:00Z", threadOf: "1" }),
  ];
  it("counts top-level messages from others after the last read", () => {
    expect(unreadCount(list, "c", "2026-12-09T10:01:00Z", "me")).toBe(1);
    expect(unreadCount(list, "c", undefined, "me")).toBe(2);
    expect(unreadCount(list, "c", "2026-12-09T11:00:00Z", "me")).toBe(0);
  });
  it("badges only what is addressed to you", () => {
    expect(chatBadge({ messages: 40, mentions: 1, direct: 2, announcements: 1 })).toBe(4);
  });
  it("gives the sample HR lead some unread items", () => {
    const d = seedSnapshot(Date.parse("2026-12-09T09:00:00Z"));
    const me = d.people.find((p) => p.id === "meera")!;
    const s = unreadSummary(d, me);
    expect(s.messages).toBeGreaterThan(0);
    expect(s.announcements).toBeGreaterThan(0);
  });
});

describe("mentions", () => {
  it("finds full names after @", () => {
    expect(findMentions("thanks @Ishaan Verma and @Meera Shah", people)).toEqual(["ishaan", "meera"]);
    expect(findMentions("no one here", people)).toEqual([]);
  });
  it("splits text into chips, preferring the longest name", () => {
    const s = segments("hi @Ishaan Verma!", ["ishaan", "ish"], people);
    expect(s).toEqual([
      { kind: "text", text: "hi " },
      { kind: "mention", personId: "ishaan", text: "@Ishaan Verma" },
      { kind: "text", text: "!" },
    ]);
  });
  it("leaves @names that weren't real mentions as text", () => {
    expect(segments("@Meera Shah", [], people)).toEqual([{ kind: "text", text: "@Meera Shah" }]);
  });
});

describe("channel names", () => {
  it("checks the format and duplicates", () => {
    expect(channelNameError("match-day", [{ name: "general" }])).toBeNull();
    expect(channelNameError("Match Day", [])).not.toBeNull();
    expect(channelNameError("general", [{ name: "general" }])).toMatch(/already/);
    expect(channelNameError("a", [])).not.toBeNull();
  });
});

describe("grouping and days", () => {
  it("groups the same author within five minutes", () => {
    const a = msg({ at: "2026-12-09T10:00:00Z" });
    expect(startsGroup(a, msg({ at: "2026-12-09T10:04:00Z" }))).toBe(false);
    expect(startsGroup(a, msg({ at: "2026-12-09T10:06:00Z" }))).toBe(true);
    expect(startsGroup(a, msg({ at: "2026-12-09T10:01:00Z", authorId: "b" }))).toBe(true);
  });
  it("labels days in India time", () => {
    const now = new Date("2026-12-09T12:00:00Z");
    expect(dayLabel("2026-12-09T05:00:00Z", now)).toBe("Today");
    expect(dayLabel("2026-12-08T05:00:00Z", now)).toBe("Yesterday");
    // 19:00 UTC on the 8th is 00:30 on the 9th in India.
    expect(dayLabel("2026-12-08T19:00:00Z", now)).toBe("Today");
  });
});

describe("mention boundaries", () => {
  it("doesn't match a shorter name inside a longer word", () => {
    expect(findMentions("ping @Ishaan", people)).toEqual([]);
    expect(findMentions("ping @Ish, thanks", people)).toEqual(["ish"]);
    expect(findMentions("@Meera Shah @Meera Shah", people)).toEqual(["meera"]);
  });
});
