import { beforeEach, describe, expect, it } from "vitest";
import type { Backend } from "../src/data/backend";
import { createLocalBackend } from "../src/data/local";
import { seedSnapshot } from "../src/data/seed";
import type { Ticket } from "../src/data/types";
import { addBusinessMinutes, businessMinutesBetween, DEFAULT_HOURS, hoursError, hoursLabel, isOpenNow } from "../src/lib/hours";
import { deskReport, suggestArticles, ticketsCsv } from "../src/lib/desk";
import { DEFAULT_CONTEXT, dueDates, fillSubject, mergeCandidates, resumeAfterPause, slaView } from "../src/lib/tickets";

const H = DEFAULT_HOURS; // Mon–Fri 09:30–18:30 IST, i.e. 04:00–13:00 UTC

describe("working hours", () => {
  it("adds minutes inside the same working day", () => {
    // Wed 9 Dec 2026, 10:00 IST
    expect(addBusinessMinutes("2026-12-09T04:30:00Z", 120, H, [])).toBe("2026-12-09T06:30:00.000Z");
  });
  it("carries over to the next morning", () => {
    // Wed 17:30 IST + 2 h = 1 h left today, 1 h from Thu 09:30 → Thu 10:30 IST
    expect(addBusinessMinutes("2026-12-09T12:00:00Z", 120, H, [])).toBe("2026-12-10T05:00:00.000Z");
  });
  it("skips the weekend", () => {
    // Fri 11 Dec 18:00 IST + 1 h → Mon 14 Dec 10:00 IST
    expect(addBusinessMinutes("2026-12-11T12:30:00Z", 60, H, [])).toBe("2026-12-14T04:30:00.000Z");
  });
  it("skips holidays and starts the clock at opening when raised overnight", () => {
    // Thu 24 Dec 22:00 IST, Christmas Friday off → starts Mon 28 Dec 09:30, + 30 min
    expect(addBusinessMinutes("2026-12-24T16:30:00Z", 30, H, ["2026-12-25"])).toBe("2026-12-28T04:30:00.000Z");
  });
  it("counts working minutes between two times", () => {
    expect(businessMinutesBetween("2026-12-11T12:00:00Z", "2026-12-14T05:00:00Z", H, [])).toBe(60 + 60);
    expect(businessMinutesBetween("2026-12-14T05:00:00Z", "2026-12-11T12:00:00Z", H, [])).toBe(0);
  });
  it("knows when the desk is open, validates and describes hours", () => {
    expect(isOpenNow("2026-12-09T05:00:00Z", H, [])).toBe(true);
    expect(isOpenNow("2026-12-12T05:00:00Z", H, [])).toBe(false);
    expect(hoursError({ ...H, end: "09:45" })).toMatch(/hour/);
    expect(hoursError({ ...H, days: [] })).toMatch(/day/);
    expect(hoursLabel(H)).toBe("Mon to Fri, 09:30 to 18:30 IST");
  });
});

describe("deadlines on working hours", () => {
  it("P1 runs round the clock, P3 waits for the morning", () => {
    const night = "2026-12-09T17:00:00Z"; // Wed 22:30 IST
    expect(dueDates(night, "P1").firstResponseDue).toBe("2026-12-09T18:00:00.000Z");
    // 8 working hours from Thu 09:30 → Thu 17:30 IST
    expect(dueDates(night, "P3").firstResponseDue).toBe("2026-12-10T12:00:00.000Z");
  });
  it("adds back only working time spent waiting on the customer", () => {
    const t = { priority: "P3" as const, resolveDue: "2026-12-14T06:00:00Z", pausedAt: "2026-12-11T12:00:00Z" };
    // Paused Fri 17:30 IST → Mon 10:30 IST = 2 working hours
    expect(resumeAfterPause(t, "2026-12-14T05:00:00Z", DEFAULT_CONTEXT)).toBe("2026-12-14T08:00:00.000Z");
  });
  it("flags tickets at risk once three quarters of the time has gone", () => {
    const createdAt = "2026-12-09T00:00:00Z";
    const t = { id: "T", subject: "s", requester: { name: "a", email: "a@x" }, queue: "support", priority: "P1", status: "open", tags: [], source: "email", createdAt, updatedAt: createdAt, firstResponseDue: "2026-12-09T04:00:00Z", resolveDue: "2026-12-09T08:00:00Z", events: [] } as Ticket;
    expect(slaView(t, new Date("2026-12-09T02:00:00Z")).atRisk).toBe(false);
    expect(slaView(t, new Date("2026-12-09T03:10:00Z"))).toMatchObject({ atRisk: true, tone: "warn" });
  });
});

describe("articles, subjects and reports", () => {
  const d = seedSnapshot(Date.parse("2026-12-09T08:00:00Z"));
  it("suggests matching published articles and hides staff-only ones from customers", () => {
    const pub = suggestArticles(d.articles, "Our API key returns 401 after we upgraded");
    expect(pub[0].id).toMatch(/api-key|401/);
    expect(pub.every((a) => a.audience === "public" && !a.draft)).toBe(true);
    expect(suggestArticles(d.articles, "rotate customer api key", { internal: true }).some((a) => a.id === "rotate-customer-key")).toBe(true);
    expect(suggestArticles(d.articles, "webhooks")).toEqual([]);
  });
  it("fills form subjects", () => {
    expect(fillSubject("Access to {tool} ({level})", { tool: "GitHub", level: "Edit" })).toBe("Access to GitHub (Edit)");
    expect(fillSubject("Access to {tool}", {})).toBe("Access to …");
  });
  it("reports on the sample month", () => {
    const r = deskReport(d.tickets, d.people, 30, new Date("2026-12-09T08:00:00Z"));
    expect(r.created).toBeGreaterThan(30);
    expect(r.resolved).toBeGreaterThan(30);
    expect(r.daily).toHaveLength(30);
    expect(r.firstReplyMet).toBeGreaterThan(50);
    expect(r.firstReplyMet).toBeLessThan(100);
    expect(r.rating).not.toBeNull();
    expect(r.byAgent.some((a) => a.person.id === "priya")).toBe(true);
  });
  it("leaves customer emails out of the CSV", () => {
    const csv = ticketsCsv(d.tickets, d.people);
    expect(csv.split("\n")[0]).toContain("subject");
    expect(csv).not.toMatch(/@/);
  });
});

describe("desk actions in the local backend", () => {
  let b: Backend;
  beforeEach(async () => {
    b = createLocalBackend(null);
    await b.signIn("priya");
  });

  it("creates tickets from a form and follows your own requests", async () => {
    const t = await b.createTicket({ subject: "Access to GitHub (Edit)", body: "Tool: GitHub", queue: "it", priority: "P3", formId: "access", fields: [{ label: "Tool", value: "GitHub" }, { label: "Why", value: " " }] });
    expect(t.formId).toBe("access");
    expect(t.fields).toEqual([{ label: "Tool", value: "GitHub" }]);
    expect(t.followers).toEqual(["priya"]);
  });

  it("merges a duplicate into an open ticket", async () => {
    const dst = await b.createTicket({ subject: "Key broken", body: "401s", queue: "support", priority: "P2", requester: { name: "A", email: "a@x.example" }, assigneeId: "priya" });
    const src = await b.createTicket({ subject: "Key broken again", body: "still 401", queue: "support", priority: "P2", requester: { name: "A", email: "a@x.example" }, assigneeId: "priya" });
    const d = await b.load();
    expect(mergeCandidates(d.tickets, d.tickets.find((x) => x.id === src.id)!)[0].id).toBe(dst.id);
    const merged = await b.mergeTicket(src.id, dst.id);
    expect(merged.events.some((e) => e.kind === "note" && e.text?.includes("still 401"))).toBe(true);
    const after = (await b.load()).tickets.find((x) => x.id === src.id)!;
    expect(after.mergedInto).toBe(dst.id);
    expect(after.status).toBe("closed");
    await expect(b.addTicketMessage(src.id, { kind: "reply", text: "hi" })).rejects.toThrow(/merged/);
    await expect(b.mergeTicket(dst.id, src.id)).rejects.toThrow(/open ticket/);
  });

  it("only owners and managers can merge", async () => {
    await b.signIn("farhan");
    await expect(b.mergeTicket("T-1042", "T-1047")).rejects.toThrow(/owner or a manager/);
  });

  it("refuses a bulk change if any ticket isn't allowed, and applies it otherwise", async () => {
    await expect(b.bulkUpdateTickets(["T-1047", "T-1042"], { assigneeId: "farhan" })).rejects.toThrow(/managers/);
    const d = await b.load();
    expect(d.tickets.find((t) => t.id === "T-1047")!.assigneeId).not.toBe("farhan");
    const out = await b.bulkUpdateTickets(["T-1042", "T-1047"], { priority: "P1" });
    expect(out.every((t) => t.priority === "P1")).toBe(true);
  });

  it("takes customer ratings only once resolved", async () => {
    await expect(b.rateTicket("T-1042", "good")).rejects.toThrow(/resolved/);
    await b.updateTicket("T-1042", { status: "resolved" });
    const t = await b.rateTicket("T-1042", "bad", "slow");
    expect(t.rating).toMatchObject({ score: "bad", comment: "slow" });
  });

  it("lets support write articles and only managers delete them", async () => {
    const a = await b.saveArticle({ title: "Resetting your dashboard password", body: "Use the Forgot password link on the sign-in page.", tags: ["#Password", "password"], audience: "public", queue: "support" });
    expect(a.id).toBe("resetting-your-dashboard-password");
    expect(a.tags).toEqual(["password"]);
    await expect(b.deleteArticle(a.id)).rejects.toThrow(/managers/);
    await b.signIn("rohan");
    await expect(b.saveArticle({ title: "Something long enough", body: "And a body that is long enough.", tags: [], audience: "public" })).rejects.toThrow(/support/);
  });

  it("validates request forms", async () => {
    await b.signIn("meera");
    await expect(b.saveForm({ name: "Desk", description: "", icon: "x", audience: "staff", queue: "it", priority: "P3", subject: "s", fields: [{ id: "a", label: "Pick", type: "select", options: ["one"] }] })).rejects.toThrow(/two choices/);
    const f = await b.saveForm({ name: "Desk move", description: "", icon: "🪑", audience: "staff", queue: "it", priority: "P4", subject: "Desk move to {where}", fields: [{ id: "where", label: "Where to", type: "text", required: true }] });
    expect(f.id).toBe("desk-move");
  });

  it("only admins change working hours", async () => {
    await b.signIn("meera");
    const d = await b.load();
    await expect(b.saveSettings({ ...d.settings, hours: { ...d.settings.hours, start: "10:00" } })).rejects.toThrow(/admins/);
    await b.signIn("arjun");
    await expect(b.saveSettings({ ...d.settings, hours: { ...d.settings.hours, end: "09:40" } })).rejects.toThrow(/hour/);
    const s = await b.saveSettings({ ...d.settings, hours: { ...d.settings.hours, start: "10:00" } });
    expect(s.hours.start).toBe("10:00");
  });
});
