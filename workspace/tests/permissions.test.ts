import { describe, expect, it } from "vitest";
import { can, primaryRole } from "../src/lib/permissions";

describe("permissions", () => {
  it("gives employees no special rights", () => {
    expect(can({ roles: ["employee"] }, "leave.approve")).toBe(false);
    expect(can({ roles: ["employee"] }, "admin.view")).toBe(false);
  });
  it("lets managers and HR approve leave", () => {
    expect(can({ roles: ["manager"] }, "leave.approve")).toBe(true);
    expect(can({ roles: ["hr"] }, "leave.approve")).toBe(true);
  });
  it("keeps the admin area to admins", () => {
    expect(can({ roles: ["hr", "manager"] }, "admin.view")).toBe(false);
    expect(can({ roles: ["admin"] }, "admin.view")).toBe(true);
  });
  it("handles a missing person", () => {
    expect(can(null, "leave.approve")).toBe(false);
  });
  it("picks the most senior role for labels", () => {
    expect(primaryRole({ roles: ["manager", "admin"] })).toBe("admin");
    expect(primaryRole({ roles: ["employee"] })).toBe("employee");
  });
});
