import { beforeEach, describe, expect, it } from "vitest";
import type { Backend } from "../src/data/backend";
import { createLocalBackend } from "../src/data/local";
import { balances, todayISO } from "../src/lib/leave";

let b: Backend;
beforeEach(async () => { b = createLocalBackend(null); await b.signIn("arjun"); });

describe("roles", () => {
  it("lets admins change roles and logs it", async () => {
    const p = await b.setRoles("rohan", ["employee", "manager"]);
    expect(p.roles).toEqual(["employee", "manager"]);
    expect((await b.load()).audit[0]).toMatchObject({ actorId: "arjun", action: "Changed roles" });
  });
  it("never leaves the Workspace without an admin", async () => {
    await expect(b.setRoles("arjun", ["manager"])).rejects.toThrow(/own admin/);
    await b.setRoles("vikram", ["manager"]); // Arjun is now the only admin
    await b.signIn("vikram");
    await expect(b.setRoles("arjun", ["manager"])).rejects.toThrow(/admins can/);
  });
  it("refuses non-admins", async () => {
    await b.signIn("meera");
    await expect(b.setRoles("rohan", ["admin"])).rejects.toThrow(/admins/);
  });
  it("falls back to employee when every role is removed", async () => {
    expect((await b.setRoles("rohan", [])).roles).toEqual(["employee"]);
  });
});

describe("deactivation", () => {
  it("blocks sign-in and returns open tickets to the queue", async () => {
    await b.setActive("priya", false);
    const d = await b.load();
    expect(d.tickets.filter((t) => t.assigneeId === "priya" && ["new", "open", "pending", "on-hold"].includes(t.status))).toHaveLength(0);
    await expect(b.signIn("priya")).rejects.toThrow(/deactivated/);
    await b.setActive("priya", true);
    await expect(b.signIn("priya")).resolves.toBeTruthy();
  });
  it("can't deactivate yourself", async () => {
    await expect(b.setActive("arjun", false)).rejects.toThrow(/own account/);
  });
});

describe("adding people", () => {
  it("adds a person with chat channels and an onboarding checklist", async () => {
    await b.signIn("meera");
    const p = await b.invitePerson({ name: "Asha Kumar", email: "Asha@CricSynthesis.in", title: "Data analyst", teamId: "data", managerId: "ananya", roles: ["employee"], location: "", joined: todayISO() });
    expect(p.id).toBe("asha");
    expect(p.location).toBe("Remote");
    const d = await b.load();
    expect(d.channels.find((c) => c.name === "general")!.memberIds).toContain("asha");
    expect(d.onboarding.filter((t) => t.personId === "asha").length).toBe(7);
    await expect(b.invitePerson({ name: "Dup", email: "asha@cricsynthesis.in", title: "x", teamId: "data", roles: [], location: "", joined: todayISO() })).rejects.toThrow(/already/);
  });
  it("only admins can hand out extra roles", async () => {
    await b.signIn("meera");
    await expect(b.invitePerson({ name: "Big Boss", email: "boss@cricsynthesis.in", title: "x", teamId: "lead", roles: ["admin"], location: "", joined: todayISO() })).rejects.toThrow(/admins/);
  });
  it("refuses employees", async () => {
    await b.signIn("rohan");
    await expect(b.invitePerson({ name: "X Y", email: "xy@cricsynthesis.in", title: "x", teamId: "data", roles: [], location: "", joined: todayISO() })).rejects.toThrow();
  });
});

describe("settings", () => {
  it("new allowances change balances and leave checks", async () => {
    const d = await b.load();
    await b.saveSettings({ ...d.settings, allowance: { ...d.settings.allowance, casual: 15 } });
    const s = (await b.load()).settings;
    expect(balances([], "x", 2027, s.allowance).find((x) => x.type === "casual")!.allowance).toBe(15);
  });
  it("HR can change allowances but not ticket targets", async () => {
    await b.signIn("meera");
    const d = await b.load();
    await expect(b.saveSettings({ ...d.settings, allowance: { ...d.settings.allowance, sick: 10 } })).resolves.toBeTruthy();
    await expect(b.saveSettings({ ...d.settings, sla: { ...d.settings.sla, P1: { firstResponse: 30, resolve: 120, clock: "24x7" } } })).rejects.toThrow(/admins/);
  });
  it("rejects nonsense values", async () => {
    const d = await b.load();
    await expect(b.saveSettings({ ...d.settings, allowance: { ...d.settings.allowance, casual: -1 } })).rejects.toThrow();
    await expect(b.saveSettings({ ...d.settings, sla: { ...d.settings.sla, P1: { firstResponse: 120, resolve: 60, clock: "24x7" } } })).rejects.toThrow();
  });
  it("new tickets use the new targets", async () => {
    const d = await b.load();
    await b.saveSettings({ ...d.settings, sla: { ...d.settings.sla, P3: { firstResponse: 30, resolve: 90, clock: "24x7" } } });
    const t = await b.createTicket({ subject: "s", body: "b", queue: "it", priority: "P3" });
    expect(Date.parse(t.firstResponseDue) - Date.parse(t.createdAt)).toBe(30 * 60_000);
  });
});

describe("teams and holidays", () => {
  it("creates and renames teams with unique names", async () => {
    const t = await b.saveTeam({ name: "Partnerships", leadId: "sneha" });
    expect((await b.saveTeam({ id: t.id, name: "Partners", leadId: "sneha" })).name).toBe("Partners");
    await expect(b.saveTeam({ name: "growth", leadId: "sneha" })).rejects.toThrow(/exists/);
  });
  it("adds and removes holidays without duplicates", async () => {
    const list = await b.addHoliday({ date: "2027-11-08", name: "Diwali (sample)" });
    expect(list.some((h) => h.date === "2027-11-08")).toBe(true);
    await expect(b.addHoliday({ date: "2027-11-08", name: "Again" })).rejects.toThrow(/already/);
    expect((await b.removeHoliday("2027-11-08")).some((h) => h.date === "2027-11-08")).toBe(false);
  });
});
