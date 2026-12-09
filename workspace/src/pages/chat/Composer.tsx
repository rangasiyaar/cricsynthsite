import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Avatar } from "../../components/Avatar";
import { Dialog } from "../../components/Dialog";
import { actions, useData } from "../../data/store";
import type { Attachment } from "../../data/types";
import { putBlob } from "../../lib/blobs";
import { fileSize, findMentions } from "../../lib/chat";

const MAX_FILE = 5 * 1024 * 1024;

type Suggestion = { key: string; label: string; insert: string; sub?: string; personId?: string };

export function Composer({ channelId, threadOf, placeholder, memberIds, isChannel = false }: { channelId: string; threadOf?: string; placeholder: string; memberIds: string[]; isChannel?: boolean }) {
  const d = useData();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mention, setMention] = useState<{ q: string; start: number; index: number } | null>(null);
  const [dialog, setDialog] = useState<null | "poll" | "schedule">(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const caretAfter = useRef<[number, number] | null>(null);

  useLayoutEffect(() => {
    if (caretAfter.current && ta.current) {
      ta.current.focus();
      ta.current.setSelectionRange(...caretAfter.current);
      caretAfter.current = null;
      ta.current.style.height = "auto";
      ta.current.style.height = Math.min(ta.current.scrollHeight, 180) + "px";
    }
  }, [text]);

  const suggestions: Suggestion[] = mention
    ? [
        ...(isChannel ? [
          { key: "@channel", label: "@channel", insert: "@channel", sub: "Everyone in this channel" },
          { key: "@here", label: "@here", insert: "@here", sub: "Everyone online now" },
        ] : []).filter((s) => s.label.slice(1).startsWith(mention.q.toLowerCase())),
        ...d.people
          .filter((p) => memberIds.includes(p.id) && !p.deactivated && p.name.toLowerCase().includes(mention.q.toLowerCase()))
          .map((p) => ({ key: p.id, label: p.name, insert: "@" + p.name, sub: p.title, personId: p.id })),
      ].slice(0, 7)
    : [];

  const updateMention = (value: string, caret: number) => {
    const m = /(^|\s)@([A-Za-z]*)$/.exec(value.slice(0, caret));
    setMention(m ? { q: m[2], start: caret - m[2].length - 1, index: 0 } : null);
  };

  const pick = (s: Suggestion) => {
    if (!mention || !ta.current) return;
    const caret = ta.current.selectionStart;
    const pos = mention.start + s.insert.length + 1;
    caretAfter.current = [pos, pos];
    setText(text.slice(0, mention.start) + s.insert + " " + text.slice(caret));
    setMention(null);
  };

  /** Wraps the selection in formatting marks, or inserts them around the caret. */
  const wrap = (before: string, after = before, linePrefix = false) => {
    const el = ta.current;
    if (!el) return;
    const [a, b] = [el.selectionStart, el.selectionEnd];
    if (linePrefix) {
      const start = text.lastIndexOf("\n", a - 1) + 1;
      caretAfter.current = [b + before.length, b + before.length];
      setText(text.slice(0, start) + before + text.slice(start));
      return;
    }
    const sel = text.slice(a, b);
    caretAfter.current = sel ? [a, b + before.length + after.length] : [a + before.length, a + before.length];
    setText(text.slice(0, a) + before + sel + after + text.slice(b));
  };

  const send = async () => {
    if (busy || (!text.trim() && !files.length)) return;
    setBusy(true);
    setError(null);
    try {
      await actions.sendMessage({ channelId, text, threadOf, mentions: findMentions(text, d.people), attachments: files });
      setText("");
      setFiles([]);
      if (ta.current) ta.current.style.height = "auto";
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send the message");
    } finally {
      setBusy(false);
      ta.current?.focus();
    }
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mention && suggestions.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        setMention({ ...mention, index: (mention.index + step + suggestions.length) % suggestions.length });
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pick(suggestions[mention.index]);
        return;
      }
      if (e.key === "Escape") {
        setMention(null);
        return;
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") { e.preventDefault(); wrap("**"); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "i") { e.preventDefault(); wrap("*"); return; }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  const addFiles = async (list: File[]) => {
    const tooBig = list.find((f) => f.size > MAX_FILE);
    if (tooBig) setError(`${tooBig.name} is over 5 MB`);
    for (const f of list.filter((x) => x.size <= MAX_FILE)) {
      try {
        const blobId = await putBlob(f);
        setFiles((x) => [...x, { name: f.name, size: f.size, type: f.type || "application/octet-stream", blobId }]);
      } catch {
        setFiles((x) => [...x, { name: f.name, size: f.size, type: f.type }]);
      }
    }
  };

  return (
    <div className="composer"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); addFiles([...e.dataTransfer.files]); }}>
      {mention && suggestions.length > 0 && (
        <ul className="mention-pop" role="listbox" aria-label="Mention someone">
          {suggestions.map((s, i) => (
            <li key={s.key} role="option" aria-selected={i === mention.index}>
              <button onMouseDown={(e) => { e.preventDefault(); pick(s); }}>
                {s.personId ? <Avatar person={d.people.find((p) => p.id === s.personId)!} size={24} /> : <span className="avatar" style={{ width: 24, height: 24, fontSize: 12 }}>@</span>}
                {s.label} <span className="muted small">{s.sub}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {files.length > 0 && (
        <div className="file-row">
          {files.map((f, i) => (
            <span key={i} className="file-chip">
              📎 {f.name} <span className="muted">{fileSize(f.size)}</span>
              <button aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}>✕</button>
            </span>
          ))}
        </div>
      )}
      <div className="composer-box">
        {/* Toolbar buttons don't take focus, so typing carries on in the message box. */}
        <div className="fmt-bar" role="toolbar" aria-label="Formatting" onMouseDown={(e) => { if ((e.target as HTMLElement).closest("button")) e.preventDefault(); }}>
          <button aria-label="Bold (Ctrl B)" title="Bold (Ctrl B)" onClick={() => wrap("**")}><b>B</b></button>
          <button aria-label="Italic (Ctrl I)" title="Italic (Ctrl I)" onClick={() => wrap("*")}><i>I</i></button>
          <button aria-label="Code" title="Code" onClick={() => wrap("`")}>{"</>"}</button>
          <button aria-label="Bulleted list" title="Bulleted list" onClick={() => wrap("- ", "", true)}>•</button>
          <button aria-label="Quote" title="Quote" onClick={() => wrap("> ", "", true)}>❝</button>
          <span className="fmt-sep" />
          <button aria-label="Attach a file" title="Attach a file (up to 5 MB)" onClick={() => fileInput.current?.click()}>📎</button>
          {!threadOf && <button aria-label="Create a poll" title="Create a poll" onClick={() => setDialog("poll")}>📊</button>}
          {!threadOf && <button aria-label="Schedule a message" title="Schedule for later" disabled={!text.trim()} onClick={() => setDialog("schedule")}>🕒</button>}
        </div>
        <input ref={fileInput} type="file" hidden multiple onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />
        <div className="composer-row">
          <textarea
            ref={ta}
            className="composer-input"
            rows={1}
            placeholder={placeholder}
            aria-label={placeholder}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              updateMention(e.target.value, e.target.selectionStart);
              e.target.style.height = "auto";
              e.target.style.height = Math.min(e.target.scrollHeight, 180) + "px";
            }}
            onPaste={(e) => { const imgs = [...e.clipboardData.files]; if (imgs.length) { e.preventDefault(); addFiles(imgs); } }}
            onKeyDown={onKey}
            onBlur={() => setTimeout(() => { if (document.activeElement !== ta.current) setMention(null); }, 100)}
          />
          <button className="btn primary" style={{ minHeight: 40 }} disabled={busy || (!text.trim() && !files.length)} onClick={send}>Send</button>
        </div>
      </div>
      <div className="composer-hint">
        {error ? <span className="err">{error}</span> : <span>Enter to send · Shift+Enter for a new line · @ to mention · **bold** *italic* `code`</span>}
      </div>
      {dialog === "poll" && <PollDialog channelId={channelId} onClose={() => setDialog(null)} />}
      {dialog === "schedule" && (
        <ScheduleDialog onClose={() => setDialog(null)} onPick={async (at) => {
          setError(null);
          try {
            await actions.run((b) => b.scheduleMessage({ channelId, text, mentions: findMentions(text, d.people), sendAt: at }));
            setText("");
            setDialog(null);
          } catch (e) { setError(e instanceof Error ? e.message : "Couldn't schedule"); setDialog(null); }
        }} />
      )}
    </div>
  );
}

function PollDialog({ channelId, onClose }: { channelId: string; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [opts, setOpts] = useState(["", ""]);
  const [multi, setMulti] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Dialog title="Create a poll" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={async () => {
        setErr(null);
        try { await actions.run((b) => b.createPoll(channelId, { question: q, options: opts, multi })); onClose(); } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't create the poll"); }
      }}>Post poll</button></>}>
      <div className="field"><label htmlFor="pl-q">Question</label><input id="pl-q" className="input" value={q} onChange={(e) => setQ(e.target.value)} autoFocus maxLength={200} /></div>
      {opts.map((o, i) => (
        <div key={i} className="field row-gap">
          <input className="input" aria-label={`Option ${i + 1}`} placeholder={`Option ${i + 1}`} value={o} onChange={(e) => setOpts(opts.map((x, j) => (j === i ? e.target.value : x)))} maxLength={80} />
          {opts.length > 2 && <button className="btn ghost" aria-label={`Remove option ${i + 1}`} onClick={() => setOpts(opts.filter((_, j) => j !== i))}>✕</button>}
        </div>
      ))}
      {opts.length < 10 && <button className="link-btn" onClick={() => setOpts([...opts, ""])}>+ Add option</button>}
      <label className="check" style={{ marginTop: 12 }}><input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} /> <span>Let people pick more than one</span></label>
      {err && <p className="err small">{err}</p>}
    </Dialog>
  );
}

function ScheduleDialog({ onClose, onPick }: { onClose: () => void; onPick: (iso: string) => void }) {
  const at = (h: number, dayOffset: number) => {
    const ist = new Date(Date.now() + 5.5 * 3600_000);
    ist.setUTCDate(ist.getUTCDate() + dayOffset);
    ist.setUTCHours(h, 0, 0, 0);
    return new Date(ist.getTime() - 5.5 * 3600_000).toISOString();
  };
  const nextMonday = (() => { const now = new Date(Date.now() + 5.5 * 3600_000); const add = ((8 - now.getUTCDay()) % 7) || 7; return at(9, add); })();
  const options = [
    { label: "In 1 hour", iso: new Date(Date.now() + 3600_000).toISOString() },
    { label: "Tomorrow at 9 am", iso: at(9, 1) },
    { label: "Monday at 9 am", iso: nextMonday },
  ];
  const local = new Date(Date.now() + 2 * 3600_000 - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  const [custom, setCustom] = useState(local);
  return (
    <Dialog title="Schedule message" onClose={onClose}>
      <div className="pick-list">
        {options.map((o) => (
          <button key={o.label} className="pick" onClick={() => onPick(o.iso)}>
            <span className="grow" style={{ textAlign: "left" }}>{o.label}<span className="muted small d-block">{new Date(o.iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}</span></span>
          </button>
        ))}
      </div>
      <div className="field" style={{ marginTop: 12 }}>
        <label htmlFor="sc-at">Or pick a time</label>
        <div className="row-gap"><input id="sc-at" className="input" type="datetime-local" value={custom} onChange={(e) => setCustom(e.target.value)} /><button className="btn primary" onClick={() => onPick(new Date(custom).toISOString())}>Schedule</button></div>
      </div>
    </Dialog>
  );
}
