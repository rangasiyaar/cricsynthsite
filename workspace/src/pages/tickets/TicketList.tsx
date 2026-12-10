import { useMemo, useState } from "react";
import { DeskNav } from "./DeskNav";
import { actions } from "../../data/store";
import type { TicketPatch } from "../../data/backend";
import { can } from "../../lib/permissions";
import { PRIORITY_LABEL, STATUS_LABEL } from "../../lib/tickets";
import type { TicketStatus } from "../../data/types";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Avatar } from "../../components/Avatar";
import { useData, useMe } from "../../data/store";
import type { Priority, Queue } from "../../data/types";
import { relative } from "../../lib/chat";
import { inView, matchesSearch, QUEUE_LABEL, sortTickets, VIEW_LABEL, type View } from "../../lib/tickets";
import { useNow } from "../../lib/useNow";
import { NewTicket } from "./NewTicket";
import { PriorityChip, SlaChip, StatusChip } from "./bits";

const VIEWS: View[] = ["mine", "following", "unassigned", "open", "at-risk", "overdue", "done", "all"];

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
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkError, setBulkError] = useState<string | null>(null);
  const manager = can(me, "tickets.manage");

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
  const visiblePicked = list.filter((t) => picked.has(t.id)).map((t) => t.id);
  const allPicked = list.length > 0 && visiblePicked.length === list.length;
  const toggle = (id: string) => setPicked((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  const bulk = async (p: TicketPatch) => {
    setBulkError(null);
    try {
      await actions.bulkUpdateTickets(visiblePicked, p);
      setPicked(new Set());
    } catch (e) {
      setBulkError(e instanceof Error ? e.message : "Couldn't update those tickets");
    }
  };

  return (
    <>
      <DeskNav />
      <div className="page-head">
        <div>
          <h1>Tickets</h1>
          <p>
            {counts.open} open · {counts["at-risk"]} at risk · {counts.overdue} overdue · {counts.unassigned} unassigned
          </p>
        </div>
        <button className="btn primary" onClick={() => setCreating(true)}>
          New ticket
        </button>
      </div>

      <div className="tabs" role="tablist" aria-label="Ticket views">
        {VIEWS.map((v) => (
          <button key={v} role="tab" aria-selected={view === v} className={`tab${view === v ? " on" : ""}${(v === "overdue" && counts.overdue) || (v === "at-risk" && counts["at-risk"]) ? " alert" : ""}`} onClick={() => set("view", v === "mine" ? "" : v)}>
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

      {visiblePicked.length > 0 && (
        <div className="bulk-bar" role="region" aria-label="Change selected tickets">
          <b>{visiblePicked.length} selected</b>
          {manager ? (
            <select className="input" aria-label="Assign selected" value="" onChange={(e) => e.target.value && bulk({ assigneeId: e.target.value === "-" ? null : e.target.value })}>
              <option value="">Assign to…</option>
              <option value="-">Nobody</option>
              {d.people.filter((p) => !p.deactivated).map((p) => <option key={p.id} value={p.id}>{p.id === me.id ? `${p.name} (me)` : p.name}</option>)}
            </select>
          ) : (
            <button className="btn" onClick={() => bulk({ assigneeId: me.id })}>Assign to me</button>
          )}
          <select className="input" aria-label="Set status of selected" value="" onChange={(e) => e.target.value && bulk({ status: e.target.value as TicketStatus })}>
            <option value="">Set status…</option>
            {(Object.keys(STATUS_LABEL) as TicketStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
          <select className="input" aria-label="Set priority of selected" value="" onChange={(e) => e.target.value && bulk({ priority: e.target.value as Priority })}>
            <option value="">Set priority…</option>
            {(["P1", "P2", "P3", "P4"] as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </select>
          <button className="link-btn" onClick={() => setPicked(new Set())}>Clear</button>
          {bulkError && <span className="err small">{bulkError}</span>}
        </div>
      )}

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
                <th scope="col" className="pick">
                  <input type="checkbox" aria-label="Select all shown" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(list.map((t) => t.id)))} />
                </th>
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
                  <tr key={t.id} onClick={() => nav(`/tickets/${t.id}`)} className={picked.has(t.id) ? "picked" : ""}>
                    <td className="pick" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" aria-label={`Select ${t.id}`} checked={picked.has(t.id)} onChange={() => toggle(t.id)} />
                    </td>
                    <td className="t-main">
                      <Link to={`/tickets/${t.id}`} className="t-subject" onClick={(e) => e.stopPropagation()}>
                        {t.subject}
                      </Link>
                      <span className="muted small d-block">
                        {t.id} · {t.requester.company ?? t.requester.name} · {QUEUE_LABEL[t.queue]}
                        {t.mergedInto && ` · merged into ${t.mergedInto}`}
                        {t.rating && ` · rated ${t.rating.score === "good" ? "👍" : "👎"}`}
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
