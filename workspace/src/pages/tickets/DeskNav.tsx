import { NavLink } from "react-router-dom";
import { useMe } from "../../data/store";
import { can } from "../../lib/permissions";

/** Sections of the service desk: the queue, help articles, reports and (for managers) request forms. */
export function DeskNav() {
  const me = useMe()!;
  const manager = can(me, "tickets.manage");
  const items = [
    { to: "/tickets", label: "Queue", end: true },
    { to: "/tickets/help", label: "Help articles" },
    ...(manager ? [{ to: "/tickets/reports", label: "Reports" }, { to: "/tickets/forms", label: "Request forms" }] : []),
  ];
  return (
    <nav className="desk-nav" aria-label="Service desk">
      {items.map((i) => (
        <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => (isActive ? "on" : "")}>
          {i.label}
        </NavLink>
      ))}
    </nav>
  );
}
