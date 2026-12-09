import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Avatar } from "../../components/Avatar";
import { actions, useData, useMe } from "../../data/store";
import type { Message } from "../../data/types";
import { AttachmentView } from "../../components/AttachmentView";
import { mentionsMe, relative, threadReplies, timeLabel } from "../../lib/chat";
import { renderMarkup } from "../../lib/markup";

const QUICK = ["👍", "✅", "👀", "🎉", "🙏"];

export function MessageItem({ m, groupStart, threadLink, inThread = false, readOnly = false }: { m: Message; groupStart: boolean; threadLink?: string; inThread?: boolean; readOnly?: boolean }) {
  const d = useData();
  const me = useMe()!;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.text);
  const [menu, setMenu] = useState(false);
  const saved = (d.saved[me.id] ?? []).includes(m.id);
  const author = d.people.find((p) => p.id === m.authorId);
  const replies = inThread || m.threadOf ? [] : threadReplies(d.messages, m.id);
  const mine = m.authorId === me.id;

  if (m.system) {
    return (
      <div className="msg system" role="listitem">
        <span className="sys-ico" aria-hidden="true">⚑</span>
        <span>{m.text}</span>
        <time className="muted small" dateTime={m.at}>{timeLabel(m.at)}</time>
      </div>
    );
  }

  const saveEdit = async () => {
    if (draft.trim() && draft !== m.text) await actions.editMessage(m.id, draft);
    setEditing(false);
  };

  return (
    <div className={`msg${groupStart ? " start" : ""}${mentionsMe(m, me.id) && m.authorId !== me.id ? " mentions-me" : ""}${m.pinnedBy ? " pinned" : ""}`} role="listitem" tabIndex={-1}>
      <div className="msg-gutter">
        {groupStart && author ? <Avatar person={author} size={36} /> : <time className="msg-hover-time" dateTime={m.at}>{timeLabel(m.at)}</time>}
      </div>
      <div className="msg-body">
        {groupStart && (
          <div className="msg-meta">
            <Link to={`/people/${m.authorId}`} className="msg-author">{author?.name ?? "Former member"}</Link>
            <time className="muted small" dateTime={m.at} title={new Date(m.at).toLocaleString("en-IN")}>{timeLabel(m.at)}</time>
          </div>
        )}
        {editing ? (
          <div className="msg-edit">
            <textarea className="input" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); saveEdit(); }
                if (e.key === "Escape") { setDraft(m.text); setEditing(false); }
              }} />
            <div className="row-gap">
              <button className="btn" onClick={() => { setDraft(m.text); setEditing(false); }}>Cancel</button>
              <button className="btn primary" onClick={saveEdit}>Save</button>
            </div>
          </div>
        ) : (
          m.text && !m.poll && (
            <div className="msg-text">
              {renderMarkup(m.text, { mentions: m.mentions, people: d.people, meId: me.id })}
              {m.editedAt && <span className="muted small"> (edited)</span>}
            </div>
          )
        )}
        {m.pinnedBy && <div className="pin-mark small">📌 Pinned by {m.pinnedBy === me.id ? "you" : d.people.find((p) => p.id === m.pinnedBy)?.first}</div>}
        {m.poll && <PollView m={m} />}
        {m.attachments && m.attachments.length > 0 && <div className="attach-row">{m.attachments.map((f, i) => <AttachmentView key={i} a={f} />)}</div>}
        {Object.keys(m.reactions).length > 0 && (
          <div className="reactions">
            {Object.entries(m.reactions).map(([emoji, who]) => (
              <button
                key={emoji}
                className={`reaction${who.includes(me.id) ? " on" : ""}`}
                aria-pressed={who.includes(me.id)}
                aria-label={`${emoji} ${who.length}, ${who.map((id) => d.people.find((p) => p.id === id)?.first ?? "someone").join(", ")}`}
                title={who.map((id) => d.people.find((p) => p.id === id)?.name).join(", ")}
                onClick={() => actions.toggleReaction(m.id, emoji)}
              >
                {emoji} <span className="num">{who.length}</span>
              </button>
            ))}
          </div>
        )}
        {replies.length > 0 && threadLink && (
          <Link to={threadLink} className="thread-link">
            {replies.length} {replies.length === 1 ? "reply" : "replies"} <span className="muted">· last {relative(replies[replies.length - 1].at)}</span>
          </Link>
        )}
      </div>
      {!editing && !readOnly && (
        <div className="msg-actions" role="toolbar" aria-label="Message actions">
          {QUICK.map((e) => (
            <button key={e} aria-label={`React with ${e}`} onClick={() => actions.toggleReaction(m.id, e)}>{e}</button>
          ))}
          {threadLink && !inThread && <Link to={threadLink} aria-label="Reply in thread" title="Reply in thread">💬</Link>}
          <MoreMenu open={menu} setOpen={setMenu} items={[
            { label: saved ? "Remove from saved" : "Save for later", run: () => actions.run((b) => b.toggleSaved(m.id)) },
            { label: m.pinnedBy ? "Unpin" : "Pin to conversation", run: () => actions.run((b) => b.pinMessage(m.id, !m.pinnedBy)) },
            { label: "Remind me in 20 minutes", run: () => actions.run((b) => b.addReminder(m.id, new Date(Date.now() + 20 * 60_000).toISOString())) },
            { label: "Remind me in 1 hour", run: () => actions.run((b) => b.addReminder(m.id, new Date(Date.now() + 3600_000).toISOString())) },
            { label: "Remind me tomorrow at 9 am", run: () => actions.run((b) => b.addReminder(m.id, tomorrowNine())) },
            { label: "Copy text", run: () => navigator.clipboard?.writeText(m.text) },
            ...(mine && !m.poll ? [{ label: "Edit", run: () => setEditing(true) }] : []),
            ...(mine ? [{ label: "Delete", danger: true, run: () => { if (confirm("Delete this message?")) return actions.deleteMessage(m.id); } }] : []),
          ]} />
        </div>
      )}
    </div>
  );
}

/** 9 am India time tomorrow. */
function tomorrowNine(): string {
  const ist = new Date(Date.now() + 5.5 * 3600_000);
  ist.setUTCDate(ist.getUTCDate() + 1);
  ist.setUTCHours(9, 0, 0, 0);
  return new Date(ist.getTime() - 5.5 * 3600_000).toISOString();
}

function MoreMenu({ open, setOpen, items }: { open: boolean; setOpen: (o: boolean) => void; items: { label: string; run: () => unknown; danger?: boolean }[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className="menu-wrap" ref={ref}>
      <button aria-label="More actions" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>⋯</button>
      {open && (
        <div className="menu msg-menu" role="menu">
          {items.map((it) => (
            <button key={it.label} role="menuitem" className={it.danger ? "err" : ""} onClick={async () => { setOpen(false); await it.run(); }}>{it.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

function PollView({ m }: { m: Message }) {
  const d = useData();
  const me = useMe()!;
  const poll = m.poll!;
  const total = new Set(poll.options.flatMap((o) => o.votes)).size;
  const voted = poll.options.some((o) => o.votes.includes(me.id));
  return (
    <div className="poll" role="group" aria-label={`Poll: ${poll.question}`}>
      <div className="poll-q"><b>📊 {poll.question}</b>{poll.multi && <span className="muted small"> · pick any</span>}{poll.closed && <span className="chip" style={{ marginLeft: 6 }}>Closed</span>}</div>
      {poll.options.map((o, i) => {
        const pct = total ? Math.round((o.votes.length / total) * 100) : 0;
        const mine = o.votes.includes(me.id);
        return (
          <button key={i} className={`poll-opt${mine ? " on" : ""}`} disabled={poll.closed} aria-pressed={mine}
            title={o.votes.map((id) => d.people.find((p) => p.id === id)?.name).join(", ")}
            onClick={() => actions.run((b) => b.votePoll(m.id, i))}>
            <span className="poll-bar" style={{ width: voted || poll.closed ? `${pct}%` : 0 }} />
            <span className="poll-text">{mine ? "✓ " : ""}{o.text}</span>
            {(voted || poll.closed) && <span className="poll-num num">{o.votes.length} · {pct}%</span>}
          </button>
        );
      })}
      <div className="muted small">{total} {total === 1 ? "vote" : "votes"}{!voted && !poll.closed && " · vote to see results"}
        {m.authorId === me.id && !poll.closed && <> · <button className="link-btn" onClick={() => actions.run((b) => b.closePoll(m.id))}>Close poll</button></>}
      </div>
    </div>
  );
}
