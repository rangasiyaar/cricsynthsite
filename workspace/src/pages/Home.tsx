import { useState } from "react";
import { Link } from "react-router-dom";
import { Avatar } from "../components/Avatar";
import { actions, useData, useMe } from "../data/store";
import type { LeaveRequest } from "../data/types";
import { announcementFor, relative, unreadSummary } from "../lib/chat";
import { greeting, longDate, plural } from "../lib/format";
import { LEAVE_LABEL, addDays, awayOn, canDecide, rangeLabel, todayISO } from "../lib/leave";
import { notifications } from "../lib/notify";
import { isOpen, sortTickets, slaView } from "../lib/tickets";
import { useNow } from "../lib/useNow";
import { PriorityChip, SlaChip } from "./tickets/bits";

export function Home() {
  const d = useData();
  const me = useMe()!;
  const now = useNow();
  const today = todayISO(now);

  const myTickets = sortTickets(d.tickets.filter((t) => t.assigneeId === me.id && isOpen(t)), now);
  const overdue = myTickets.filter((t) => slaView(t, now).breached);
  const teamOverdue = d.tickets.filter((t) => isOpen(t) && slaView(t, now).breached);
  const approvals = d.leave.filter((r) => r.status === "pending" && canDecide(me, d.people.find((p) => p.id === r.personId)!)).sort((a, b) => a.from.localeCompare(b.from));
  const unread = unreadSummary(d, me);
  const away = awayOn(today, d.leave);
  const tasks = d.onboarding.filter((t) => t.ownerId === me.id && !t.doneAt).sort((a, b) => a.due.localeCompare(b.due));
  const pinned = d.announcements.filter((a) => announcementFor(a, me) && (!a.readBy[me.id] || a.pinned)).slice(0, 2);
  const attention = notifications(d, me, now).filter((n) => n.kind === "mention" || n.kind === "dm").slice(0, 4);
  const holidays = d.holidays.filter((h) => h.date >= today && h.date <= addDays(today, 60));
  const online = d.people.filter((p) => p.presence === "online" && p.id !== me.id);
  const needs = approvals.length + overdue.length + unread.mentions + unread.direct + tasks.filter((t) => t.due <= addDays(today, 2)).length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{greeting(now)}, {me.first}</h1>
          <p>
            {longDate(now)} · {needs ? `${plural(needs, "thing")} need${needs === 1 ? "s" : ""} you` : "Nothing needs you right now"}
            {teamOverdue.length > 0 && ` · ${plural(teamOverdue.length, "ticket")} past due across the team`}
          </p>
        </div>
      </div>

      <div className="stats">
        <Link to="/tickets" className="stat card">
          <span className="muted small">My open tickets</span>
          <b className="num">{myTickets.length}</b>
          <span className={`small ${overdue.length ? "err" : "muted"}`}>{overdue.length ? `${overdue.length} past due` : "None past due"}</span>
        </Link>
        <Link to="/chat" className="stat card">
          <span className="muted small">Unread chat</span>
          <b className="num">{unread.messages}</b>
          <span className="muted small">{unread.mentions + unread.direct} for you</span>
        </Link>
        <Link to="/leave?tab=approvals" className="stat card">
          <span className="muted small">Approvals</span>
          <b className="num">{approvals.length}</b>
          <span className="muted small">{approvals.length ? "Leave requests waiting" : "All caught up"}</span>
        </Link>
        <Link to="/leave?tab=calendar" className="stat card">
          <span className="muted small">Away today</span>
          <b className="num">{away.length}</b>
          <span className="muted small clamp-1">{away.length ? away.map((r) => d.people.find((p) => p.id === r.personId)?.first).join(", ") : "Everyone's in"}</span>
        </Link>
      </div>

      <div className="home-cols">
        <div className="grid">
          {approvals.length > 0 && <Approvals list={approvals} />}

          <section className="card">
            <div className="card-head"><h2>My tickets</h2><Link to="/tickets" className="small">All tickets ›</Link></div>
            {myTickets.length === 0 ? <p className="muted">Nothing assigned to you. <Link to="/tickets?view=unassigned">See unassigned</Link></p> : (
              <ul className="plain-list">
                {myTickets.slice(0, 5).map((t) => (
                  <li key={t.id}>
                    <Link to={`/tickets/${t.id}`} className="row-link">
                      <PriorityChip p={t.priority} short />
                      <span className="grow">
                        <span className="strong d-block clamp-1">{t.subject}</span>
                        <span className="muted small">{t.id} · {t.requester.company ?? t.requester.name}</span>
                      </span>
                      <SlaChip t={t} now={now} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {attention.length > 0 && (
            <section className="card">
              <div className="card-head"><h2>Messages for you</h2><Link to="/chat" className="small">Open chat ›</Link></div>
              <ul className="plain-list">
                {attention.map((n) => (
                  <li key={n.id}>
                    <Link to={n.link} className="row-link">
                      <span className="grow">
                        <span className="strong small d-block">{n.title}</span>
                        <span className="muted small clamp-1 d-block">{n.body}</span>
                      </span>
                      <span className="muted small nowrap">{relative(n.at, now)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {tasks.length > 0 && (
            <section className="card">
              <h2>Your onboarding tasks</h2>
              <ul className="plain-list">
                {tasks.slice(0, 4).map((t) => {
                  const joiner = d.people.find((p) => p.id === t.personId);
                  return (
                    <li key={t.id}>
                      <Link to={`/people/${t.personId}`} className="row-link">
                        {joiner && <Avatar person={joiner} size={28} />}
                        <span className="grow">
                          <span className="d-block">{t.title}</span>
                          <span className={`small ${t.due < today ? "err" : "muted"}`}>For {joiner?.first} · due {rangeLabel({ from: t.due, to: t.due })}</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        <div className="grid">
          {pinned.map((a) => {
            const author = d.people.find((p) => p.id === a.authorId);
            return (
              <Link key={a.id} to={`/chat/announcements/${a.id}`} className={`ann-card${a.readBy[me.id] ? "" : " unread"}`}>
                <div className="ann-top">{a.pinned && <span className="chip accent">Pinned</span>}{!a.readBy[me.id] && <span className="chip bad">New</span>}</div>
                <h3>{a.title}</h3>
                <p className="muted clamp-2">{a.body}</p>
                <div className="ann-foot muted small">{author?.name} · {relative(a.at, now)}</div>
              </Link>
            );
          })}

          <section className="card">
            <h2>Today</h2>
            {away.length === 0 ? <p className="muted">Everyone's in today.</p> : (
              <ul className="plain-list">
                {away.map((r) => {
                  const p = d.people.find((x) => x.id === r.personId)!;
                  return (
                    <li key={r.id}>
                      <Link to={`/people/${p.id}`} className="row-link">
                        <Avatar person={p} size={28} />
                        <span className="grow">{p.name}<span className="muted small d-block">{r.half ? `Half day, ${r.half}` : r.to === today ? "On leave today" : `On leave until ${rangeLabel({ from: r.to, to: r.to })}`}</span></span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            {holidays.length > 0 && (
              <p className="muted small" style={{ marginBottom: 0 }}>
                Coming up: {holidays.map((h) => `${h.name}, ${rangeLabel({ from: h.date, to: h.date })}`).join(" · ")}
              </p>
            )}
          </section>

          <section className="card">
            <h2>Online now · {online.length}</h2>
            <div className="avatar-cloud">
              {online.map((p) => (
                <Link key={p.id} to={`/people/${p.id}`} title={`${p.name}, ${p.title}`} aria-label={`${p.name}, online`}>
                  <Avatar person={p} size={40} presence />
                </Link>
              ))}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}

function Approvals({ list }: { list: LeaveRequest[] }) {
  const d = useData();
  const [err, setErr] = useState<string | null>(null);
  return (
    <section className="card">
      <div className="card-head"><h2>Needs your approval</h2><Link to="/leave?tab=approvals" className="small">All approvals ›</Link></div>
      <ul className="plain-list">
        {list.slice(0, 4).map((r) => {
          const p = d.people.find((x) => x.id === r.personId)!;
          return (
            <li key={r.id} className="approve-row">
              <Avatar person={p} size={36} />
              <span className="grow">
                <span className="strong d-block">{p.first}: {LEAVE_LABEL[r.type].toLowerCase()}</span>
                <span className="muted small">{rangeLabel(r)} · {plural(r.days, "day")}{r.reason && ` · ${r.reason}`}</span>
              </span>
              <span className="row-gap">
                <Link to="/leave?tab=approvals" className="btn">Review</Link>
                <button className="btn primary" onClick={async () => { setErr(null); try { await actions.decideLeave(r.id, "approved"); } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't approve"); } }}>Approve</button>
              </span>
            </li>
          );
        })}
      </ul>
      {err && <p className="err small">{err}</p>}
    </section>
  );
}
