import type { Person, Role } from "../data/types";

export type Permission =
  | "admin.view"
  | "leave.approve"
  | "leave.manage-all"
  | "tickets.manage"
  | "people.edit"
  | "announcements.post"
  /** Can open Admin at all (HR and admins). */
  | "admin.area"
  /** Change roles, teams, ticket targets and deactivate accounts. */
  | "admin.manage";

const grants: Record<Role, Permission[]> = {
  employee: [],
  manager: ["leave.approve", "tickets.manage", "announcements.post"],
  hr: ["leave.approve", "leave.manage-all", "people.edit", "announcements.post", "admin.area"],
  admin: ["admin.view", "admin.area", "admin.manage", "people.edit", "announcements.post", "tickets.manage"],
};

export function can(person: Pick<Person, "roles"> | null | undefined, permission: Permission): boolean {
  if (!person) return false;
  return person.roles.some((r) => grants[r].includes(permission));
}

export const ROLE_LABEL: Record<Role, string> = {
  employee: "Employee",
  manager: "Manager",
  hr: "HR",
  admin: "Admin",
};

/** The most senior role, for labels. */
export function primaryRole(person: Pick<Person, "roles">): Role {
  const order: Role[] = ["admin", "hr", "manager", "employee"];
  return order.find((r) => person.roles.includes(r)) ?? "employee";
}
