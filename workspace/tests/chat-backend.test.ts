import { beforeEach, describe, expect, it } from "vitest";
import type { Backend } from "../src/data/backend";
import { createLocalBackend } from "../src/data/local";

let b: Backend;
beforeEach(async () => {
  b = createLocalBackend(null);
  await b.signIn("meera");
});

describe("chat in the local backend", () => {
  it("sends, edits, reacts and deletes", async () => {
    const m = await b.sendMessage({ channelId: "c-general", text: "  hello  ", mentions: ["rohan", "nobody"] });
    expect(m.text).toBe("hello");
    expect(m.mentions).toEqual(["rohan"]);
    expect((await b.editMessage(m.id, "hello all")).editedAt).toBeTruthy();
    expect((await b.toggleReaction(m.id, "👍")).reactions["👍"]).toEqual(["meera"]);
    expect((await b.toggleReaction(m.id, "👍")).reactions["👍"]).toBeUndefined();
    await b.deleteMessage(m.id);
    expect((await b.load()).messages.some((x) => x.id === m.id)).toBe(false);
  });

  it("marks your own message as read", async () => {
    const m = await b.sendMessage({ channelId: "c-general", text: "hi", mentions: [] });
    expect((await b.load()).reads.meera["c-general"]).toBe(m.at);
  });

  it("refuses empty messages, other people's edits and non-members", async () => {
    await expect(b.sendMessage({ channelId: "c-general", text: "   ", mentions: [] })).rejects.toThrow(/empty/);
    const d = await b.load();
    const theirs = d.messages.find((x) => x.authorId === "arjun")!;
    await expect(b.editMessage(theirs.id, "x")).rejects.toThrow();
    await expect(b.sendMessage({ channelId: "c-growth", text: "hi", mentions: [] })).rejects.toThrow(/Join/);
  });

  it("deletes thread replies with their parent", async () => {
    const root = await b.sendMessage({ channelId: "c-general", text: "root", mentions: [] });
    await b.sendMessage({ channelId: "c-general", text: "reply", threadOf: root.id, mentions: [] });
    await b.deleteMessage(root.id);
    expect((await b.load()).messages.some((x) => x.threadOf === root.id)).toBe(false);
  });

  it("reuses an existing direct message", async () => {
    const a = await b.openDm("rohan");
    expect(a.id).toBe("d-meera-rohan");
    const c = await b.openDm("neha");
    expect((await b.openDm("neha")).id).toBe(c.id);
  });

  it("creates channels with valid unique names", async () => {
    const c = await b.createChannel({ name: "Match-Day", memberIds: ["rohan"] });
    expect(c.name).toBe("match-day");
    expect(c.memberIds).toEqual(["meera", "rohan"]);
    await expect(b.createChannel({ name: "general", memberIds: [] })).rejects.toThrow(/already/);
  });

  it("keeps private channels private", async () => {
    await b.signIn("rohan");
    await expect(b.joinChannel("c-leads")).rejects.toThrow(/private/);
    expect((await b.joinChannel("c-growth")).memberIds).toContain("rohan");
  });

  it("lets HR post announcements but not employees", async () => {
    const a = await b.postAnnouncement({ title: "Hi", body: "Body", audience: "all" });
    expect(a.readBy.meera).toBeTruthy();
    await b.signIn("rohan");
    await expect(b.postAnnouncement({ title: "Hi", body: "Body", audience: "all" })).rejects.toThrow();
    expect((await b.markAnnouncementRead(a.id)).readBy.rohan).toBeTruthy();
  });
});
