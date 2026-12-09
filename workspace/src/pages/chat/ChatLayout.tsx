import { useMemo, useState } from "react";
import { NavLink, Outlet, useMatch, useNavigate } from "react-router-dom";
import { Avatar } from "../../components/Avatar";
import { Icon } from "../../components/Icon";
import { actions, useData, useMe } from "../../data/store";
import { announcementFor, channelLabel, dmPartner, mentionCount, myChannels, unreadCount } from "../../lib/chat";
import { BrowseChannels, NewChannel, NewDm } from "./ChatDialogs";

export function ChatLayout() {
  const d = useData();
  const me = useMe()!;
  const nav = useNavigate();
  const open = useMatch("/chat/:id/*");
  const [filter, setFilter] = useState("");
  const [dialog, setDialog] = useState<null | "channel" | "dm" | "browse">(null);

  const reads = d.reads[me.id] ?? {};
  const mine = useMemo(() => myChannels(d.channels, me.id), [d.channels, me.id]);
  const q = filter.trim().toLowerCase();
  const match = (label: string) => !q || label.toLowerCase().includes(q);
  const channels = mine.filter((c) => c.kind === "channel" && !c.archived && match(c.name!)).sort((a, b) => a.name!.localeCompare(b.name!));
  const archived = mine.filter((c) => c.kind === "channel" && c.archived && match(c.name!));
  const savedCount = (d.saved[me.id] ?? []).length;
  const dueReminders = d.reminders.filter((r) => r.personId === me.id && !r.done && r.at <= new Date().toISOString()).length;
  const lastAt = (id: string) => d.messages.reduce((t, m) => (m.channelId === id && m.at > t ? m.at : t), "");
  const dms = mine
    .filter((c) => c.kind === "dm" && match(channelLabel(c, me.id, d.people)))
    .sort((a, b) => lastAt(b.id).localeCompare(lastAt(a.id)));
  const unreadAnn = d.announcements.filter((a) => announcementFor(a, me) && !a.readBy[me.id]).length;

  return (
    <div className={`chat${open ? " has-open" : ""}`}>
      <aside className="chat-list" aria-label="Conversations">
        <div className="chat-list-head">
          <h1>Chat</h1>
          <button className="icon-btn" aria-label="New direct message" title="New direct message" onClick={() => setDialog("dm")}>
            <Icon name="chat" size={18} />
          </button>
        </div>
        <input className="input" type="search" placeholder="Find a conversation" aria-label="Find a conversation" value={filter} onChange={(e) => setFilter(e.target.value)} />

        <nav className="chat-nav">
          <NavLink to="/chat/announcements" className="chat-item">
            <span className="chat-ico" aria-hidden="true">
              <Icon name="bell" size={16} />
            </span>
            <span className="grow">Announcements</span>
            {unreadAnn > 0 && <span className="badge">{unreadAnn}</span>}
          </NavLink>
          <NavLink to="/chat/saved" className="chat-item">
            <span className="chat-ico" aria-hidden="true">🔖</span>
            <span className="grow">Saved and reminders</span>
            {dueReminders > 0 ? <span className="badge">{dueReminders}</span> : savedCount > 0 ? <span className="badge quiet">{savedCount}</span> : null}
          </NavLink>

          <div className="chat-sec">
            <span>Channels</span>
            <span>
              <button className="link-btn" onClick={() => setDialog("browse")}>
                Browse
              </button>
              <button className="link-btn" aria-label="Create a channel" onClick={() => setDialog("channel")}>
                + New
              </button>
            </span>
          </div>
          {channels.map((c) => {
            const u = unreadCount(d.messages, c.id, reads[c.id], me.id);
            const at = mentionCount(d.messages, c.id, reads[c.id], me.id);
            return (
              <NavLink key={c.id} to={`/chat/${c.id}`} className={`chat-item${u ? " unread" : ""}`}>
                <span className="chat-ico" aria-hidden="true">
                  {c.private ? "🔒" : "#"}
                </span>
                <span className="grow">{c.name}</span>
                {at > 0 ? <span className="badge" aria-label={`${at} mentions`}>{at}</span> : u > 0 ? <span className="badge quiet" aria-label={`${u} unread`}>{u}</span> : null}
              </NavLink>
            );
          })}

          <div className="chat-sec">
            <span>Direct messages</span>
            <button className="link-btn" onClick={() => setDialog("dm")}>
              + New
            </button>
          </div>
          {dms.map((c) => {
            const p = dmPartner(c, me.id, d.people);
            const u = unreadCount(d.messages, c.id, reads[c.id], me.id);
            return (
              <NavLink key={c.id} to={`/chat/${c.id}`} className={`chat-item${u ? " unread" : ""}`}>
                {c.memberIds.length > 2 ? <span className="chat-ico" aria-hidden="true">👥</span> : p && <Avatar person={p} size={24} presence />}
                <span className="grow">{channelLabel(c, me.id, d.people)}</span>
                {u > 0 && <span className="badge">{u}</span>}
              </NavLink>
            );
          })}
          {archived.length > 0 && (
            <details className="archived">
              <summary className="chat-sec">Archived ({archived.length})</summary>
              {archived.map((c) => (
                <NavLink key={c.id} to={`/chat/${c.id}`} className="chat-item"><span className="chat-ico" aria-hidden="true">🗄</span><span className="grow">{c.name}</span></NavLink>
              ))}
            </details>
          )}
          {q && !channels.length && !dms.length && <p className="muted small" style={{ padding: "8px 10px" }}>No conversations match.</p>}
        </nav>
      </aside>

      <section className="chat-main">
        <Outlet />
      </section>

      {dialog === "channel" && <NewChannel onClose={() => setDialog(null)} onCreated={(id) => { setDialog(null); nav(`/chat/${id}`); }} />}
      {dialog === "dm" && (
        <NewDm
          onClose={() => setDialog(null)}
          onPick={async (pids) => {
            const c = await actions.openDm(pids);
            setDialog(null);
            nav(`/chat/${c.id}`);
          }}
        />
      )}
      {dialog === "browse" && <BrowseChannels onClose={() => setDialog(null)} onOpen={(id) => { setDialog(null); nav(`/chat/${id}`); }} />}
    </div>
  );
}

export function ChatIndex() {
  return (
    <div className="empty chat-empty">
      <h2>Pick a conversation</h2>
      <p>Choose a channel or a person on the left, or start a new direct message.</p>
    </div>
  );
}
