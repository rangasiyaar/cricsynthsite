import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useData, useMe } from "../data/store";
import { KIND_LABEL, search } from "../lib/search";

/** Search across people, conversations, messages, tickets and announcements. Opens with Ctrl+K or Cmd+K. */
export function SearchPalette({ onClose }: { onClose: () => void }) {
  const d = useData();
  const me = useMe()!;
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const ref = useRef<HTMLDialogElement>(null);
  const results = useMemo(() => search(d, me, q), [d, me, q]);

  useEffect(() => {
    const dlg = ref.current!;
    if (!dlg.open) dlg.showModal();
    const cancel = (e: Event) => { e.preventDefault(); onClose(); };
    dlg.addEventListener("cancel", cancel);
    return () => dlg.removeEventListener("cancel", cancel);
  }, [onClose]);
  useEffect(() => setI(0), [q]);
  useEffect(() => {
    document.getElementById(`sr-${i}`)?.scrollIntoView({ block: "nearest" });
  }, [i]);

  const go = (link: string) => { onClose(); nav(link); };

  return (
    <dialog ref={ref} className="dialog palette" aria-label="Search the Workspace" onClick={(e) => e.target === ref.current && onClose()}>
      <div className="palette-box">
        <input
          className="palette-input"
          autoFocus
          placeholder="Search people, chats, tickets, announcements"
          aria-label="Search"
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls="sr-list"
          aria-activedescendant={results.length ? `sr-${i}` : undefined}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(x + 1, results.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(x - 1, 0)); }
            if (e.key === "Enter" && results[i]) go(results[i].link);
          }}
        />
        <ul id="sr-list" className="palette-list" role="listbox">
          {!q.trim() && <li className="palette-hint muted">Try a name, a ticket number like T-1042, a channel, or words from a message.</li>}
          {q.trim() && !results.length && <li className="palette-hint muted">Nothing found for “{q}”.</li>}
          {results.map((r, n) => (
            <li key={r.id} role="presentation">
              {(n === 0 || results[n - 1].kind !== r.kind) && <div className="palette-group">{KIND_LABEL[r.kind]}</div>}
              <button id={`sr-${n}`} role="option" aria-selected={n === i} className={`palette-item${n === i ? " on" : ""}`} onMouseEnter={() => setI(n)} onClick={() => go(r.link)}>
                <span className="palette-title">{r.title}</span>
                {r.sub && <span className="palette-sub muted">{r.sub}</span>}
              </button>
            </li>
          ))}
        </ul>
        <div className="palette-foot muted small">↑ ↓ to move · Enter to open · Esc to close</div>
      </div>
    </dialog>
  );
}
