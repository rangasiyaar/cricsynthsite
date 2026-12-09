import { useState } from "react";
import { Avatar } from "../../components/Avatar";
import { Dialog } from "../../components/Dialog";
import { actions, useData, useMe } from "../../data/store";
import { channelNameError, joinableChannels } from "../../lib/chat";

export function NewChannel({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const d = useData();
  const me = useMe()!;
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");
  const [priv, setPriv] = useState(false);
  const [members, setMembers] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const clean = name.trim().toLowerCase().replace(/\s+/g, "-");
  const nameErr = clean ? channelNameError(clean, d.channels) : null;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const c = await actions.createChannel({ name: clean, topic, private: priv, memberIds: members });
      onCreated(c.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create the channel");
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Create a channel"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!clean || !!nameErr || busy} onClick={submit}>
            Create channel
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="ch-name">Name</label>
        <input id="ch-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="for example, match-day" autoFocus aria-describedby="ch-name-help" />
        <span id="ch-name-help" className={`small ${nameErr ? "err" : "muted"}`}>
          {nameErr ?? (clean ? `Will be #${clean}` : "Lowercase letters, numbers and hyphens")}
        </span>
      </div>
      <div className="field">
        <label htmlFor="ch-topic">Topic (optional)</label>
        <input id="ch-topic" className="input" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="What it's for" />
      </div>
      <label className="check">
        <input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} />
        <span>
          <b>Private channel</b>
          <span className="muted small d-block">Only members can see it or join.</span>
        </span>
      </label>
      <div className="field" style={{ marginTop: 14 }}>
        <label>Add people</label>
        <div className="pick-list">
          {d.people
            .filter((p) => p.id !== me.id)
            .map((p) => (
              <label key={p.id} className="pick">
                <input type="checkbox" checked={members.includes(p.id)} onChange={(e) => setMembers((m) => (e.target.checked ? [...m, p.id] : m.filter((x) => x !== p.id)))} />
                <Avatar person={p} size={28} />
                <span className="grow">
                  {p.name} <span className="muted small">· {p.title}</span>
                </span>
              </label>
            ))}
        </div>
      </div>
      {error && <p className="err small">{error}</p>}
    </Dialog>
  );
}

export function NewDm({ onClose, onPick }: { onClose: () => void; onPick: (personId: string) => void }) {
  const d = useData();
  const me = useMe()!;
  const [q, setQ] = useState("");
  const list = d.people.filter((p) => !q || `${p.name} ${p.title}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => (a.id === me.id ? 1 : b.id === me.id ? -1 : a.name.localeCompare(b.name)));
  return (
    <Dialog title="New direct message" onClose={onClose}>
      <input className="input" type="search" placeholder="Search people" aria-label="Search people" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <div className="pick-list" style={{ marginTop: 12 }}>
        {list.map((p) => (
          <button key={p.id} className="pick" onClick={() => onPick(p.id)}>
            <Avatar person={p} size={32} presence />
            <span className="grow" style={{ textAlign: "left" }}>
              {p.name}
              {p.id === me.id && " (you, for notes)"}
              <span className="muted small d-block">{p.title}</span>
            </span>
          </button>
        ))}
        {!list.length && <p className="muted small">No one matches.</p>}
      </div>
    </Dialog>
  );
}

export function BrowseChannels({ onClose, onOpen }: { onClose: () => void; onOpen: (id: string) => void }) {
  const d = useData();
  const me = useMe()!;
  const list = joinableChannels(d.channels, me.id);
  return (
    <Dialog title="Browse channels" onClose={onClose}>
      {!list.length && <p className="muted">You're in every public channel.</p>}
      <div className="pick-list">
        {list.map((c) => (
          <div key={c.id} className="pick">
            <span className="grow">
              <b>#{c.name}</b>
              <span className="muted small d-block">
                {c.topic ?? "No topic"} · {c.memberIds.length} members
              </span>
            </span>
            <button
              className="btn"
              onClick={async () => {
                await actions.joinChannel(c.id);
                onOpen(c.id);
              }}
            >
              Join
            </button>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
