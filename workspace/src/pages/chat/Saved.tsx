import { Link } from "react-router-dom";
import { actions, useData, useMe } from "../../data/store";
import { channelLabel, relative } from "../../lib/chat";
import { plain } from "../../lib/markup";
import { useNow } from "../../lib/useNow";

export function Saved() {
  const d = useData();
  const me = useMe()!;
  const now = useNow();
  const iso = now.toISOString();
  const msg = (id: string) => d.messages.find((m) => m.id === id);
  const reminders = d.reminders.filter((r) => r.personId === me.id && !r.done).sort((a, b) => a.at.localeCompare(b.at));
  const due = reminders.filter((r) => r.at <= iso);
  const later = reminders.filter((r) => r.at > iso);
  const saved = (d.saved[me.id] ?? []).map(msg).filter(Boolean);

  const line = (id: string) => {
    const m = msg(id);
    if (!m) return { text: "Message was deleted", link: "/chat", where: "" };
    const c = d.channels.find((x) => x.id === m.channelId)!;
    const who = d.people.find((p) => p.id === m.authorId)?.name ?? "";
    return { text: plain(m.poll?.question ?? m.text), link: m.threadOf ? `/chat/${c.id}/${m.threadOf}` : `/chat/${c.id}`, where: `${who} in ${channelLabel(c, me.id, d.people)}` };
  };

  return (
    <div className="convo">
      <div className="convo-pane">
        <header className="convo-head">
          <Link to="/chat" className="icon-btn back-btn" aria-label="Back">‹</Link>
          <div className="grow"><h2>Saved and reminders</h2><p className="muted small">Messages you saved and asked to be reminded about</p></div>
        </header>
        <div className="msg-list saved-list">
          <section>
            <div className="sec-title">Reminders due · {due.length}</div>
            {!due.length && <p className="muted small">Nothing due.</p>}
            {due.map((r) => { const l = line(r.messageId); return (
              <div key={r.id} className="card saved-item due">
                <Link to={l.link} className="grow"><span className="d-block clamp-2">{l.text}</span><span className="muted small">{l.where} · due {relative(r.at, now)}</span></Link>
                <button className="btn" onClick={() => actions.run((b) => b.completeReminder(r.id))}>Done</button>
              </div>
            ); })}
          </section>
          {later.length > 0 && (
            <section>
              <div className="sec-title">Coming up · {later.length}</div>
              {later.map((r) => { const l = line(r.messageId); return (
                <div key={r.id} className="card saved-item">
                  <Link to={l.link} className="grow"><span className="d-block clamp-2">{l.text}</span><span className="muted small">{l.where} · {new Date(r.at).toLocaleString("en-IN", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}</span></Link>
                  <button className="btn ghost" onClick={() => actions.run((b) => b.completeReminder(r.id))}>Cancel</button>
                </div>
              ); })}
            </section>
          )}
          <section>
            <div className="sec-title">Saved · {saved.length}</div>
            {!saved.length && <p className="muted small">Use ⋯ on any message and choose Save for later.</p>}
            {saved.map((m) => { const l = line(m!.id); return (
              <div key={m!.id} className="card saved-item">
                <Link to={l.link} className="grow"><span className="d-block clamp-2">{l.text}</span><span className="muted small">{l.where} · {relative(m!.at, now)}</span></Link>
                <button className="btn ghost" onClick={() => actions.run((b) => b.toggleSaved(m!.id))}>Remove</button>
              </div>
            ); })}
          </section>
        </div>
      </div>
    </div>
  );
}
