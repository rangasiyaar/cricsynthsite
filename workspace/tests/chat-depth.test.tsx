import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import type { Backend } from "../src/data/backend";
import { createLocalBackend } from "../src/data/local";
import { findMentions, mentionsMe } from "../src/lib/chat";
import { plain, renderMarkup } from "../src/lib/markup";

const people = [{ id: "meera", name: "Meera Shah" }];
const html = (text: string, mentions: string[] = []) =>
  renderToStaticMarkup(<MemoryRouter>{renderMarkup(text, { mentions, people, meId: "meera" })}</MemoryRouter>);

describe("message formatting", () => {
  it("renders bold, italic, code and links", () => {
    const h = html("**big** and *small* with `x = 1` see https://cricsynthesis.in.");
    expect(h).toContain("<strong>big</strong>");
    expect(h).toContain("<em>small</em>");
    expect(h).toContain("<code>x = 1</code>");
    expect(h).toContain('href="https://cricsynthesis.in"');
    expect(h).not.toContain('cricsynthesis.in."');
  });
  it("renders code blocks, lists and quotes", () => {
    const h = html("Steps:\n```\nnpm run build\n```\n- one\n- two\n> quoted");
    expect(h).toContain("<pre><code>npm run build</code></pre>");
    expect(h).toContain("<ul><li>one</li><li>two</li></ul>");
    expect(h).toContain("<blockquote>quoted</blockquote>");
  });
  it("never injects HTML", () => {
    const h = html("<img src=x onerror=alert(1)> **<b>hi</b>**");
    expect(h).not.toContain("<img");
    expect(h).toContain("&lt;img");
  });
  it("keeps mentions as chips inside formatting", () => {
    expect(html("**thanks @Meera Shah**", ["meera"])).toMatch(/<strong>thanks <a[^>]*class="mention me"[^>]*>@Meera Shah<\/a><\/strong>/);
  });
  it("strips marks for previews", () => {
    expect(plain("**Big** `code`\n> quote")).toBe("Big code quote");
  });
});

describe("@channel and @here", () => {
  it("finds them and counts them as mentioning everyone", () => {
    expect(findMentions("@here standup in 5", people)).toEqual(["@here"]);
    expect(findMentions("email@channel.com", people)).toEqual([]);
    expect(mentionsMe({ mentions: ["@channel"] }, "anyone")).toBe(true);
  });
});

describe("chat depth in the local backend", () => {
  let b: Backend;
  beforeEach(async () => { b = createLocalBackend(null); await b.signIn("meera"); });

  it("opens group DMs and reuses them", async () => {
    const g = await b.openDm(["rohan", "neha"]);
    expect(g.memberIds.sort()).toEqual(["meera", "neha", "rohan"]);
    expect((await b.openDm(["neha", "rohan"])).id).toBe(g.id);
  });

  it("pins, saves and reminds", async () => {
    const m = await b.sendMessage({ channelId: "c-general", text: "hi", mentions: [] });
    expect((await b.pinMessage(m.id, true)).pinnedBy).toBe("meera");
    expect(await b.toggleSaved(m.id)).toEqual([m.id]);
    const r = await b.addReminder(m.id, new Date(Date.now() + 60_000).toISOString());
    await b.completeReminder(r.id);
    expect((await b.load()).reminders.find((x) => x.id === r.id)?.done).toBe(true);
  });

  it("runs polls: one vote each unless multiple choice, closed by the author", async () => {
    const p = await b.createPoll("c-general", { question: "Lunch?", options: ["Dosa", "Biryani"] });
    await b.votePoll(p.id, 0);
    const v = await b.votePoll(p.id, 1);
    expect(v.poll!.options.map((o) => o.votes)).toEqual([[], ["meera"]]);
    await expect(b.createPoll("c-general", { question: "x", options: ["a", "A"] })).rejects.toThrow(/different/);
    await b.signIn("rohan");
    await expect(b.closePoll(p.id)).rejects.toThrow();
    await b.signIn("meera");
    await b.closePoll(p.id);
    await expect(b.votePoll(p.id, 0)).rejects.toThrow(/closed/);
  });

  it("delivers scheduled messages when due", async () => {
    const s = await b.scheduleMessage({ channelId: "c-general", text: "later", mentions: [], sendAt: new Date(Date.now() + 50).toISOString() });
    expect(await b.deliverScheduled()).toHaveLength(0);
    await new Promise((r) => setTimeout(r, 80));
    const sent = await b.deliverScheduled();
    expect(sent.map((x) => x.text)).toEqual(["later"]);
    expect((await b.load()).scheduled.some((x) => x.id === s.id)).toBe(false);
  });

  it("lets the creator archive a channel, which makes it read-only", async () => {
    await b.signIn("vikram");
    await b.updateChannel("c-eng", { archived: true });
    await expect(b.sendMessage({ channelId: "c-eng", text: "x", mentions: [] })).rejects.toThrow(/archived/);
    await b.signIn("rohan");
    await expect(b.updateChannel("c-eng", { archived: false })).rejects.toThrow(/creator/);
  });

  it("keeps everyone in #general", async () => {
    await expect(b.leaveChannel("c-general")).rejects.toThrow();
    await b.leaveChannel("c-data");
    expect((await b.load()).channels.find((c) => c.id === "c-data")!.memberIds).not.toContain("meera");
  });

  it("sets and clears do not disturb", async () => {
    expect((await b.setDnd(new Date(Date.now() + 3600_000).toISOString())).dndUntil).toBeTruthy();
    expect((await b.setDnd(null)).dndUntil).toBeUndefined();
  });
});
