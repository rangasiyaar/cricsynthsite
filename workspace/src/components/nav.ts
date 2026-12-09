import type { Permission } from "../lib/permissions";

export interface NavItem {
  to: string;
  label: string;
  icon: string;
  group: "Work" | "People" | "Company";
  /** Shown in the phone tab bar; the rest sit under More. */
  tab?: boolean;
  needs?: Permission;
}

export const NAV: NavItem[] = [
  { to: "/", label: "Home", icon: "home", group: "Work", tab: true },
  { to: "/chat", label: "Chat", icon: "chat", group: "Work", tab: true },
  { to: "/tickets", label: "Tickets", icon: "ticket", group: "Work", tab: true },
  { to: "/meet", label: "Meetings", icon: "video", group: "Work" },
  { to: "/people", label: "People", icon: "people", group: "People", tab: true },
  { to: "/leave", label: "Leave", icon: "leave", group: "People" },
  { to: "/admin", label: "Admin", icon: "shield", group: "Company", needs: "admin.area" },
];
