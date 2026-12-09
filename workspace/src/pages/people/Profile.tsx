import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Avatar } from "../../components/Avatar";
import { Dialog } from "../../components/Dialog";
import { actions, useData, useMe } from "../../data/store";
import type { Person } from "../../data/types";
import { shortDate } from "../../lib/format";
import { awayOn, rangeLabel, todayISO } from "../../lib/leave";
import { can, ROLE_LABEL } from "../../lib/permissions";

export function Profile() {
  const { id = "" } = useParams();
  const d = useData();
  const me = useMe()!;
  const nav = useNavigate();
  const [editing, setEditing] = useState(false);
  const p = d.people.find((x) => x.id === id);
  if (!p) return <div className="card empty"><h2>Person not found</h2><p><Link to="/people">Back to people</Link></p></div>;

  const team = d.teams.find((t) => t.id === p.teamId);
  const manager = d.people.find((x) => x.id === p.managerId);
  const reports = d.people.filter((x) => x.managerId === p.id);
  const today = todayISO();
  const awayNow = awayOn(today, d.leave).find((r) => r.personId === p.id);
  const upcoming = d.leave.filter((r) => r.personId === p.id && r.status === "approved" && r.to >= today).sort((a, b) => a.from.localeCompare(b.from));
  const isMe = p.id === me.id;
  const canEdit = isMe || can(me, "people.edit");
  const tasks = d.onboarding.filter((t) => t.personId === p.id);
  const seesOnboarding = tasks.length > 0 && (isMe || p.managerId === me.id || can(me, "people.edit") || tasks.some((t) => t.ownerId === me.id));

  return (
    <div className="profile">
      <Link to="/people" className="back-link">‹ People</Link>
      <section className="card profile-head">
        <Avatar person={p} size={88} presence />
        <div className="grow">
          <h1>{p.name}{isMe && <span className="muted small"> (you)</span>}</h1>
          <p className="muted">{p.title} · {team?.name}</p>
          <div className="row-gap wrap" style={{ marginTop: 8 }}>
            {awayNow ? <span className="chip warn">On leave today, back after {rangeLabel({ from: awayNow.to, to: awayNow.to })}</span> : <span className={`chip ${p.presence === "online" ? "good" : ""}`}>{p.presence === "online" ? "Available" : p.presence === "away" ? "Away" : "Offline"}</span>}
            {p.status && <span className="chip">{p.status}</span>}
            {p.roles.filter((r) => r !== "employee").map((r) => <span key={r} className="chip accent">{ROLE_LABEL[r]}</span>)}
          </div>
        </div>
        <div className="profile-actions">
          {!isMe && (
            <button className="btn primary" onClick={async () => { const c = await actions.openDm(p.id); nav(`/chat/${c.id}`); }}>
              Message
            </button>
          )}
          <a className="btn" href={`mailto:${p.email}`}>Email</a>
          {!isMe && <Link className="btn" to={`/meet?with=${p.id}`}>Call</Link>}
          {canEdit && <button className="btn" onClick={() => setEditing(true)}>Edit</button>}
        </div>
      </section>

      <div className="profile-grid">
        <section className="card">
          <h2>Details</h2>
          <dl className="kv">
            <dt>Email</dt><dd><a href={`mailto:${p.email}`}>{p.email}</a></dd>
            <dt>Phone</dt><dd>{p.phone ?? <span className="muted">Not added</span>}</dd>
            <dt>Location</dt><dd>{p.location}</dd>
            <dt>Joined</dt><dd>{shortDate(p.joined)}</dd>
            <dt>Team</dt><dd>{team?.name}</dd>
          </dl>
        </section>

        <section className="card">
          <h2>Reporting line</h2>
          {manager ? (
            <Link to={`/people/${manager.id}`} className="row-link"><Avatar person={manager} size={32} /> <span className="grow"><span className="strong">{manager.name}</span><span className="muted small d-block">Manager · {manager.title}</span></span></Link>
          ) : <p className="muted">Reports to no one.</p>}
          {reports.length > 0 && (
            <>
              <div className="sec-title" style={{ marginTop: 14 }}>Reports ({reports.length})</div>
              {reports.map((r) => (
                <Link key={r.id} to={`/people/${r.id}`} className="row-link"><Avatar person={r} size={28} presence /> <span className="grow">{r.name}<span className="muted small d-block">{r.title}</span></span></Link>
              ))}
            </>
          )}
        </section>

        <section className="card">
          <h2>Time off</h2>
          {upcoming.length === 0 ? <p className="muted">No leave booked.</p> : (
            <ul className="plain-list">
              {upcoming.map((r) => (
                <li key={r.id} className="leave-line">
                  <span className="strong">{rangeLabel(r)}</span>
                  <span className="muted small">{r.days} {r.days === 1 ? "day" : "days"}</span>
                </li>
              ))}
            </ul>
          )}
          {isMe && <Link to="/leave" className="link-btn">Apply for leave</Link>}
        </section>

        {seesOnboarding && <Onboarding person={p} />}
      </div>

      {editing && <EditProfile person={p} onClose={() => setEditing(false)} />}
    </div>
  );
}

function Onboarding({ person }: { person: Person }) {
  const d = useData();
  const me = useMe()!;
  const [err, setErr] = useState<string | null>(null);
  const tasks = d.onboarding.filter((t) => t.personId === person.id).sort((a, b) => a.due.localeCompare(b.due));
  const done = tasks.filter((t) => t.doneAt).length;
  const today = todayISO();
  return (
    <section className="card onboarding">
      <h2>Onboarding · {done} of {tasks.length} done</h2>
      <div className="meter" role="img" aria-label={`${done} of ${tasks.length} onboarding tasks done`}><span style={{ width: `${(done / tasks.length) * 100}%` }} /></div>
      <ul className="plain-list" style={{ marginTop: 10 }}>
        {tasks.map((t) => {
          const owner = d.people.find((x) => x.id === t.ownerId);
          const mayTick = t.ownerId === me.id || can(me, "people.edit") || person.managerId === me.id;
          const late = !t.doneAt && t.due < today;
          return (
            <li key={t.id} className="task">
              <label className="check">
                <input type="checkbox" checked={!!t.doneAt} disabled={!mayTick}
                  onChange={async (e) => { setErr(null); try { await actions.setOnboardingDone(t.id, e.target.checked); } catch (x) { setErr(x instanceof Error ? x.message : "Couldn't update"); } }} />
                <span>
                  <span className={t.doneAt ? "done-text" : ""}>{t.title}</span>
                  <span className={`small d-block ${late ? "err" : "muted"}`}>
                    {owner?.id === person.id ? "New joiner" : owner?.name} · {t.doneAt ? `done ${shortDate(t.doneAt)}` : `${late ? "overdue, was due" : "due"} ${shortDate(t.due)}`}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {err && <p className="err small">{err}</p>}
    </section>
  );
}

function EditProfile({ person, onClose }: { person: Person; onClose: () => void }) {
  const d = useData();
  const me = useMe()!;
  const hr = can(me, "people.edit");
  const [f, setF] = useState({ phone: person.phone ?? "", location: person.location, status: person.status ?? "", title: person.title, teamId: person.teamId, managerId: person.managerId ?? "" });
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setErr(null);
    try {
      await actions.updatePerson(person.id, {
        phone: f.phone.trim() || undefined,
        location: f.location.trim(),
        status: f.status.trim() || undefined,
        ...(hr ? { title: f.title, teamId: f.teamId, managerId: f.managerId } : {}),
      });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save");
    }
  };
  return (
    <Dialog title={person.id === me.id ? "Edit your profile" : `Edit ${person.first}'s profile`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <div className="field"><label htmlFor="ep-status">Status</label><input id="ep-status" className="input" value={f.status} onChange={set("status")} placeholder="Working from home, in a workshop…" maxLength={60} /></div>
      <div className="form-grid">
        <div className="field"><label htmlFor="ep-phone">Phone</label><input id="ep-phone" className="input" type="tel" value={f.phone} onChange={set("phone")} placeholder="+91" /></div>
        <div className="field"><label htmlFor="ep-loc">Location</label><input id="ep-loc" className="input" value={f.location} onChange={set("location")} /></div>
      </div>
      {hr && (
        <>
          <div className="sec-title" style={{ marginTop: 6 }}>HR only</div>
          <div className="field"><label htmlFor="ep-title">Title</label><input id="ep-title" className="input" value={f.title} onChange={set("title")} /></div>
          <div className="form-grid">
            <div className="field"><label htmlFor="ep-team">Team</label>
              <select id="ep-team" className="input" value={f.teamId} onChange={set("teamId")}>{d.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
            <div className="field"><label htmlFor="ep-mgr">Manager</label>
              <select id="ep-mgr" className="input" value={f.managerId} onChange={set("managerId")}>
                <option value="">No manager</option>
                {d.people.filter((x) => x.id !== person.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select></div>
          </div>
        </>
      )}
      {err && <p className="err small">{err}</p>}
    </Dialog>
  );
}

