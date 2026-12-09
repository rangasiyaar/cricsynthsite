import { beforeEach, describe, expect, it } from "vitest";
import type { Backend } from "../src/data/backend";
import { createLocalBackend } from "../src/data/local";
import type { LeaveRequest } from "../src/data/types";
import { balances, canDecide, leaveError, monthGrid, rangeLabel, todayISO, workingDays, addDays, isWeekend } from "../src/lib/leave";

const H = [{ date: "2027-01-26", name: "Republic Day" }];
const lr = (x: Partial<LeaveRequest>): LeaveRequest => ({ id: "x", personId: "p", type: "casual", from: "2027-01-04", to: "2027-01-04", days: 1, reason: "", status: "approved", createdAt: "", ...x });

describe("working days", () => {
  it("skips weekends and holidays", () => {
    expect(workingDays("2027-01-22", "2027-01-27", H)).toBe(3); // Fri, Mon, (Tue holiday), Wed
    expect(workingDays("2027-01-23", "2027-01-24", H)).toBe(0); // weekend
    expect(workingDays("2027-01-25", "2027-01-25", H, "morning")).toBe(0.5);
    expect(workingDays("2027-01-26", "2027-01-26", H, "morning")).toBe(0);
  });
  it("works out today in India time", () => {
    expect(todayISO(new Date("2026-12-09T20:00:00Z"))).toBe("2026-12-10");
  });
});

describe("balances", () => {
  it("counts approved as taken and pending as held", () => {
    const b = balances([lr({ days: 2 }), lr({ days: 1, status: "pending" }), lr({ days: 5, status: "declined" }), lr({ days: 3, from: "2026-12-01", to: "2026-12-03" })], "p", 2027);
    expect(b.find((x) => x.type === "casual")).toEqual({ type: "casual", allowance: 12, taken: 2, pending: 1, left: 9 });
  });
});

describe("leave rules", () => {
  const ctx = { requests: [lr({ from: "2027-01-04", to: "2027-01-06", days: 3 })], holidays: H, today: "2027-01-01" };
  it("accepts a normal request", () => {
    expect(leaveError({ personId: "p", type: "casual", from: "2027-01-11", to: "2027-01-12" }, ctx)).toBeNull();
  });
  it("catches common mistakes", () => {
    expect(leaveError({ personId: "p", type: "casual", from: "2027-01-12", to: "2027-01-11" }, ctx)).toMatch(/before/);
    expect(leaveError({ personId: "p", type: "casual", from: "2027-01-05", to: "2027-01-07" }, ctx)).toMatch(/already/);
    expect(leaveError({ personId: "p", type: "casual", from: "2027-01-09", to: "2027-01-10" }, ctx)).toMatch(/weekends/);
    expect(leaveError({ personId: "p", type: "casual", from: "2027-01-11", to: "2027-01-12", half: "morning" }, ctx)).toMatch(/single/);
    expect(leaveError({ personId: "p", type: "casual", from: "2026-11-01", to: "2026-11-02" }, ctx)).toMatch(/30 days/);
    expect(leaveError({ personId: "p", type: "casual", from: "2027-02-01", to: "2027-02-26" }, ctx)).toMatch(/left/);
    expect(leaveError({ personId: "p", type: "unpaid", from: "2027-02-01", to: "2027-02-26" }, ctx)).toBeNull();
  });
  it("lets managers and HR decide, never the requester", () => {
    expect(canDecide({ id: "m", roles: ["manager"] }, { id: "p", managerId: "m" })).toBe(true);
    expect(canDecide({ id: "x", roles: ["manager"] }, { id: "p", managerId: "m" })).toBe(false);
    expect(canDecide({ id: "h", roles: ["hr"] }, { id: "p", managerId: "m" })).toBe(true);
    expect(canDecide({ id: "h", roles: ["hr"] }, { id: "h", managerId: "m" })).toBe(false);
  });
  it("labels ranges", () => {
    expect(rangeLabel({ from: "2026-12-14", to: "2026-12-16" })).toBe("14 to 16 Dec");
    expect(rangeLabel({ from: "2026-12-30", to: "2027-01-02" })).toBe("30 Dec to 2 Jan");
    expect(rangeLabel({ from: "2026-12-14", to: "2026-12-14", half: "morning" })).toBe("14 Dec, morning");
  });
  it("builds Monday-first month grids", () => {
    const g = monthGrid(2026, 12); // 1 Dec 2026 is a Tuesday
    expect(g[0]).toEqual([null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
    expect(g.flat().filter(Boolean)).toHaveLength(31);
  });
});

describe("leave and profiles in the local backend", () => {
  let b: Backend;
  const nextMonday = () => { let d = addDays(todayISO(), 14); while (isWeekend(d) || new Date(d + "T00:00:00Z").getUTCDay() !== 1) d = addDays(d, 1); return d; };
  beforeEach(async () => { b = createLocalBackend(null); await b.signIn("rohan"); });

  it("applies, and the manager approves", async () => {
    const mon = nextMonday();
    const r = await b.applyLeave({ type: "casual", from: mon, to: addDays(mon, 1), reason: "Wedding" });
    expect(r.days).toBe(2);
    await expect(b.decideLeave(r.id, "approved")).rejects.toThrow(/can't/);
    await b.signIn("ananya");
    expect((await b.decideLeave(r.id, "approved")).approverId).toBe("ananya");
    await expect(b.decideLeave(r.id, "declined", "no")).rejects.toThrow(/already/);
  });

  it("needs a note to decline", async () => {
    const d = await b.load();
    const pending = d.leave.find((r) => r.personId === "rohan" && r.status === "pending")!;
    await b.signIn("ananya");
    await expect(b.decideLeave(pending.id, "declined")).rejects.toThrow(/note/);
    expect((await b.decideLeave(pending.id, "declined", "Release week")).decisionNote).toBe("Release week");
  });

  it("cancels your own pending leave only", async () => {
    const d = await b.load();
    const mine = d.leave.find((r) => r.personId === "rohan" && r.status === "pending")!;
    const other = d.leave.find((r) => r.personId === "zoya")!;
    await expect(b.cancelLeave(other.id)).rejects.toThrow(/own/);
    expect((await b.cancelLeave(mine.id)).status).toBe("cancelled");
  });

  it("lets people edit their own contact details but not their title", async () => {
    expect((await b.updatePerson("rohan", { phone: "+91 98000 00000" })).phone).toBe("+91 98000 00000");
    await expect(b.updatePerson("rohan", { title: "CTO" })).rejects.toThrow(/HR/);
    await expect(b.updatePerson("neha", { phone: "1" })).rejects.toThrow(/own/);
  });

  it("lets HR change reporting lines but not into a loop", async () => {
    await b.signIn("meera");
    expect((await b.updatePerson("rohan", { managerId: "vikram", teamId: "eng" })).teamId).toBe("eng");
    await expect(b.updatePerson("arjun", { managerId: "rohan" })).rejects.toThrow(/loop/);
  });

  it("onboarding tasks are ticked by their owner, the manager or HR", async () => {
    const d = await b.load();
    const task = d.onboarding.find((t) => t.ownerId === "rahul" && !t.doneAt)!;
    await expect(b.setOnboardingDone(task.id, true)).rejects.toThrow();
    await b.signIn("rahul");
    expect((await b.setOnboardingDone(task.id, true)).doneAt).toBeTruthy();
  });
});
