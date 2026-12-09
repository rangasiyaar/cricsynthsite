import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Avatar } from "../../components/Avatar";
import { actions, useData } from "../../data/store";
import type { Attachment } from "../../data/types";
import { fileSize, findMentions } from "../../lib/chat";

const MAX_FILE = 5 * 1024 * 1024;

export function Composer({ channelId, threadOf, placeholder, memberIds }: { channelId: string; threadOf?: string; placeholder: string; memberIds: string[] }) {
  const d = useData();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mention, setMention] = useState<{ q: string; start: number; index: number } | null>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // Caret position to restore after React re-renders the textarea (for example after picking a mention).
  const caretAfter = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (caretAfter.current !== null && ta.current) {
      ta.current.focus();
      ta.current.setSelectionRange(caretAfter.current, caretAfter.current);
      caretAfter.current = null;
    }
  }, [text]);

  const candidates = mention
    ? d.people
        .filter((p) => memberIds.includes(p.id) && p.name.toLowerCase().includes(mention.q.toLowerCase()))
        .slice(0, 6)
    : [];

  const updateMention = (value: string, caret: number) => {
    const before = value.slice(0, caret);
    const m = /(^|\s)@([A-Za-z]*)$/.exec(before);
    setMention(m ? { q: m[2], start: caret - m[2].length - 1, index: 0 } : null);
  };

  const pick = (name: string) => {
    if (!mention || !ta.current) return;
    const caret = ta.current.selectionStart;
    const next = text.slice(0, mention.start) + "@" + name + " " + text.slice(caret);
    caretAfter.current = mention.start + name.length + 2;
    setText(next);
    setMention(null);
  };

  const send = async () => {
    if (busy || (!text.trim() && !files.length)) return;
    setBusy(true);
    setError(null);
    try {
      await actions.sendMessage({ channelId, text, threadOf, mentions: findMentions(text, d.people), attachments: files });
      setText("");
      setFiles([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send the message");
    } finally {
      setBusy(false);
      ta.current?.focus();
    }
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mention && candidates.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        setMention({ ...mention, index: (mention.index + step + candidates.length) % candidates.length });
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pick(candidates[mention.index].name);
        return;
      }
      if (e.key === "Escape") {
        setMention(null);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  return (
    <div className="composer">
      {mention && candidates.length > 0 && (
        <ul className="mention-pop" role="listbox" aria-label="Mention someone">
          {candidates.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === mention.index}>
              <button onMouseDown={(e) => { e.preventDefault(); pick(p.name); }}>
                <Avatar person={p} size={24} />
                {p.name} <span className="muted small">{p.title}</span>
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
              <button aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}>
                ✕
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="composer-box">
        <button className="icon-btn" style={{ width: 40, height: 40, border: 0 }} aria-label="Attach a file" title="Attach a file (up to 5 MB)" onClick={() => fileInput.current?.click()}>
          📎
        </button>
        <input
          ref={fileInput}
          type="file"
          hidden
          multiple
          onChange={(e) => {
            const picked = [...(e.target.files ?? [])];
            const tooBig = picked.find((f) => f.size > MAX_FILE);
            if (tooBig) setError(`${tooBig.name} is over 5 MB`);
            setFiles((x) => [...x, ...picked.filter((f) => f.size <= MAX_FILE).map((f) => ({ name: f.name, size: f.size, type: f.type }))]);
            e.target.value = "";
          }}
        />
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
          onKeyDown={onKey}
          onBlur={() => setTimeout(() => setMention(null), 100)}
        />
        <button className="btn primary" style={{ minHeight: 40 }} disabled={busy || (!text.trim() && !files.length)} onClick={send}>
          Send
        </button>
      </div>
      <div className="composer-hint">
        {error ? <span className="err">{error}</span> : <span>Enter to send · Shift+Enter for a new line · @ to mention{files.length > 0 && " · Files are kept as names only until storage is connected"}</span>}
      </div>
    </div>
  );
}
