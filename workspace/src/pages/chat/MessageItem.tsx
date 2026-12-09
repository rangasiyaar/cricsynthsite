import { useState } from "react";
import { Link } from "react-router-dom";
import { Avatar } from "../../components/Avatar";
import { actions, useData, useMe } from "../../data/store";
import type { Message } from "../../data/types";
import { fileSize, relative, segments, threadReplies, timeLabel } from "../../lib/chat";

const QUICK = ["👍", "✅", "👀", "🎉", "🙏"];

export function MessageItem({ m, groupStart, threadLink, inThread = false }: { m: Message; groupStart: boolean; threadLink?: string; inThread?: boolean }) {
  const d = useData();
  const me = useMe()!;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.text);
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
    <div className={`msg${groupStart ? " start" : ""}${m.mentions.includes(me.id) ? " mentions-me" : ""}`} role="listitem" tabIndex={-1}>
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
          m.text && (
            <p className="msg-text">
              {segments(m.text, m.mentions, d.people).map((s, i) =>
                s.kind === "mention" ? (
                  <Link key={i} to={`/people/${s.personId}`} className={`mention${s.personId === me.id ? " me" : ""}`}>{s.text}</Link>
                ) : (
                  <span key={i}>{s.text}</span>
                ),
              )}
              {m.editedAt && <span className="muted small"> (edited)</span>}
            </p>
          )
        )}
        {m.attachments?.map((f, i) => (
          <div key={i} className="file-chip static" title="Stored as a name only until file storage is connected">
            📎 {f.name} <span className="muted">{fileSize(f.size)}</span>
          </div>
        ))}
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
      {!editing && (
        <div className="msg-actions" role="toolbar" aria-label="Message actions">
          {QUICK.map((e) => (
            <button key={e} aria-label={`React with ${e}`} onClick={() => actions.toggleReaction(m.id, e)}>{e}</button>
          ))}
          {threadLink && !inThread && <Link to={threadLink} aria-label="Reply in thread" title="Reply in thread">💬</Link>}
          {mine && <button aria-label="Edit message" title="Edit" onClick={() => setEditing(true)}>✎</button>}
          {mine && (
            <button aria-label="Delete message" title="Delete" onClick={() => confirm("Delete this message?") && actions.deleteMessage(m.id)}>🗑</button>
          )}
        </div>
      )}
    </div>
  );
}
