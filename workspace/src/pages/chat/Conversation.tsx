import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Avatar } from "../../components/Avatar";
import { actions, useData, useMe } from "../../data/store";
import { channelLabel, dayKey, dayLabel, dmPartner, startsGroup, threadReplies, topLevel } from "../../lib/chat";
import { Composer } from "./Composer";
import { ChannelSettings } from "./ChatDialogs";
import { timeLabel } from "../../lib/chat";
import { MessageItem } from "./MessageItem";

export function Conversation() {
  const { channelId = "", threadId } = useParams();
  const d = useData();
  const me = useMe()!;
  const ch = d.channels.find((c) => c.id === channelId);
  const list = ch ? topLevel(d.messages, ch.id) : [];
  const scroller = useRef<HTMLDivElement>(null);
  const lastAt = list.at(-1)?.at;
  const member = !!ch?.memberIds.includes(me.id);
  const canSee = !!ch && (member || (ch.kind === "channel" && !ch.private));
  const [panel, setPanel] = useState<null | "pins">(null);
  const [settings, setSettings] = useState(false);

  // Keep the newest message in view, and mark the conversation read while it is open.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [channelId, list.length]);
  useEffect(() => {
    if (member && lastAt) actions.markRead(channelId, lastAt);
  }, [channelId, lastAt, member]);

  if (!ch || !canSee) {
    return (
      <div className="empty chat-empty">
        <h2>Conversation not found</h2>
        <p>
          It may be private or deleted. <Link to="/chat">Back to chat</Link>
        </p>
      </div>
    );
  }

  const label = channelLabel(ch, me.id, d.people);
  const partner = ch.kind === "dm" ? dmPartner(ch, me.id, d.people) : undefined;
  const root = threadId ? d.messages.find((m) => m.id === threadId && m.channelId === ch.id && !m.threadOf) : undefined;
  const pins = d.messages.filter((m) => m.channelId === ch.id && m.pinnedBy).sort((a, b) => b.at.localeCompare(a.at));
  const myScheduled = d.scheduled.filter((x) => x.channelId === ch.id && x.authorId === me.id).sort((a, b) => a.sendAt.localeCompare(b.sendAt));
  const dnd = partner?.dndUntil && partner.dndUntil > new Date().toISOString();

  return (
    <div className={`convo${root || panel ? " with-thread" : ""}`}>
      <div className="convo-pane">
        <header className="convo-head">
          <Link to="/chat" className="icon-btn back-btn" aria-label="Back to conversations">‹</Link>
          {partner && <Avatar person={partner} size={32} presence />}
          <div className="grow">
            <h2>{label}</h2>
            <p className="muted small">
              {ch.archived && "Archived · "}
              {ch.kind === "channel" ? `${ch.memberIds.length} members${ch.topic ? " · " + ch.topic : ""}` : ch.memberIds.length > 2 ? `${ch.memberIds.length} people` : dnd ? `Do not disturb until ${timeLabel(partner!.dndUntil!)}` : partner?.status ?? partner?.title}
            </p>
          </div>
          <button className={`btn${panel === "pins" ? " primary" : ""}`} aria-pressed={panel === "pins"} onClick={() => setPanel(panel === "pins" ? null : "pins")} title="Pinned messages">📌 {pins.length}</button>
          {!ch.archived && <Link to={`/meet?with=${ch.id}`} className="btn" title="Start a call in this conversation">Call</Link>}
          {ch.kind === "channel" && member && <button className="btn" aria-label="Channel settings" title="Channel settings" onClick={() => setSettings(true)}>⚙</button>}
        </header>

        <div className="msg-list" ref={scroller} role="list" aria-label={`Messages in ${label}`}>
          {list.length === 0 && (
            <div className="empty">
              <p>{ch.kind === "dm" ? `This is the start of your conversation with ${partner?.first ?? "them"}.` : `This is the start of ${label}.`}</p>
            </div>
          )}
          {list.map((m, i) => {
            const prev = list[i - 1];
            const newDay = !prev || dayKey(prev.at) !== dayKey(m.at);
            return (
              <Fragment key={m.id}>
                {newDay && (
                  <div className="day-sep" role="separator">
                    <span>{dayLabel(m.at)}</span>
                  </div>
                )}
                <MessageItem m={m} groupStart={newDay || startsGroup(prev, m)} threadLink={`/chat/${ch.id}/${m.id}`} />
              </Fragment>
            );
          })}
        </div>

        {myScheduled.length > 0 && (
          <div className="sched-bar">
            {myScheduled.map((x) => (
              <div key={x.id} className="sched">
                <span>🕒 Sends {new Date(x.sendAt).toLocaleString("en-IN", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}: <span className="muted">{x.text.slice(0, 80)}</span></span>
                <button className="link-btn" onClick={() => actions.run((b) => b.cancelScheduled(x.id))}>Cancel</button>
              </div>
            ))}
          </div>
        )}
        {ch.archived ? (
          <div className="join-bar"><span>This channel is archived and read-only.</span></div>
        ) : member ? (
          <Composer channelId={ch.id} memberIds={ch.memberIds} placeholder={`Message ${label}`} isChannel={ch.kind === "channel"} />
        ) : (
          <div className="join-bar">
            <span>You're viewing {label}.</span>
            <button className="btn primary" onClick={() => actions.joinChannel(ch.id)}>
              Join channel
            </button>
          </div>
        )}
      </div>

      {panel === "pins" && !root && (
        <aside className="thread-pane" aria-label="Pinned messages">
          <header className="convo-head">
            <div className="grow"><h2>Pinned</h2><p className="muted small">{label}</p></div>
            <button className="icon-btn" aria-label="Close pinned messages" onClick={() => setPanel(null)}>✕</button>
          </header>
          <div className="msg-list" role="list">
            {pins.length === 0 && <p className="muted" style={{ padding: "0 20px" }}>Nothing pinned yet. Use ⋯ on a message to pin it.</p>}
            {pins.map((m) => <MessageItem key={m.id} m={m} groupStart readOnly />)}
          </div>
        </aside>
      )}
      {settings && <ChannelSettings channelId={ch.id} onClose={() => setSettings(false)} />}
      {root && (
        <aside className="thread-pane" aria-label="Thread">
          <header className="convo-head">
            <div className="grow">
              <h2>Thread</h2>
              <p className="muted small">{label}</p>
            </div>
            <Link to={`/chat/${ch.id}`} className="icon-btn" aria-label="Close thread">✕</Link>
          </header>
          <div className="msg-list" role="list" aria-label="Thread messages">
            <MessageItem m={root} groupStart inThread />
            <div className="day-sep" role="separator">
              <span>{threadReplies(d.messages, root.id).length} replies</span>
            </div>
            {threadReplies(d.messages, root.id).map((m, i, arr) => (
              <MessageItem key={m.id} m={m} groupStart={startsGroup(arr[i - 1], m)} inThread />
            ))}
          </div>
          {member && !ch.archived && <Composer channelId={ch.id} threadOf={root.id} memberIds={ch.memberIds} placeholder="Reply in thread" isChannel={ch.kind === "channel"} />}
        </aside>
      )}
    </div>
  );
}
