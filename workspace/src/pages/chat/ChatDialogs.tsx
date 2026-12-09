import { useState } from "react";
import { Avatar } from "../../components/Avatar";
import { Dialog } from "../../components/Dialog";
import { actions, useData, useMe } from "../../data/store";
import { channelNameError, joinableChannels } from "../../lib/chat";
import { can } from "../../lib/permissions";
import { useNavigate } from "react-router-dom";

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

export function NewDm({ onClose, onPick }: { onClose: () => void; onPick: (personIds: string[]) => void }) {
  const d = useData();
  const me = useMe()!;
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const list = d.people
    .filter((p) => !p.deactivated && (!q || `${p.name} ${p.title}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => (a.id === me.id ? 1 : b.id === me.id ? -1 : a.name.localeCompare(b.name)));
  const toggle = (id: string) => setPicked((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  return (
    <Dialog title="New message" onClose={onClose}
      footer={<><span className="muted small grow">{picked.length > 1 ? `Group message with ${picked.length} people` : "Pick one person, or several for a group"}</span>
        <button className="btn primary" disabled={!picked.length || picked.length > 8} onClick={() => onPick(picked)}>Open</button></>}>
      <input className="input" type="search" placeholder="Search people" aria-label="Search people" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <div className="pick-list" style={{ marginTop: 12 }}>
        {list.map((p) => (
          <label key={p.id} className="pick">
            <input type="checkbox" checked={picked.includes(p.id)} onChange={() => toggle(p.id)} />
            <Avatar person={p} size={32} presence />
            <span className="grow" style={{ textAlign: "left" }}>
              {p.name}{p.id === me.id && " (you, for notes)"}
              <span className="muted small d-block">{p.title}</span>
            </span>
          </label>
        ))}
        {!list.length && <p className="muted small">No one matches.</p>}
      </div>
    </Dialog>
  );
}

export function ChannelSettings({ channelId, onClose }: { channelId: string; onClose: () => void }) {
  const d = useData();
  const me = useMe()!;
  const nav = useNavigate();
  const c = d.channels.find((x) => x.id === channelId)!;
  const manager = c.createdBy === me.id || can(me, "admin.manage");
  const [name, setName] = useState(c.name ?? "");
  const [topic, setTopic] = useState(c.topic ?? "");
  const [add, setAdd] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); return true; } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save"); return false; } };
  const members = d.people.filter((p) => c.memberIds.includes(p.id));
  const others = d.people.filter((p) => !c.memberIds.includes(p.id) && !p.deactivated);
  return (
    <Dialog title={`#${c.name} settings`} onClose={onClose} wide
      footer={<><button className="btn" onClick={onClose}>Close</button>
        <button className="btn primary" onClick={async () => { if (await run(() => actions.run((b) => b.updateChannel(c.id, { ...(manager ? { name } : {}), topic })))) onClose(); }}>Save</button></>}>
      <div className="form-grid">
        <div className="field"><label htmlFor="cs-name">Name</label><input id="cs-name" className="input" value={name} onChange={(e) => setName(e.target.value)} disabled={!manager} /></div>
        <div className="field"><label htmlFor="cs-topic">Topic</label><input id="cs-topic" className="input" value={topic} onChange={(e) => setTopic(e.target.value)} /></div>
      </div>
      <div className="field">
        <label>Members ({members.length})</label>
        <div className="pick-list">
          {members.map((p) => (
            <div key={p.id} className="pick">
              <Avatar person={p} size={28} /> <span className="grow">{p.name}{p.id === c.createdBy && <span className="muted small"> · created the channel</span>}</span>
              {manager && p.id !== c.createdBy && <button className="link-btn" onClick={() => run(() => actions.run((b) => b.updateChannel(c.id, { removeMembers: [p.id] })))}>Remove</button>}
            </div>
          ))}
        </div>
        <div className="row-gap" style={{ marginTop: 8 }}>
          <select className="input" aria-label="Add a member" value={add} onChange={(e) => setAdd(e.target.value)}>
            <option value="">Add someone…</option>
            {others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button className="btn" disabled={!add} onClick={async () => { if (await run(() => actions.run((b) => b.updateChannel(c.id, { addMembers: [add] })))) setAdd(""); }}>Add</button>
        </div>
      </div>
      <div className="row-gap wrap" style={{ marginTop: 8 }}>
        {c.name !== "general" && <button className="btn" onClick={async () => { if (confirm(`Leave #${c.name}?`) && (await run(() => actions.run((b) => b.leaveChannel(c.id))))) { onClose(); nav("/chat"); } }}>Leave channel</button>}
        {manager && c.name !== "general" && (
          <button className="btn danger" onClick={async () => { if (confirm(c.archived ? `Unarchive #${c.name}?` : `Archive #${c.name}? It becomes read-only.`) && (await run(() => actions.run((b) => b.updateChannel(c.id, { archived: !c.archived }))))) onClose(); }}>
            {c.archived ? "Unarchive" : "Archive channel"}
          </button>
        )}
      </div>
      {err && <p className="err small">{err}</p>}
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
