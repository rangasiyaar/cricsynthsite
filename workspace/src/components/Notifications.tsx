import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { actions, useData, useMe } from "../data/store";
import { relative } from "../lib/chat";
import { notifications, unseenCount, type NotifKind } from "../lib/notify";
import { useNow } from "../lib/useNow";
import { Icon } from "./Icon";

const ICON: Record<NotifKind, string> = { mention: "chat", dm: "chat", announcement: "bell", ticket: "ticket", "leave-decision": "leave", "leave-request": "leave", onboarding: "people", reminder: "bell" };

export function NotificationsButton() {
  const d = useData();
  const me = useMe()!;
  const now = useNow();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const list = notifications(d, me, now);
  const seenAt = d.notifSeen[me.id];
  const unseen = unseenCount(list, seenAt);
  // What was new when the panel opened stays highlighted while it's open.
  const [openedSeen, setOpenedSeen] = useState<string | undefined>(seenAt);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const toggle = () => {
    if (!open) {
      setOpenedSeen(seenAt);
      actions.markNotificationsSeen(new Date().toISOString());
    }
    setOpen((o) => !o);
  };

  return (
    <div className="menu-wrap" ref={ref}>
      <button className="icon-btn" aria-label={unseen ? `Notifications, ${unseen} new` : "Notifications"} aria-haspopup="dialog" aria-expanded={open} onClick={toggle}>
        <Icon name="bell" />
        {unseen > 0 && <span className="count-dot">{unseen > 9 ? "9+" : unseen}</span>}
      </button>
      {open && (
        <div className="menu notif-panel" role="dialog" aria-label="Notifications">
          <div className="menu-head row-gap" style={{ justifyContent: "space-between" }}>
            <b>Notifications</b>
            <span className="muted small">{list.length ? `${list.length} in the last two weeks` : ""}</span>
          </div>
          {!list.length && <p className="muted" style={{ padding: "12px 10px" }}>You're all caught up.</p>}
          <ul className="plain-list notif-list">
            {list.slice(0, 30).map((n) => (
              <li key={n.id}>
                <Link to={n.link} className={`notif${!openedSeen || n.at > openedSeen ? " new" : ""}`} onClick={() => setOpen(false)}>
                  <span className="notif-ico" aria-hidden="true"><Icon name={ICON[n.kind]} size={16} /></span>
                  <span className="grow">
                    <span className="d-block strong small">{n.title}</span>
                    {n.body && <span className="d-block muted small clamp-2">{n.body}</span>}
                    <span className="d-block muted small">{relative(n.at, now)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
