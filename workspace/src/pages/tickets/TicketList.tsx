import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Avatar } from "../../components/Avatar";
import { useData, useMe } from "../../data/store";
import type { Priority, Queue } from "../../data/types";
import { relative } from "../../lib/chat";
import { inView, matchesSearch, QUEUE_LABEL, sortTickets, VIEW_LABEL, type View } from "../../lib/tickets";
import { useNow } from "../../lib/useNow";
import { NewTicket } from "./NewTicket";
import { PriorityChip, SlaChip, StatusChip } from "./bits";

const VIEWS: View[] = ["mine", "unassigned", "open", "overdue", "done", "all"];

export function TicketList() {
  const d = useData();
  const me = useMe()!;
  const now = useNow();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = (params.get("view") as View) || "mine";
  const queue = (params.get("queue") as Queue | null) ?? "";
  const priority = (params.get("priority") as Priority | null) ?? "";
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  const counts = useMemo(() => Object.fromEntries(VIEWS.map((v) => [v, d.tickets.filter((t) => inView(t, v, me.id, now)).length])), [d.tickets, me.id, now]);
  const list = sortTickets(
    d.tickets.filter((t) => inView(t, view, me.id, now) && (!queue || t.queue === queue) && (!priority || t.priority === priority) && matchesSearch(t, q)),
    now,
  );
  const person = (id?: string) => d.people.find((p) => p.id === id);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Tickets</h1>
          <p>
            {counts.open} open · {counts.overdue} overdue · {counts.unassigned} unassigned
          </p>
        </div>
        <button className="btn primary" onClick={() => setCreating(true)}>
          New ticket
        </button>
      </div>

      <div className="tabs" role="tablist" aria-label="Ticket views">
        {VIEWS.map((v) => (
          <button key={v} role="tab" aria-selected={view === v} className={`tab${view === v ? " on" : ""}${v === "overdue" && counts.overdue ? " alert" : ""}`} onClick={() => set("view", v === "mine" ? "" : v)}>
            {VIEW_LABEL[v]} <span className="num">{counts[v]}</span>
          </button>
        ))}
      </div>

      <div className="filters">
        <input className="input" type="search" placeholder="Search by ID, subject, customer or tag" aria-label="Search tickets" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" aria-label="Queue" value={queue} onChange={(e) => set("queue", e.target.value)}>
          <option value="">All queues</option>
          {(Object.keys(QUEUE_LABEL) as Queue[]).map((k) => (
            <option key={k} value={k}>{QUEUE_LABEL[k]}</option>
          ))}
        </select>
        <select className="input" aria-label="Priority" value={priority} onChange={(e) => set("priority", e.target.value)}>
          <option value="">Any priority</option>
          {(["P1", "P2", "P3", "P4"] as Priority[]).map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
      </div>

      {list.length === 0 ? (
        <div className="card empty">
          <h2>{view === "mine" ? "Nothing assigned to you" : "No tickets here"}</h2>
          <p>{view === "mine" ? "Pick one up from Unassigned, or enjoy the quiet." : "Try another view or clear the filters."}</p>
        </div>
      ) : (
        <div className="card table-card">
          <table className="tickets">
            <thead>
              <tr>
                <th scope="col">Ticket</th>
                <th scope="col">Priority</th>
                <th scope="col">Status</th>
                <th scope="col">Owner</th>
                <th scope="col">Due</th>
                <th scope="col" className="hide-md">Updated</th>
              </tr>
            </thead>
            <tbody>
              {list.map((t) => {
                const owner = person(t.assigneeId);
                return (
                  <tr key={t.id} onClick={() => nav(`/tickets/${t.id}`)}>
                    <td className="t-main">
                      <Link to={`/tickets/${t.id}`} className="t-subject" onClick={(e) => e.stopPropagation()}>
                        {t.subject}
                      </Link>
                      <span className="muted small d-block">
                        {t.id} · {t.requester.company ?? t.requester.name} · {QUEUE_LABEL[t.queue]}
                      </span>
                    </td>
                    <td><PriorityChip p={t.priority} short /></td>
                    <td><StatusChip s={t.status} /></td>
                    <td>
                      {owner ? (
                        <span className="owner"><Avatar person={owner} size={24} /> {owner.first}</span>
                      ) : (
                        <span className="muted">Unassigned</span>
                      )}
                    </td>
                    <td><SlaChip t={t} now={now} /></td>
                    <td className="hide-md muted small">{relative(t.updatedAt, now)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {creating && <NewTicket onClose={() => setCreating(false)} onCreated={(id) => nav(`/tickets/${id}`)} />}
    </>
  );
}
