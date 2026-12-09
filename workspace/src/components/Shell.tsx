import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useData } from "../data/store";
import type { Person } from "../data/types";
import { chatBadge, unreadSummary } from "../lib/chat";
import { myUrgentTickets } from "../lib/tickets";
import { canDecide } from "../lib/leave";
import { can } from "../lib/permissions";
import { Icon } from "./Icon";
import { Lockup } from "./Lockup";
import { NAV, type NavItem } from "./nav";
import { ProfileMenu } from "./ProfileMenu";
import { NotificationsButton } from "./Notifications";
import { SearchPalette } from "./SearchPalette";

function visible(me: Person): NavItem[] {
  return NAV.filter((n) => !n.needs || can(me, n.needs));
}

export function Shell({ me }: { me: Person }) {
  const items = visible(me);
  const data = useData();
  const badges: Record<string, number> = { "/chat": chatBadge(unreadSummary(data, me)), "/tickets": myUrgentTickets(data.tickets, me.id),
    "/leave": data.leave.filter((r) => r.status === "pending" && canDecide(me, data.people.find((p) => p.id === r.personId)!)).length,
  };
  const badge = (to: string) => (badges[to] ? <span className="badge" aria-label={`${badges[to]} new`}>{badges[to]}</span> : null);
  const [more, setMore] = useState(false);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearching(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const loc = useLocation();
  useEffect(() => setMore(false), [loc.pathname]);

  const groups = ["Work", "People", "Company"] as const;
  const tabs = items.filter((n) => n.tab);
  const rest = items.filter((n) => !n.tab);
  const inRest = rest.some((n) => loc.pathname.startsWith(n.to));

  return (
    <div className="shell">
      <a href="#main" className="sr-only">
        Skip to content
      </a>
      <aside className="side" aria-label="Workspace">
        <Lockup />
        <nav className="nav" aria-label="Main">
          {groups.map((g) => {
            const list = items.filter((n) => n.group === g);
            if (!list.length) return null;
            return (
              <div key={g}>
                <div className="nav-group">{g}</div>
                {list.map((n) => (
                  <NavLink key={n.to} to={n.to} end={n.to === "/"}>
                    <Icon name={n.icon} /> {n.label}
                    {badge(n.to)}
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="side-foot">
          <ProfileMenu me={me} />
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <Lockup />
          <span className="spacer" />
          <button className="search-btn" aria-label="Search the Workspace (Ctrl K)" onClick={() => setSearching(true)}>
            <Icon name="search" size={18} />
            <span className="label">Search people, chats, tickets</span>
            <kbd>Ctrl K</kbd>
          </button>
          <NotificationsButton />
          <span className="phone-only">
            <ProfileMenu me={me} compact />
          </span>
        </header>
        <main id="main" className="content" tabIndex={-1}>
          <Outlet />
        </main>
      </div>

      <nav className="tabbar" aria-label="Main">
        {tabs.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === "/"}>
            <Icon name={n.icon} size={22} />
            {n.label}
            {badge(n.to)}
          </NavLink>
        ))}
        <button aria-expanded={more || inRest} aria-haspopup="dialog" onClick={() => setMore(true)}>
          <Icon name="more" size={22} />
          More
          {rest.reduce((n, r) => n + (badges[r.to] ?? 0), 0) > 0 && <span className="badge">{rest.reduce((n, r) => n + (badges[r.to] ?? 0), 0)}</span>}
        </button>
      </nav>

      {searching && <SearchPalette onClose={() => setSearching(false)} />}

      {more && (
        <>
          <div className="scrim" onClick={() => setMore(false)} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label="More">
            <div className="grab" />
            <nav className="nav" aria-label="More">
              {rest.map((n) => (
                <NavLink key={n.to} to={n.to}>
                  <Icon name={n.icon} /> {n.label}
                  {badge(n.to)}
                </NavLink>
              ))}
            </nav>
          </div>
        </>
      )}
    </div>
  );
}
