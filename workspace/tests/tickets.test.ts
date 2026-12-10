import { beforeEach, describe, expect, it } from "vitest";
import type { Backend } from "../src/data/backend";
import { createLocalBackend } from "../src/data/local";
import type { Ticket } from "../src/data/types";
import { DEFAULT_CONTEXT, dueDates, duration, inView, matchesSearch, myUrgentTickets, resumeAfterPause, slaView, sortTickets, type SlaContext } from "../src/lib/tickets";

/** Round-the-clock targets, so these tests don't depend on working hours. */
const ctx24: SlaContext = {
  ...DEFAULT_CONTEXT,
  sla: {
    P1: { firstResponse: 60, resolve: 240, clock: "24x7" },
    P2: { firstResponse: 240, resolve: 1440, clock: "24x7" },
    P3: { firstResponse: 480, resolve: 4320, clock: "24x7" },
    P4: { firstResponse: 1440, resolve: 7200, clock: "24x7" },
  },
};

const base = (x: Partial<Ticket>): Ticket => ({
  id: "T-1", subject: "s", requester: { name: "A", email: "a@x.example" }, queue: "support", priority: "P2", status: "open",
  tags: [], source: "email", createdAt: "2026-12-09T00:00:00Z", updatedAt: "2026-12-09T00:00:00Z",
  ...dueDates("2026-12-09T00:00:00Z", x.priority ?? "P2", ctx24), events: [], ...x,
});

describe("SLA clock", () => {
  it("sets due dates from the priority", () => {
    expect(dueDates("2026-12-09T00:00:00Z", "P1")).toEqual({ firstResponseDue: "2026-12-09T01:00:00.000Z", resolveDue: "2026-12-09T04:00:00.000Z" });
  });
  it("tracks first response until someone replies, then resolution", () => {
    const now = new Date("2026-12-09T03:00:00Z");
    expect(slaView(base({}), now)).toMatchObject({ target: "first response", minutesLeft: 60, tone: "warn", label: "Reply due in 1 h" });
    expect(slaView(base({ firstRespondedAt: "2026-12-09T00:30:00Z" }), now)).toMatchObject({ target: "resolution", breached: false, tone: "good" });
  });
  it("marks overdue tickets", () => {
    const v = slaView(base({}), new Date("2026-12-09T05:30:00Z"));
    expect(v.breached).toBe(true);
    expect(v.label).toBe("Reply overdue by 1 h 30 min");
  });
  it("pauses while waiting on the customer and pushes the target back", () => {
    const t = base({ status: "pending", pausedAt: "2026-12-09T02:00:00Z", firstRespondedAt: "2026-12-09T00:10:00Z" });
    expect(slaView(t, new Date("2026-12-10T12:00:00Z")).paused).toBe(true);
    expect(resumeAfterPause(t, "2026-12-09T05:00:00Z", ctx24)).toBe("2026-12-10T03:00:00.000Z");
  });
  it("has no clock once resolved", () => {
    expect(slaView(base({ status: "resolved" })).target).toBe("none");
  });
  it("formats durations", () => {
    expect(duration(45)).toBe("45 min");
    expect(duration(-90)).toBe("1 h 30 min");
    expect(duration(60 * 30)).toBe("30 h");
    expect(duration(60 * 24 * 3)).toBe("3 days");
  });
});

describe("views and sorting", () => {
  const now = new Date("2026-12-09T03:00:00Z");
  const a = base({ id: "A", assigneeId: "me" });
  const b = base({ id: "B", priority: "P1" });
  const c = base({ id: "C", status: "resolved", assigneeId: "me" });
  it("filters views", () => {
    expect([a, b, c].filter((t) => inView(t, "mine", "me", now)).map((t) => t.id)).toEqual(["A"]);
    expect([a, b, c].filter((t) => inView(t, "unassigned", "me", now)).map((t) => t.id)).toEqual(["B"]);
    expect([a, b, c].filter((t) => inView(t, "overdue", "me", now)).map((t) => t.id)).toEqual(["B"]);
    expect([a, b, c].filter((t) => inView(t, "done", "me", now)).map((t) => t.id)).toEqual(["C"]);
  });
  it("puts overdue and soonest due first, closed last", () => {
    expect(sortTickets([c, a, b], now).map((t) => t.id)).toEqual(["B", "A", "C"]);
  });
  it("counts my urgent tickets", () => {
    expect(myUrgentTickets([a, b, c], "me", now)).toBe(1);
  });
  it("searches id, subject, customer and tags", () => {
    const t = base({ id: "T-1042", subject: "API key broken", requester: { name: "Nikhil", email: "n@fp.example", company: "Fantasy Pundit" }, tags: ["billing"] });
    expect(matchesSearch(t, "1042")).toBe(true);
    expect(matchesSearch(t, "pundit key")).toBe(true);
    expect(matchesSearch(t, "billing")).toBe(true);
    expect(matchesSearch(t, "refund")).toBe(false);
  });
});

describe("tickets in the local backend", () => {
  let b: Backend;
  beforeEach(async () => {
    b = createLocalBackend(null);
    await b.signIn("priya");
  });

  it("creates internal tickets with sequential ids", async () => {
    const t = await b.createTicket({ subject: "Need a monitor", body: "Mine flickers", queue: "it", priority: "P3" });
    expect(t.id).toBe("T-1051");
    expect(t.requester.personId).toBe("priya");
    expect(t.status).toBe("new");
    expect((await b.createTicket({ subject: "x", body: "y", queue: "it", priority: "P4" })).id).toBe("T-1052");
  });

  it("a first reply stamps the response, takes ownership and opens the ticket", async () => {
    const t = await b.addTicketMessage("T-1047", { kind: "reply", text: "Looking now" });
    expect(t.firstRespondedAt).toBeTruthy();
    expect(t.assigneeId).toBe("priya");
    expect(t.status).toBe("open");
  });

  it("notes don't count as a response", async () => {
    const t = await b.addTicketMessage("T-1046", { kind: "note", text: "Sales lead?" });
    expect(t.firstRespondedAt).toBeUndefined();
  });

  it("pauses and resumes the clock around waiting on the customer", async () => {
    const t1 = await b.updateTicket("T-1042", { status: "pending" });
    expect(t1.pausedAt).toBeTruthy();
    const t2 = await b.simulateCustomerReply("T-1042", "Here are the details");
    expect(t2.status).toBe("open");
    expect(t2.pausedAt).toBeUndefined();
    expect(t2.resolveDue >= t1.resolveDue).toBe(true);
  });

  it("reopens a resolved ticket when the customer writes back", async () => {
    const t = await b.simulateCustomerReply("T-1039", "Still broken");
    expect(t.status).toBe("open");
    expect(t.resolvedAt).toBeUndefined();
  });

  it("lets anyone take a ticket but only managers assign to others", async () => {
    expect((await b.updateTicket("T-1046", { assigneeId: "priya" })).assigneeId).toBe("priya");
    await expect(b.updateTicket("T-1046", { assigneeId: "farhan" })).rejects.toThrow(/managers/);
    await b.signIn("meera");
    expect((await b.updateTicket("T-1046", { assigneeId: "farhan" })).assigneeId).toBe("farhan");
  });

  it("logs changes in the history and recomputes due dates on priority change", async () => {
    await b.signIn("meera");
    const before = (await b.load()).tickets.find((t) => t.id === "T-1046")!;
    const t = await b.updateTicket("T-1046", { priority: "P1", queue: "billing", tags: ["Sales", " sales ", ""] });
    expect(t.resolveDue < before.resolveDue).toBe(true);
    expect(t.tags).toEqual(["sales"]);
    expect(t.events.slice(-2).map((e) => e.kind)).toEqual(["priority", "queue"]);
  });

  it("refuses empty messages", async () => {
    await expect(b.addTicketMessage("T-1042", { kind: "reply", text: "  " })).rejects.toThrow();
  });
});
