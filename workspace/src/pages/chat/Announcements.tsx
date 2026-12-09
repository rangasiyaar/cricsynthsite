import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Avatar } from "../../components/Avatar";
import { Dialog } from "../../components/Dialog";
import { actions, useData, useMe } from "../../data/store";
import type { Announcement, Person } from "../../data/types";
import { announcementFor, relative } from "../../lib/chat";
import { can } from "../../lib/permissions";

function audienceOf(a: Announcement, people: Person[]): Person[] {
  return people.filter((p) => announcementFor(a, p));
}

export function Announcements() {
  const { id } = useParams();
  const d = useData();
  const me = useMe()!;
  const nav = useNavigate();
  const [composing, setComposing] = useState(false);
  const list = d.announcements
    .filter((a) => announcementFor(a, me) || a.authorId === me.id)
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.at.localeCompare(a.at));
  const open = id ? list.find((a) => a.id === id) : undefined;

  useEffect(() => {
    if (open) actions.markAnnouncementRead(open.id);
  }, [open?.id]);

  return (
    <div className="convo">
      <div className="convo-pane">
        <header className="convo-head">
          <Link to={open ? "/chat/announcements" : "/chat"} className="icon-btn back-btn" aria-label="Back">‹</Link>
          <div className="grow">
            <h2>Announcements</h2>
            <p className="muted small">Company and team news, with who has read it</p>
          </div>
          {can(me, "announcements.post") && (
            <button className="btn primary" onClick={() => setComposing(true)}>
              New announcement
            </button>
          )}
        </header>

        <div className="msg-list">
          {open ? (
            <AnnouncementDetail a={open} />
          ) : (
            <ul className="ann-list">
              {list.map((a) => {
                const author = d.people.find((p) => p.id === a.authorId);
                const unread = !a.readBy[me.id];
                return (
                  <li key={a.id}>
                    <Link to={`/chat/announcements/${a.id}`} className={`ann-card${unread ? " unread" : ""}`}>
                      <div className="ann-top">
                        {a.pinned && <span className="chip accent">Pinned</span>}
                        <span className="chip">{a.audience === "all" ? "Everyone" : d.teams.find((t) => t.id === a.audience)?.name}</span>
                        {unread && <span className="chip bad">New</span>}
                      </div>
                      <h3>{a.title}</h3>
                      <p className="muted clamp-2">{a.body}</p>
                      <div className="ann-foot muted small">
                        {author && <Avatar person={author} size={22} />} {author?.name} · {relative(a.at)} · read by {Object.keys(a.readBy).length} of {audienceOf(a, d.people).length}
                      </div>
                    </Link>
                  </li>
                );
              })}
              {!list.length && <li className="empty">No announcements yet.</li>}
            </ul>
          )}
        </div>
      </div>
      {composing && (
        <NewAnnouncement
          onClose={() => setComposing(false)}
          onPosted={(aid) => {
            setComposing(false);
            nav(`/chat/announcements/${aid}`);
          }}
        />
      )}
    </div>
  );
}

function AnnouncementDetail({ a }: { a: Announcement }) {
  const d = useData();
  const author = d.people.find((p) => p.id === a.authorId);
  const audience = audienceOf(a, d.people);
  const read = audience.filter((p) => a.readBy[p.id]);
  const unread = audience.filter((p) => !a.readBy[p.id]);
  const [showWho, setShowWho] = useState(false);
  return (
    <article className="ann-detail">
      <div className="ann-top">
        {a.pinned && <span className="chip accent">Pinned</span>}
        <span className="chip">{a.audience === "all" ? "Everyone" : d.teams.find((t) => t.id === a.audience)?.name}</span>
      </div>
      <h1>{a.title}</h1>
      <div className="ann-foot muted small">
        {author && <Avatar person={author} size={24} />} {author?.name} · {new Date(a.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
      </div>
      <p className="ann-body">{a.body}</p>
      <div className="card" style={{ marginTop: 20 }}>
        <div className="row-gap" style={{ justifyContent: "space-between" }}>
          <b>
            Read by {read.length} of {audience.length}
          </b>
          <button className="link-btn" aria-expanded={showWho} onClick={() => setShowWho((s) => !s)}>
            {showWho ? "Hide" : "Show who"}
          </button>
        </div>
        <div className="meter" role="img" aria-label={`${Math.round((read.length / Math.max(audience.length, 1)) * 100)}% read`}>
          <span style={{ width: `${(read.length / Math.max(audience.length, 1)) * 100}%` }} />
        </div>
        {showWho && (
          <div className="who-grid">
            <div>
              <div className="sec-title">Read</div>
              {read.map((p) => (
                <div key={p.id} className="who">
                  <Avatar person={p} size={24} /> {p.name}
                </div>
              ))}
            </div>
            <div>
              <div className="sec-title">Not yet</div>
              {unread.map((p) => (
                <div key={p.id} className="who">
                  <Avatar person={p} size={24} /> {p.name}
                </div>
              ))}
              {!unread.length && <p className="muted small">Everyone has read it.</p>}
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

function NewAnnouncement({ onClose, onPosted }: { onClose: () => void; onPosted: (id: string) => void }) {
  const d = useData();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState("all");
  const [pinned, setPinned] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      title="New announcement"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={busy || !title.trim() || !body.trim()}
            onClick={async () => {
              setBusy(true);
              try {
                const a = await actions.postAnnouncement({ title, body, audience, pinned });
                onPosted(a.id);
              } catch (e) {
                setError(e instanceof Error ? e.message : "Couldn't post");
                setBusy(false);
              }
            }}
          >
            Post
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="an-title">Title</label>
        <input id="an-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} autoFocus />
      </div>
      <div className="field">
        <label htmlFor="an-body">Message</label>
        <textarea id="an-body" className="input" value={body} onChange={(e) => setBody(e.target.value)} rows={6} />
      </div>
      <div className="field">
        <label htmlFor="an-aud">Who it's for</label>
        <select id="an-aud" className="input" value={audience} onChange={(e) => setAudience(e.target.value)}>
          <option value="all">Everyone</option>
          {d.teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      <label className="check">
        <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
        <span>Pin to the top</span>
      </label>
      {error && <p className="err small">{error}</p>}
    </Dialog>
  );
}
