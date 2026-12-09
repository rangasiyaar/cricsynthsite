import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Avatar } from "../../components/Avatar";
import { actions, useData, useMe } from "../../data/store";
import type { LeaveRequest, LeaveType } from "../../data/types";
import { relative } from "../../lib/chat";
import {
  ALLOWANCE, LEAVE_LABEL, addDays, awayOn, balances, canDecide, isWeekend, leaveError, monthGrid, rangeLabel, todayISO, workingDays,
} from "../../lib/leave";

type Tab = "mine" | "approvals" | "calendar";

export function Leave() {
  const d = useData();
  const me = useMe()!;
  const [params, setParams] = useSearchParams();
  const pendingForMe = d.leave.filter((r) => r.status === "pending" && canDecide(me, d.people.find((p) => p.id === r.personId)!));
  const approver = d.people.some((p) => canDecide(me, p));
  const tab = (params.get("tab") as Tab) || "mine";
  const go = (t: Tab) => setParams(t === "mine" ? {} : { tab: t }, { replace: true });

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Leave</h1>
          <p>Balances, requests and who's away</p>
        </div>
      </div>
      <div className="tabs" role="tablist" aria-label="Leave">
        <button role="tab" aria-selected={tab === "mine"} className={`tab${tab === "mine" ? " on" : ""}`} onClick={() => go("mine")}>My leave</button>
        {approver && (
          <button role="tab" aria-selected={tab === "approvals"} className={`tab${tab === "approvals" ? " on" : ""}${pendingForMe.length ? " alert" : ""}`} onClick={() => go("approvals")}>
            Approvals <span className="num">{pendingForMe.length}</span>
          </button>
        )}
        <button role="tab" aria-selected={tab === "calendar"} className={`tab${tab === "calendar" ? " on" : ""}`} onClick={() => go("calendar")}>Team calendar</button>
      </div>
      {tab === "mine" && <MyLeave />}
      {tab === "approvals" && approver && <Approvals list={pendingForMe} />}
      {tab === "calendar" && <TeamCalendar />}
    </>
  );
}

function MyLeave() {
  const d = useData();
  const me = useMe()!;
  const today = todayISO();
  const year = Number(today.slice(0, 4));
  const bal = balances(d.leave, me.id, year, d.settings.allowance);
  const mine = d.leave.filter((r) => r.personId === me.id).sort((a, b) => b.from.localeCompare(a.from));
  const [err, setErr] = useState<string | null>(null);

  return (
    <div className="leave-layout">
        <div className="bal-grid">
          {bal.map((b) => (
            <section key={b.type} className="card bal">
              <div className="muted small">{LEAVE_LABEL[b.type]}</div>
              <div className="bal-num num">{b.left}<span className="muted"> / {b.allowance}</span></div>
              <div className="meter" role="img" aria-label={`${b.taken} taken, ${b.pending} pending, ${b.left} left`}>
                <span style={{ width: `${(b.taken / b.allowance) * 100}%` }} />
                <span className="pend" style={{ width: `${(b.pending / b.allowance) * 100}%` }} />
              </div>
              <div className="muted small">{b.taken} taken{b.pending ? ` · ${b.pending} pending` : ""}</div>
            </section>
          ))}
        </div>

        <section className="card my-reqs">
          <h2>My requests</h2>
          {mine.length === 0 && <p className="muted">No leave requests yet.</p>}
          <ul className="plain-list req-list">
            {mine.map((r) => (
              <li key={r.id} className="req">
                <div className="grow">
                  <div className="row-gap wrap">
                    <span className="strong">{rangeLabel(r)}</span>
                    <StatusChip r={r} />
                  </div>
                  <div className="muted small">
                    {LEAVE_LABEL[r.type]} · {r.days} {r.days === 1 ? "day" : "days"}{r.reason && ` · ${r.reason}`}
                  </div>
                  {r.decisionNote && <div className="small note-line">“{r.decisionNote}” · {d.people.find((p) => p.id === r.approverId)?.first}</div>}
                </div>
                {(r.status === "pending" || (r.status === "approved" && r.from >= today)) && (
                  <button className="btn" onClick={async () => {
                    if (!confirm("Cancel this leave request?")) return;
                    setErr(null);
                    try { await actions.cancelLeave(r.id); } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't cancel"); }
                  }}>Cancel</button>
                )}
              </li>
            ))}
          </ul>
          {err && <p className="err small">{err}</p>}
        </section>
      <ApplyForm />
    </div>
  );
}

function StatusChip({ r }: { r: LeaveRequest }) {
  const tone = { pending: "warn", approved: "good", declined: "bad", cancelled: "" }[r.status];
  const label = { pending: "Waiting for approval", approved: "Approved", declined: "Declined", cancelled: "Cancelled" }[r.status];
  return <span className={`chip ${tone}`}>{label}</span>;
}

function ApplyForm() {
  const d = useData();
  const me = useMe()!;
  const today = todayISO();
  const [type, setType] = useState<LeaveType>("casual");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [half, setHalf] = useState<"" | "morning" | "afternoon">("");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const manager = d.people.find((p) => p.id === me.managerId);
  const single = from === to;
  const days = workingDays(from, to, d.holidays, single && half ? half : undefined);
  const problem = leaveError({ type, from, to, half: single && half ? half : undefined, personId: me.id }, { requests: d.leave, holidays: d.holidays, today, allowance: d.settings.allowance });
  const holidaysInRange = d.holidays.filter((h) => h.date >= from && h.date <= to);

  const submit = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await actions.applyLeave({ type, from, to, half: single && half ? half : undefined, reason });
      setMsg({ ok: true, text: `Sent to ${manager?.name ?? "HR"} for approval.` });
      setReason("");
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't apply" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card apply">
      <h2>Apply for leave</h2>
      <div className="field">
        <label htmlFor="lv-type">Type</label>
        <select id="lv-type" className="input" value={type} onChange={(e) => setType(e.target.value as LeaveType)}>
          {(Object.keys(LEAVE_LABEL) as LeaveType[]).map((t) => <option key={t} value={t}>{LEAVE_LABEL[t]}{t !== "unpaid" ? ` (${d.settings.allowance[t as keyof typeof ALLOWANCE]} a year)` : ""}</option>)}
        </select>
      </div>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="lv-from">From</label>
          <input id="lv-from" className="input" type="date" value={from} min={addDays(today, -30)} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} />
        </div>
        <div className="field">
          <label htmlFor="lv-to">To</label>
          <input id="lv-to" className="input" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>
      {single && (
        <div className="field">
          <label htmlFor="lv-half">Length</label>
          <select id="lv-half" className="input" value={half} onChange={(e) => setHalf(e.target.value as typeof half)}>
            <option value="">Full day</option>
            <option value="morning">Half day, morning</option>
            <option value="afternoon">Half day, afternoon</option>
          </select>
        </div>
      )}
      <div className="field">
        <label htmlFor="lv-reason">Reason (optional, seen by your manager and HR)</label>
        <input id="lv-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={140} />
      </div>
      <div className={`apply-sum ${problem ? "bad" : ""}`} role="status">
        {problem ? problem : (
          <>
            <b>{days} working {days === 1 ? "day" : "days"}</b>
            {holidaysInRange.length > 0 && <span className="muted small d-block">Includes {holidaysInRange.map((h) => h.name).join(", ")}, not counted</span>}
            <span className="muted small d-block">Goes to {manager ? manager.name : "HR"} for approval</span>
          </>
        )}
      </div>
      <button className="btn primary block" disabled={!!problem || busy} onClick={submit}>Apply</button>
      {msg && <p className={`small ${msg.ok ? "ok" : "err"}`}>{msg.text}</p>}
    </section>
  );
}

function Approvals({ list }: { list: LeaveRequest[] }) {
  const d = useData();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [err, setErr] = useState<Record<string, string>>({});
  const today = todayISO();
  const decide = async (r: LeaveRequest, decision: "approved" | "declined") => {
    setErr((e) => ({ ...e, [r.id]: "" }));
    try { await actions.decideLeave(r.id, decision, notes[r.id]); } catch (e) { setErr((x) => ({ ...x, [r.id]: e instanceof Error ? e.message : "Couldn't save" })); }
  };
  if (!list.length) return <div className="card empty"><h2>All caught up</h2><p>No leave requests are waiting for you.</p></div>;
  return (
    <ul className="plain-list approvals">
      {list.sort((a, b) => a.from.localeCompare(b.from)).map((r) => {
        const p = d.people.find((x) => x.id === r.personId)!;
        const bal = balances(d.leave, p.id, Number(r.from.slice(0, 4)), d.settings.allowance).find((b) => b.type === r.type);
        const team = d.people.filter((x) => x.teamId === p.teamId && x.id !== p.id);
        const clash = d.leave.filter((x) => x.status === "approved" && team.some((t) => t.id === x.personId) && x.from <= r.to && r.from <= x.to);
        return (
          <li key={r.id} className="card approval">
            <div className="row-gap">
              <Avatar person={p} size={40} />
              <div className="grow">
                <Link to={`/people/${p.id}`} className="strong">{p.name}</Link>
                <div className="muted small">{p.title} · asked {relative(r.createdAt)}</div>
              </div>
            </div>
            <div className="approval-body">
              <div><span className="strong">{LEAVE_LABEL[r.type]}</span> · {rangeLabel(r)} · {r.days} {r.days === 1 ? "day" : "days"}{r.from <= today && <span className="chip warn" style={{ marginLeft: 6 }}>Starts soon</span>}</div>
              {r.reason && <div className="muted">“{r.reason}”</div>}
              {bal && <div className="muted small">Balance after approval: {bal.left} of {bal.allowance} {LEAVE_LABEL[r.type].toLowerCase()} days (already counts this request)</div>}
              {clash.length > 0 && <div className="small warn-text">Also away then: {clash.map((x) => d.people.find((y) => y.id === x.personId)?.first).join(", ")}</div>}
            </div>
            <input className="input" placeholder="Note (needed if you decline)" aria-label={`Note for ${p.first}`} value={notes[r.id] ?? ""} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
            <div className="row-gap" style={{ justifyContent: "flex-end", marginTop: 10 }}>
              <button className="btn danger" onClick={() => decide(r, "declined")}>Decline</button>
              <button className="btn primary" onClick={() => decide(r, "approved")}>Approve</button>
            </div>
            {err[r.id] && <p className="err small">{err[r.id]}</p>}
          </li>
        );
      })}
    </ul>
  );
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function TeamCalendar() {
  const d = useData();
  const me = useMe()!;
  const today = todayISO();
  const [ym, setYm] = useState({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) });
  const [scope, setScope] = useState<"team" | "all">("team");
  const people = scope === "team" ? d.people.filter((p) => p.teamId === me.teamId || p.managerId === me.id || p.id === me.id) : d.people;
  const ids = new Set(people.map((p) => p.id));
  const reqs = d.leave.filter((r) => ids.has(r.personId));
  const holidays = new Map(d.holidays.map((h) => [h.date, h.name]));
  const shift = (n: number) => setYm(({ y, m }) => { const t = y * 12 + (m - 1) + n; return { y: Math.floor(t / 12), m: (t % 12) + 1 }; });
  const monthHolidays = d.holidays.filter((h) => h.date.startsWith(`${ym.y}-${String(ym.m).padStart(2, "0")}`));

  return (
    <section className="card cal-card">
      <div className="cal-head">
        <div className="row-gap">
          <button className="icon-btn" aria-label="Previous month" onClick={() => shift(-1)}>‹</button>
          <h2 className="cal-title">{MONTHS[ym.m - 1]} {ym.y}</h2>
          <button className="icon-btn" aria-label="Next month" onClick={() => shift(1)}>›</button>
        </div>
        <div className="seg" role="radiogroup" aria-label="Whose leave">
          <button role="radio" aria-checked={scope === "team"} className={scope === "team" ? "on" : ""} onClick={() => setScope("team")}>My team</button>
          <button role="radio" aria-checked={scope === "all"} className={scope === "all" ? "on" : ""} onClick={() => setScope("all")}>Everyone</button>
        </div>
      </div>
      <table className="cal" role="grid">
        <thead><tr>{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((x) => <th key={x} scope="col">{x}</th>)}</tr></thead>
        <tbody>
          {monthGrid(ym.y, ym.m).map((w, i) => (
            <tr key={i}>
              {w.map((day, j) => {
                if (!day) return <td key={j} className="blank" />;
                const hol = holidays.get(day);
                // Nobody takes leave on a holiday, so holidays show only the holiday.
                const away = hol ? [] : awayOn(day, reqs);
                const pend = hol ? [] : reqs.filter((r) => r.status === "pending" && r.from <= day && day <= r.to && !isWeekend(day));
                return (
                  <td key={j} className={`${isWeekend(day) ? "wknd" : ""}${day === today ? " today" : ""}${hol ? " hol" : ""}`}>
                    <div className="cal-day">{Number(day.slice(8))}</div>
                    {hol && <div className="cal-hol">{hol}</div>}
                    {away.map((r) => {
                      const p = d.people.find((x) => x.id === r.personId)!;
                      return <div key={r.id} className="cal-ev" title={`${p.name}: ${LEAVE_LABEL[r.type]}`}>{p.first}{r.half ? " ½" : ""}</div>;
                    })}
                    {pend.map((r) => {
                      const p = d.people.find((x) => x.id === r.personId)!;
                      return <div key={r.id} className="cal-ev pend" title={`${p.name}: waiting for approval`}>{p.first}?</div>;
                    })}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="cal-legend muted small">
        <span><i className="sw ev" /> On leave</span>
        <span><i className="sw pend" /> Waiting for approval</span>
        <span><i className="sw hol" /> Holiday</span>
      </div>
      {monthHolidays.length > 0 && <p className="muted small">Holidays this month: {monthHolidays.map((h) => `${h.name} (${Number(h.date.slice(8))})`).join(", ")}</p>}
      <p className="muted small">Holidays listed are fixed-date public holidays. HR publishes the full list, including festival dates.</p>
    </section>
  );
}
