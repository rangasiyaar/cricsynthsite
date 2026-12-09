import { describe, expect, it } from "vitest";
import { createLocalBackend } from "../src/data/local";
import { people } from "../src/data/seed";

class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

describe("local backend", () => {
  it("starts from the seed, signed out", async () => {
    const s = await createLocalBackend(new MemoryStorage()).load();
    expect(s.session).toBeNull();
    expect(s.people).toHaveLength(people.length);
  });

  it("keeps the session and edits across reloads", async () => {
    const store = new MemoryStorage();
    const a = createLocalBackend(store);
    await a.signIn("meera");
    await a.updatePerson("meera", { presence: "away", status: "At lunch" });
    const s = await createLocalBackend(store).load();
    expect(s.session?.personId).toBe("meera");
    expect(s.people.find((p) => p.id === "meera")?.status).toBe("At lunch");
  });

  it("refuses unknown accounts", async () => {
    await expect(createLocalBackend(new MemoryStorage()).signIn("nobody")).rejects.toThrow();
  });

  it("works without storage", async () => {
    const b = createLocalBackend(null);
    await b.signIn("rohan");
    expect((await b.load()).session?.personId).toBe("rohan");
  });

  it("resets to the seed", async () => {
    const b = createLocalBackend(new MemoryStorage());
    await b.signIn("meera");
    const s = await b.reset();
    expect(s.session).toBeNull();
  });

  it("returns copies, so screens can't change stored data by accident", async () => {
    const b = createLocalBackend(new MemoryStorage());
    const s = await b.load();
    s.people[0].name = "Changed";
    expect((await b.load()).people[0].name).not.toBe("Changed");
  });
});

describe("seed data", () => {
  it("has unique ids and valid managers", () => {
    const ids = new Set(people.map((p) => p.id));
    expect(ids.size).toBe(people.length);
    for (const p of people) if (p.managerId) expect(ids.has(p.managerId)).toBe(true);
  });
});
