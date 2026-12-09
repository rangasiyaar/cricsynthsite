import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { actions, useData } from "../data/store";
import type { Person, Presence, ThemePref } from "../data/types";
import { ROLE_LABEL, primaryRole } from "../lib/permissions";
import { Avatar } from "./Avatar";
import { Icon } from "./Icon";

const PRESENCE: { value: Presence; label: string }[] = [
  { value: "online", label: "Available" },
  { value: "away", label: "Away" },
  { value: "offline", label: "Appear offline" },
];

const THEMES: { value: ThemePref; label: string }[] = [
  { value: "system", label: "Match device" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

/** Account menu: presence, theme, and (while on sample data) switching between sample accounts. */
export function ProfileMenu({ me, compact = false }: { me: Person; compact?: boolean }) {
  const data = useData();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <div className="menu-wrap" ref={ref}>
      <button
        className={compact ? "icon-btn" : "btn ghost block"}
        style={compact ? { borderRadius: "50%", border: 0, background: "none" } : { justifyContent: "flex-start", padding: "6px 8px", minHeight: 52 }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${me.name}`}
        onClick={() => setOpen((o) => !o)}
      >
        <Avatar person={me} size={compact ? 36 : 38} presence />
        {!compact && (
          <span style={{ textAlign: "left", minWidth: 0 }}>
            <span style={{ display: "block", fontWeight: 600, fontSize: 14 }}>{me.name}</span>
            <span className="muted" style={{ display: "block", fontSize: 12.5, fontWeight: 400, overflow: "hidden", textOverflow: "ellipsis" }}>
              {me.title}
            </span>
          </span>
        )}
      </button>
      {open && (
        <div className="menu" role="menu" style={compact ? undefined : { left: 0, right: "auto", top: "auto", bottom: "calc(100% + 8px)" }}>
          <div className="menu-head">
            <div style={{ fontWeight: 600 }}>{me.name}</div>
            <div className="muted small">
              {me.title} · {ROLE_LABEL[primaryRole(me)]}
            </div>
          </div>
          <Link role="menuitem" to={`/people/${me.id}`} onClick={close}>
            <Icon name="user" size={18} /> My profile
          </Link>
          <div className="label">Status</div>
          {PRESENCE.map((s) => (
            <button
              key={s.value}
              role="menuitemradio"
              aria-checked={me.presence === s.value}
              onClick={() => actions.updatePerson(me.id, { presence: s.value })}
            >
              <span className={`avatar`} style={{ width: 10, height: 10, background: `var(--${s.value === "online" ? "good" : s.value === "away" ? "warn" : "ink-3"})` }} />
              {s.label}
            </button>
          ))}
          <div className="label">Do not disturb</div>
          {me.dndUntil && me.dndUntil > new Date().toISOString() ? (
            <button role="menuitem" onClick={() => actions.run((b) => b.setDnd(null))}>🔕 On until {new Date(me.dndUntil).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })} · turn off</button>
          ) : (
            <>
              <button role="menuitem" onClick={() => actions.run((b) => b.setDnd(new Date(Date.now() + 3600_000).toISOString()))}>🔕 For 1 hour</button>
              <button role="menuitem" onClick={() => {
                const ist = new Date(Date.now() + 5.5 * 3600_000); ist.setUTCDate(ist.getUTCDate() + 1); ist.setUTCHours(9, 0, 0, 0);
                actions.run((b) => b.setDnd(new Date(ist.getTime() - 5.5 * 3600_000).toISOString()));
              }}>🔕 Until tomorrow 9 am</button>
            </>
          )}
          <div className="label">Theme</div>
          {THEMES.map((t) => (
            <button key={t.value} role="menuitemradio" aria-checked={data.prefs.theme === t.value} onClick={() => actions.savePrefs({ ...data.prefs, theme: t.value })}>
              <Icon name="sun" size={18} /> {t.label}
            </button>
          ))}
          <hr />
          <div className="label">Sample data: act as</div>
          <select
            className="input"
            aria-label="Switch to another sample account"
            value={me.id}
            onChange={async (e) => {
              await actions.signIn(e.target.value);
              close();
            }}
            style={{ margin: "2px 0 6px" }}
          >
            {data.people.filter((p) => !p.deactivated).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({ROLE_LABEL[primaryRole(p)]})
              </option>
            ))}
          </select>
          <button
            role="menuitem"
            onClick={async () => {
              if (confirm("Reset all sample data to how it started?")) {
                await actions.reset();
                close();
              }
            }}
          >
            <Icon name="refresh" size={18} /> Reset sample data
          </button>
          <hr />
          <button role="menuitem" onClick={() => actions.signOut()}>
            <Icon name="logout" size={18} /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
