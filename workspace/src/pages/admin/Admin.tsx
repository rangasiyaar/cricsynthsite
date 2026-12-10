import { DAY_NAMES, hoursLabel } from "../../lib/hours";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Avatar } from "../../components/Avatar";
import { Dialog } from "../../components/Dialog";
import { actions, useData, useMe } from "../../data/store";
import type { Priority, Role, Settings } from "../../data/types";
import { relative } from "../../lib/chat";
import { LEAVE_LABEL, todayISO } from "../../lib/leave";
import { ROLE_LABEL, can } from "../../lib/permissions";
import { PRIORITY_LABEL, duration } from "../../lib/tickets";

type Tab = "members" | "teams" | "leave" | "tickets" | "audit";
const TAB_LABEL: Record<Tab, string> = { members: "Members", teams: "Teams", leave: "Leave and holidays", tickets: "Ticket targets", audit: "Audit log" };
const ROLES: Role[] = ["employee", "manager", "hr", "admin"];

export function Admin() {
  const me = useMe()!;
  const [params, setParams] = useSearchParams();
  const admin = can(me, "admin.manage");
  const tabs: Tab[] = admin ? ["members", "teams", "leave", "tickets", "audit"] : ["members", "leave"];
  const tab = tabs.includes(params.get("tab") as Tab) ? (params.get("tab") as Tab) : "members";
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Admin</h1>
          <p>{admin ? "People, roles, teams and Workspace settings" : "Add people and manage leave settings. Admins manage roles and teams."}</p>
        </div>
      </div>
      <div className="tabs" role="tablist" aria-label="Admin sections">
        {tabs.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`tab${tab === t ? " on" : ""}`} onClick={() => setParams(t === "members" ? {} : { tab: t }, { replace: true })}>{TAB_LABEL[t]}</button>
        ))}
      </div>
      {tab === "members" && <Members />}
      {tab === "teams" && admin && <Teams />}
      {tab === "leave" && <LeaveSettings />}
      {tab === "tickets" && admin && <TicketTargets />}
      {tab === "audit" && admin && <Audit />}
    </>
  );
}

function useAct() {
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setErr(null);
    setOk(null);
    try { await fn(); if (done) setOk(done); return true; } catch (e) { setErr(e instanceof Error ? e.message : "Something went wrong"); return false; }
  };
  return { err, ok, run };
}

function Members() {
  const d = useData();
  const me = useMe()!;
  const admin = can(me, "admin.manage");
  const [q, setQ] = useState("");
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const { err, run } = useAct();
  const list = d.people.filter((p) => !q || `${p.name} ${p.email} ${p.title}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => Number(!!a.deactivated) - Number(!!b.deactivated) || a.name.localeCompare(b.name));
  const active = d.people.filter((p) => !p.deactivated).length;

  return (
    <>
      <div className="filters people-filters">
        <input className="input" type="search" placeholder="Search members" aria-label="Search members" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn primary" onClick={() => setInviting(true)}>Add a person</button>
      </div>
      <p className="muted small">{active} active · {d.people.length - active} deactivated</p>
      {err && <p className="err small" role="alert">{err}</p>}
      <div className="card table-card">
        <table className="tickets admin-table">
          <thead><tr><th scope="col">Person</th><th scope="col">Team</th><th scope="col">Roles</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id} className={p.deactivated ? "inactive" : ""}>
                <td className="t-main">
                  <Link to={`/people/${p.id}`} className="owner"><Avatar person={p} size={30} /> <span><span className="strong d-block">{p.name}</span><span className="muted small">{p.email}</span></span></Link>
                </td>
                <td>{d.teams.find((t) => t.id === p.teamId)?.name}</td>
                <td><span className="row-gap wrap">{p.roles.map((r) => <span key={r} className={`chip ${r === "admin" ? "bad" : r === "employee" ? "" : "accent"}`}>{ROLE_LABEL[r]}</span>)}</span></td>
                <td>{p.deactivated ? <span className="chip">Deactivated</span> : <span className="chip good">Active</span>}</td>
                <td className="actions">
                  {admin && p.id !== me.id && (
                    <span className="row-gap">
                      {!p.deactivated && <button className="btn" onClick={() => setEditing(p.id)}>Roles</button>}
                      <button className={`btn${p.deactivated ? "" : " danger"}`} onClick={() => {
                        if (p.deactivated || confirm(`Deactivate ${p.name}? They won't be able to sign in, and their open tickets go back to the queue.`)) run(() => actions.admin((b) => b.setActive(p.id, !!p.deactivated)));
                      }}>{p.deactivated ? "Reactivate" : "Deactivate"}</button>
                    </span>
                  )}
                  {p.id === me.id && <span className="muted small">You</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <RolesDialog personId={editing} onClose={() => setEditing(null)} />}
      {inviting && <InviteDialog onClose={() => setInviting(false)} />}
    </>
  );
}

function RolesDialog({ personId, onClose }: { personId: string; onClose: () => void }) {
  const d = useData();
  const p = d.people.find((x) => x.id === personId)!;
  const [roles, setRoles] = useState<Role[]>(p.roles);
  const { err, run } = useAct();
  const what: Record<Role, string> = {
    employee: "Chat, tickets, leave and meetings",
    manager: "Approves their reports' leave, assigns tickets, posts announcements",
    hr: "Approves anyone's leave, edits profiles, adds people, manages holidays and leave allowances",
    admin: "Everything, including roles, teams, ticket targets and deactivating accounts",
  };
  return (
    <Dialog title={`Roles for ${p.first}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={async () => { if (await run(() => actions.admin((b) => b.setRoles(p.id, roles)))) onClose(); }}>Save roles</button></>}>
      {ROLES.map((r) => (
        <label key={r} className="check role-check">
          <input type="checkbox" checked={roles.includes(r)} onChange={(e) => setRoles((x) => (e.target.checked ? [...x, r] : x.filter((y) => y !== r)))} />
          <span><b>{ROLE_LABEL[r]}</b><span className="muted small d-block">{what[r]}</span></span>
        </label>
      ))}
      {err && <p className="err small">{err}</p>}
    </Dialog>
  );
}

function InviteDialog({ onClose }: { onClose: () => void }) {
  const d = useData();
  const me = useMe()!;
  const admin = can(me, "admin.manage");
  const [f, setF] = useState({ name: "", email: "", title: "", teamId: d.teams[0]?.id ?? "", managerId: "", location: "", joined: todayISO() });
  const [roles, setRoles] = useState<Role[]>(["employee"]);
  const { err, run } = useAct();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog title="Add a person" onClose={onClose} wide
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={async () => { if (await run(() => actions.admin((b) => b.invitePerson({ ...f, roles })))) onClose(); }}>Add person</button></>}>
      <div className="form-grid">
        <div className="field"><label htmlFor="iv-name">Full name</label><input id="iv-name" className="input" value={f.name} onChange={set("name")} autoFocus /></div>
        <div className="field"><label htmlFor="iv-email">Work email</label><input id="iv-email" className="input" type="email" value={f.email} onChange={set("email")} placeholder="name@cricsynthesis.in" /></div>
        <div className="field"><label htmlFor="iv-title">Title</label><input id="iv-title" className="input" value={f.title} onChange={set("title")} /></div>
        <div className="field"><label htmlFor="iv-team">Team</label><select id="iv-team" className="input" value={f.teamId} onChange={set("teamId")}>{d.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
        <div className="field"><label htmlFor="iv-mgr">Manager</label><select id="iv-mgr" className="input" value={f.managerId} onChange={set("managerId")}><option value="">No manager</option>{d.people.filter((p) => !p.deactivated).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div className="field"><label htmlFor="iv-loc">Location</label><input id="iv-loc" className="input" value={f.location} onChange={set("location")} /></div>
        <div className="field"><label htmlFor="iv-join">Joining date</label><input id="iv-join" className="input" type="date" value={f.joined} onChange={set("joined")} /></div>
      </div>
      {admin && (
        <div className="field"><label>Roles</label>
          <div className="row-gap wrap">{ROLES.map((r) => (
            <label key={r} className="check"><input type="checkbox" checked={roles.includes(r)} onChange={(e) => setRoles((x) => (e.target.checked ? [...x, r] : x.filter((y) => y !== r)))} /> <span>{ROLE_LABEL[r]}</span></label>
          ))}</div>
        </div>
      )}
      <p className="muted small">They're added to #general and #random and get a standard onboarding checklist. Sign-in invitations go out once Google sign-in is connected.</p>
      {err && <p className="err small">{err}</p>}
    </Dialog>
  );
}

function Teams() {
  const d = useData();
  const [edit, setEdit] = useState<{ id?: string; name: string; leadId: string } | null>(null);
  const { err, run } = useAct();
  return (
    <>
      <div className="row-gap" style={{ justifyContent: "flex-end", marginBottom: 12 }}>
        <button className="btn primary" onClick={() => setEdit({ name: "", leadId: d.people[0].id })}>New team</button>
      </div>
      <div className="people-grid">
        {d.teams.map((t) => {
          const lead = d.people.find((p) => p.id === t.leadId);
          const members = d.people.filter((p) => p.teamId === t.id && !p.deactivated);
          return (
            <section key={t.id} className="card">
              <div className="card-head"><h2>{t.name}</h2><button className="link-btn" onClick={() => setEdit({ id: t.id, name: t.name, leadId: t.leadId })}>Edit</button></div>
              <p className="muted small">Lead: {lead?.name ?? "None"} · {members.length} {members.length === 1 ? "person" : "people"}</p>
              <div className="face-row">{members.slice(0, 8).map((p) => <Avatar key={p.id} person={p} size={26} />)}</div>
            </section>
          );
        })}
      </div>
      {edit && (
        <Dialog title={edit.id ? "Edit team" : "New team"} onClose={() => setEdit(null)}
          footer={<><button className="btn" onClick={() => setEdit(null)}>Cancel</button><button className="btn primary" onClick={async () => { if (await run(() => actions.admin((b) => b.saveTeam(edit)))) setEdit(null); }}>Save</button></>}>
          <div className="field"><label htmlFor="tm-name">Name</label><input id="tm-name" className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus /></div>
          <div className="field"><label htmlFor="tm-lead">Lead</label><select id="tm-lead" className="input" value={edit.leadId} onChange={(e) => setEdit({ ...edit, leadId: e.target.value })}>{d.people.filter((p) => !p.deactivated).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          {err && <p className="err small">{err}</p>}
        </Dialog>
      )}
    </>
  );
}

function LeaveSettings() {
  const d = useData();
  const [allow, setAllow] = useState(d.settings.allowance);
  const [h, setH] = useState({ date: "", name: "" });
  const { err, ok, run } = useAct();
  const save = () => run(() => actions.admin((b) => b.saveSettings({ ...d.settings, allowance: allow })), "Saved. Balances use the new allowances straight away.");
  return (
    <div className="admin-cols">
      <section className="card">
        <h2>Leave allowances</h2>
        <p className="muted small">Days a year. Changes apply to everyone's balance this year.</p>
        {(Object.keys(allow) as (keyof Settings["allowance"])[]).map((k) => (
          <div key={k} className="field inline-field">
            <label htmlFor={`al-${k}`}>{LEAVE_LABEL[k]}</label>
            <input id={`al-${k}`} className="input num" type="number" min={0} max={60} value={allow[k]} onChange={(e) => setAllow({ ...allow, [k]: Number(e.target.value) })} />
          </div>
        ))}
        <button className="btn primary" onClick={save}>Save allowances</button>
        {ok && <p className="ok small">{ok}</p>}
      </section>
      <section className="card">
        <h2>Holidays</h2>
        <ul className="plain-list">
          {d.holidays.map((x) => (
            <li key={x.date} className="leave-line">
              <span><b>{x.name}</b> <span className="muted small">{new Date(x.date + "T00:00:00Z").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}</span></span>
              <button className="link-btn" aria-label={`Remove ${x.name}`} onClick={() => confirm(`Remove ${x.name}?`) && run(() => actions.admin((b) => b.removeHoliday(x.date)))}>Remove</button>
            </li>
          ))}
        </ul>
        <div className="form-grid" style={{ marginTop: 12 }}>
          <div className="field"><label htmlFor="hd-date">Date</label><input id="hd-date" className="input" type="date" value={h.date} onChange={(e) => setH({ ...h, date: e.target.value })} /></div>
          <div className="field"><label htmlFor="hd-name">Name</label><input id="hd-name" className="input" value={h.name} onChange={(e) => setH({ ...h, name: e.target.value })} placeholder="for example, Diwali" /></div>
        </div>
        <button className="btn" disabled={!h.date || !h.name.trim()} onClick={async () => { if (await run(() => actions.admin((b) => b.addHoliday(h)))) setH({ date: "", name: "" }); }}>Add holiday</button>
      </section>
      {err && <p className="err small" role="alert">{err}</p>}
    </div>
  );
}

const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + (m || 0); };

function workingDays(min: number, dayMin: number): string {
  const n = +(min / (dayMin > 0 ? dayMin : 540)).toFixed(1);
  return `${n} working day${n === 1 ? "" : "s"}`;
}

function TicketTargets() {
  const d = useData();
  const [name, setName] = useState(d.settings.workspaceName);
  const [sla, setSla] = useState(d.settings.sla);
  const [hours, setHours] = useState(d.settings.hours);
  const { err, ok, run } = useAct();
  const setMin = (p: Priority, k: "firstResponse" | "resolve", hours: number) => setSla({ ...sla, [p]: { ...sla[p], [k]: Math.round(hours * 60) } });
  return (
    <div className="admin-cols">
      <section className="card span-all">
        <h2>Ticket targets</h2>
        <p className="muted small">Hours to the first reply and to resolve. "Working hours" only counts time inside the hours set below, skipping weekends and holidays. New tickets and priority changes use these; open tickets keep their deadlines.</p>
        <div className="table-scroll">
        <table className="sla-table">
          <thead><tr><th scope="col">Priority</th><th scope="col">First reply (hours)</th><th scope="col">Resolve (hours)</th><th scope="col">Clock</th></tr></thead>
          <tbody>
            {(Object.keys(sla) as Priority[]).map((p) => (
              <tr key={p}>
                <th scope="row">{PRIORITY_LABEL[p]}</th>
                <td><input className="input num" type="number" min={0.1} step={0.5} aria-label={`${p} first reply hours`} value={+(sla[p].firstResponse / 60).toFixed(2)} onChange={(e) => setMin(p, "firstResponse", Number(e.target.value))} /></td>
                <td><input className="input num" type="number" min={0.5} step={1} aria-label={`${p} resolve hours`} value={+(sla[p].resolve / 60).toFixed(2)} onChange={(e) => setMin(p, "resolve", Number(e.target.value))} /><span className="muted small nowrap">{sla[p].clock === "business" ? workingDays(sla[p].resolve, toMin(hours.end) - toMin(hours.start)) : duration(sla[p].resolve)}</span></td>
                <td>
                  <select className="input" aria-label={`${p} clock`} value={sla[p].clock} onChange={(e) => setSla({ ...sla, [p]: { ...sla[p], clock: e.target.value as "business" | "24x7" } })}>
                    <option value="business">Working hours</option>
                    <option value="24x7">Round the clock</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </section>
      <section className="card">
        <h2>Working hours</h2>
        <p className="muted small">India time. Holidays come from the Leave and holidays tab.</p>
        <div className="form-grid">
          <div className="field"><label htmlFor="wh-start">Opens</label><input id="wh-start" className="input" type="time" value={hours.start} onChange={(e) => setHours({ ...hours, start: e.target.value })} /></div>
          <div className="field"><label htmlFor="wh-end">Closes</label><input id="wh-end" className="input" type="time" value={hours.end} onChange={(e) => setHours({ ...hours, end: e.target.value })} /></div>
        </div>
        <fieldset className="days">
          <legend className="small muted">Working days</legend>
          {DAY_NAMES.map((n, i) => (
            <label key={n} className="check">
              <input type="checkbox" checked={hours.days.includes(i)} onChange={(e) => setHours({ ...hours, days: e.target.checked ? [...hours.days, i].sort() : hours.days.filter((x) => x !== i) })} /> {n}
            </label>
          ))}
        </fieldset>
        <p className="muted small">{hoursLabel(hours)}</p>
      </section>
      <section className="card">
        <h2>Workspace</h2>
        <div className="field"><label htmlFor="ws-name">Workspace name</label><input id="ws-name" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
      </section>
      <div className="save-row">
        <button className="btn primary" onClick={() => run(() => actions.admin((b) => b.saveSettings({ ...d.settings, sla, hours, workspaceName: name })), "Saved.")}>Save</button>
        {ok && <span className="ok small" style={{ marginLeft: 10 }}>{ok}</span>}
        {err && <p className="err small" role="alert">{err}</p>}
      </div>
    </div>
  );
}

function Audit() {
  const d = useData();
  if (!d.audit.length) return <div className="card empty"><h2>No admin changes yet</h2><p>Role changes, deactivations, new people, team and settings changes appear here.</p></div>;
  return (
    <div className="card table-card">
      <table className="tickets">
        <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">What</th></tr></thead>
        <tbody>
          {d.audit.map((a) => (
            <tr key={a.id}>
              <td className="muted small nowrap">{relative(a.at)}</td>
              <td>{d.people.find((p) => p.id === a.actorId)?.name}</td>
              <td><b>{a.action}</b><span className="muted small d-block">{a.detail}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
