import { describe, expect, it } from "vitest";
import { greeting, initials, plural } from "../src/lib/format";

describe("format", () => {
  it("makes initials", () => {
    expect(initials("Meera Shah")).toBe("MS");
    expect(initials("Arjun")).toBe("A");
    expect(initials("  Rohan  Vijay Kulkarni ")).toBe("RK");
  });
  it("greets by the hour in India", () => {
    expect(greeting(new Date("2026-12-09T03:00:00Z"))).toBe("Good morning"); // 08:30 IST
    expect(greeting(new Date("2026-12-09T08:00:00Z"))).toBe("Good afternoon"); // 13:30 IST
    expect(greeting(new Date("2026-12-09T14:00:00Z"))).toBe("Good evening"); // 19:30 IST
  });
  it("pluralises", () => {
    expect(plural(1, "day")).toBe("1 day");
    expect(plural(3, "day")).toBe("3 days");
  });
});
