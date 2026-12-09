import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Avatar } from "../../components/Avatar";
import { Dialog } from "../../components/Dialog";
import { actions, useData, useMe } from "../../data/store";
import { dayOf, joinable, myMeetings, timeRange } from "../../lib/meet";
import { useNow } from "../../lib/useNow";

export function MeetHome() {
  const d = useData();
  const me = useMe()!;
  const now = useNow(15_000);
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [scheduling, setScheduling] = useState(false);
  const list = myMeetings(d.meetings, me.id, now);

  // Calls started from a conversation or a profile arrive as ?with=<channel or person id>.
  useEffect(() => {
    const w = params.get("with");
    if (!w) return;
    if (d.channels.some((c) => c.id === w)) nav(`/meet/c:${w}`, { replace: true });
    else if (d.people.some((p) => p.id === w)) nav(`/meet/p:${w}`, { replace: true });
  }, [params]);

  let lastDay = "";
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Meetings</h1>
          <p>Audio and video calls inside the Workspace</p>
        </div>
        <div className="row-gap">
          <button className="btn" onClick={() => setScheduling(true)}>Schedule</button>
          <button className="btn primary" onClick={() => nav(`/meet/instant-${Date.now().toString(36)}`)}>Start a meeting now</button>
        </div>
      </div>

      <div className="card notice">
        <b>Preview.</b> Your camera and microphone work here so you can check them, but calls don't connect to other people yet. That arrives with the call servers.
      </div>

      {list.length === 0 && <div className="card empty"><h2>No meetings coming up</h2><p>Schedule one, or start a meeting now and share the link.</p></div>}
      <ul className="plain-list meet-list">
        {list.map((m) => {
          const day = dayOf(m.start, now);
          const head = day !== lastDay ? ((lastDay = day), <li key={`h-${day}`} className="sec-title meet-day">{day}</li>) : null;
          const host = d.people.find((p) => p.id === m.hostId);
          const everyone = [m.hostId, ...m.inviteeIds].map((id) => d.people.find((p) => p.id === id)!).filter(Boolean);
          return [
            head,
            <li key={m.id} className={`card meet${m.state === "live" ? " live" : ""}`}>
              <div className="meet-time">
                <b>{timeRange(m)}</b>
                {m.state === "live" ? <span className="chip bad">Live now</span> : <span className="muted small">{m.minutes} min</span>}
              </div>
              <div className="grow">
                <div className="strong">{m.title}</div>
                <div className="muted small">Host: {host?.name}{m.agenda && ` · ${m.agenda}`}</div>
                <div className="face-row" aria-label={`${everyone.length} people invited`}>
                  {everyone.slice(0, 6).map((p) => <Avatar key={p.id} person={p} size={26} />)}
                  {everyone.length > 6 && <span className="muted small">+{everyone.length - 6}</span>}
                </div>
              </div>
              <div className="row-gap">
                {m.hostId === me.id && m.state === "upcoming" && (
                  <button className="btn ghost" onClick={() => confirm(`Cancel "${m.title}"?`) && actions.cancelMeeting(m.id)}>Cancel</button>
                )}
                {joinable(m, now) ? <Link className="btn primary" to={`/meet/${m.id}`}>Join</Link> : <Link className="btn" to={`/meet/${m.id}`}>Check devices</Link>}
              </div>
            </li>,
          ];
        })}
      </ul>
      {scheduling && <Schedule onClose={() => setScheduling(false)} />}
    </>
  );
}

function Schedule({ onClose }: { onClose: () => void }) {
  const d = useData();
  const me = useMe()!;
  const inAnHour = new Date(Math.ceil((Date.now() + 3600_000) / 900_000) * 900_000);
  const local = (x: Date) => new Date(x.getTime() - x.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  const [title, setTitle] = useState("");
  const [start, setStart] = useState(local(inAnHour));
  const [minutes, setMinutes] = useState(30);
  const [agenda, setAgenda] = useState("");
  const [who, setWho] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Dialog title="Schedule a meeting" onClose={onClose} wide
      footer={<>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!title.trim()} onClick={async () => {
          setErr(null);
          try { await actions.scheduleMeeting({ title, start: new Date(start).toISOString(), minutes, agenda, inviteeIds: who }); onClose(); }
          catch (e) { setErr(e instanceof Error ? e.message : "Couldn't schedule"); }
        }}>Schedule</button>
      </>}>
      <div className="field"><label htmlFor="mt-title">Title</label><input id="mt-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus /></div>
      <div className="form-grid">
        <div className="field"><label htmlFor="mt-start">Starts</label><input id="mt-start" className="input" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></div>
        <div className="field"><label htmlFor="mt-len">Length</label>
          <select id="mt-len" className="input" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            {[15, 30, 45, 60, 90, 120].map((n) => <option key={n} value={n}>{n < 60 ? `${n} minutes` : `${n / 60} hour${n > 60 ? "s" : ""}`}</option>)}
          </select></div>
      </div>
      <div className="field"><label htmlFor="mt-agenda">Agenda (optional)</label><input id="mt-agenda" className="input" value={agenda} onChange={(e) => setAgenda(e.target.value)} /></div>
      <div className="field">
        <label>Invite</label>
        <div className="pick-list">
          {d.people.filter((p) => p.id !== me.id).map((p) => (
            <label key={p.id} className="pick">
              <input type="checkbox" checked={who.includes(p.id)} onChange={(e) => setWho((w) => (e.target.checked ? [...w, p.id] : w.filter((x) => x !== p.id)))} />
              <Avatar person={p} size={28} /> <span className="grow">{p.name} <span className="muted small">· {p.title}</span></span>
            </label>
          ))}
        </div>
        <span className="muted small">{who.length + 1} people. Calls of up to 4 connect directly between browsers; 5 or more go through the call server.</span>
      </div>
      {err && <p className="err small">{err}</p>}
    </Dialog>
  );
}
