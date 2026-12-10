import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Dialog } from "../../components/Dialog";
import { articleUrl, suggestArticles } from "../../lib/desk";
import { hoursLabel } from "../../lib/hours";
import { renderMarkup } from "../../lib/markup";
import { Avatar } from "../../components/Avatar";
import { actions, useData, useMe } from "../../data/store";
import type { Priority, Queue, Ticket, TicketEvent, TicketStatus } from "../../data/types";
import { initials } from "../../lib/format";
import { can } from "../../lib/permissions";
import { MACROS, PRIORITY_LABEL, QUEUE_LABEL, STATUS_LABEL, dueLabel, isOpen, mergeCandidates, slaView } from "../../lib/tickets";
import { useNow } from "../../lib/useNow";
import { PriorityChip, SlaChip, StatusChip } from "./bits";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export function TicketView() {
  const { id = "" } = useParams();
  const d = useData();
  const t = d.tickets.find((x) => x.id === id);
  if (!t) {
    return (
      <div className="card empty">
        <h2>Ticket not found</h2>
        <p><Link to="/tickets">Back to tickets</Link></p>
      </div>
    );
  }
  return <TicketDetail t={t} />;
}

function TicketDetail({ t }: { t: Ticket }) {
  const d = useData();
  const me = useMe()!;
  const now = useNow();
  const [error, setError] = useState<string | null>(null);
  const [merging, setMerging] = useState(false);
  const manager = can(me, "tickets.manage");
  const following = (t.followers ?? []).includes(me.id);
  const canMerge = isOpen(t) && !t.mergedInto && (manager || t.assigneeId === me.id);
  const clock = d.settings.sla[t.priority].clock;
  const articles = useMemo(
    () => suggestArticles(d.articles, `${t.subject} ${t.tags.join(" ")} ${t.events.filter((e) => e.kind === "customer").map((e) => e.text).join(" ")}`, { internal: true, queue: t.queue, limit: 4 }),
    [d.articles, t],
  );

  const update = async (patch: Parameters<typeof actions.updateTicket>[1]) => {
    setError(null);
    try {
      await actions.updateTicket(t.id, patch);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't update the ticket");
    }
  };

  const assignOptions = (manager ? d.people : d.people.filter((p) => p.id === me.id || p.id === t.assigneeId)).filter((p) => !p.deactivated || p.id === t.assigneeId);
  const v = slaView(t, now);

  return (
    <div className="ticket">
      <div className="ticket-main">
        <Link to="/tickets" className="back-link">‹ Tickets</Link>
        {t.mergedInto && (
          <div className="banner warn" role="status">
            This ticket was merged into <Link to={`/tickets/${t.mergedInto}`}>{t.mergedInto}</Link>. Carry on there.
          </div>
        )}
        <div className="ticket-head">
          <div className="row-gap wrap">
            <span className="muted">{t.id}</span>
            <PriorityChip p={t.priority} />
            <StatusChip s={t.status} />
            {t.tags.map((x) => <span key={x} className="chip">#{x}</span>)}
          </div>
          <h1>{t.subject}</h1>
          <div className="row-gap wrap ticket-actions">
            <button className="btn small" aria-pressed={following} onClick={() => actions.followTicket(t.id, !following)}>
              {following ? "Following" : "Follow"}
            </button>
            {canMerge && <button className="btn small" onClick={() => setMerging(true)}>Merge into another ticket</button>}
          </div>
          <p className="muted">
            {t.requester.name}
            {t.requester.company && ` · ${t.requester.company}`} · opened {when(t.createdAt)} by {t.source === "internal" ? "a colleague" : t.source}
          </p>
        </div>

        <ol className="timeline" aria-label="Ticket history">
          {t.events.map((e) => <EventItem key={e.id} e={e} t={t} />)}
        </ol>

        {t.mergedInto ? null : <TicketComposer t={t} />}
      </div>

      <aside className="ticket-side" aria-label="Ticket details">
        <section className={`card sla-card ${v.tone}`}>
          <h2>Time left</h2>
          <SlaChip t={t} now={now} />
          <dl className="kv">
            <dt>First reply</dt>
            <dd>{t.firstRespondedAt ? `Sent ${when(t.firstRespondedAt)}` : `Due ${when(t.firstResponseDue)}`}</dd>
            <dt>Resolve by</dt>
            <dd>{isOpen(t) ? (t.pausedAt ? "Paused while waiting" : dueLabel(t.resolveDue)) : t.resolvedAt ? `Resolved ${when(t.resolvedAt)}` : "Closed"}</dd>
            <dt>Clock</dt>
            <dd>{clock === "24x7" ? "Round the clock" : `Working hours: ${hoursLabel(d.settings.hours)}`}</dd>
          </dl>
          {v.atRisk && <p className="small warn-text">At risk: most of the time allowed has gone.</p>}
        </section>

        {t.rating && (
          <section className={`card rating-card ${t.rating.score}`}>
            <h2>Customer rating</h2>
            <p className="strong">{t.rating.score === "good" ? "👍 Good" : "👎 Bad"}</p>
            {t.rating.comment && <p className="small">“{t.rating.comment}”</p>}
            <span className="muted small">{when(t.rating.at)}</span>
          </section>
        )}

        {t.fields && t.fields.length > 0 && (
          <section className="card">
            <h2>Request details</h2>
            <dl className="kv">
              {t.fields.map((f) => (
                <FieldRow key={f.label} label={f.label} value={f.value} />
              ))}
            </dl>
            {t.formId && <span className="muted small">From the form “{d.forms.find((f) => f.id === t.formId)?.name ?? t.formId}”</span>}
          </section>
        )}

        {articles.length > 0 && (
          <section className="card">
            <h2>Help articles</h2>
            <ul className="plain-list">
              {articles.map((a) => (
                <li key={a.id}>
                  <Link to={`/tickets/help/${a.id}`}>{a.title}</Link>
                  {a.audience === "internal" && <span className="chip">Staff only</span>}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="card">
          <h2>Details</h2>
          <div className="field">
            <label htmlFor="tk-status">Status</label>
            <select id="tk-status" className="input" value={t.status} onChange={(e) => update({ status: e.target.value as TicketStatus })}>
              {(Object.keys(STATUS_LABEL) as TicketStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="tk-owner">Owner</label>
            <select id="tk-owner" className="input" value={t.assigneeId ?? ""} onChange={(e) => update({ assigneeId: e.target.value || null })}>
              <option value="">Unassigned</option>
              {assignOptions.map((p) => <option key={p.id} value={p.id}>{p.id === me.id ? `${p.name} (me)` : p.name}</option>)}
            </select>
            {!t.assigneeId && (
              <button className="link-btn" style={{ alignSelf: "flex-start" }} onClick={() => update({ assigneeId: me.id })}>Assign to me</button>
            )}
            {!manager && <span className="muted small">Managers can assign tickets to others.</span>}
          </div>
          <div className="field">
            <label htmlFor="tk-pri">Priority</label>
            <select id="tk-pri" className="input" value={t.priority} onChange={(e) => update({ priority: e.target.value as Priority })}>
              {(["P1", "P2", "P3", "P4"] as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="tk-queue">Queue</label>
            <select id="tk-queue" className="input" value={t.queue} onChange={(e) => update({ queue: e.target.value as Queue })}>
              {(Object.keys(QUEUE_LABEL) as Queue[]).map((k) => <option key={k} value={k}>{QUEUE_LABEL[k]}</option>)}
            </select>
          </div>
          <TagEditor t={t} onSave={(tags) => update({ tags })} />
          {error && <p className="err small">{error}</p>}
        </section>

        <section className="card">
          <h2>Requester</h2>
          <div className="row-gap">
            <span className="avatar" style={{ width: 36, height: 36 }} aria-hidden="true">{initials(t.requester.name)}</span>
            <div>
              <div className="strong">{t.requester.personId ? <Link to={`/people/${t.requester.personId}`}>{t.requester.name}</Link> : t.requester.name}</div>
              <div className="muted small">{t.requester.email}</div>
              {t.requester.company && <div className="muted small">{t.requester.company}</div>}
            </div>
          </div>
        </section>

        <section className="card sample-card">
          <h2>Sample data</h2>
          <p className="muted small">Customer emails arrive here once email is connected. Until then you can stand in for the customer.</p>
          <button className="btn block" disabled={!!t.mergedInto} onClick={() => actions.simulateCustomerReply(t.id, "Thanks for the update. It's working on our side now, but could you confirm nothing else changed?")}>
            Add a customer reply
          </button>
          {(t.status === "resolved" || t.status === "closed") && !t.mergedInto && !t.rating && (
            <div className="row-gap" style={{ marginTop: 8 }}>
              <button className="btn" onClick={() => actions.rateTicket(t.id, "good", "Quick and clear, thanks.")}>Customer rates 👍</button>
              <button className="btn" onClick={() => actions.rateTicket(t.id, "bad", "Took too long to sort out.")}>Customer rates 👎</button>
            </div>
          )}
        </section>
      </aside>
      {merging && <MergeDialog t={t} onClose={() => setMerging(false)} />}
    </div>
  );
}

function FieldRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </>
  );
}

function MergeDialog({ t, onClose }: { t: Ticket; onClose: () => void }) {
  const d = useData();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const candidates = mergeCandidates(d.tickets, t).filter((x) => !q.trim() || `${x.id} ${x.subject} ${x.requester.name} ${x.requester.company ?? ""}`.toLowerCase().includes(q.toLowerCase())).slice(0, 8);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await actions.mergeTicket(t.id, target);
      onClose();
      nav(`/tickets/${target}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't merge");
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={`Merge ${t.id} into…`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!target || busy} onClick={go}>Merge</button>
        </>
      }
    >
      <p className="muted small">{t.id} will be closed. What the customer wrote is copied into the other ticket as a note, and its followers carry over.</p>
      <input className="input" type="search" placeholder="Search open tickets" aria-label="Search open tickets" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <div className="pick-list" role="radiogroup" aria-label="Ticket to merge into">
        {candidates.length === 0 && <p className="muted small">No open tickets match.</p>}
        {candidates.map((x) => (
          <label key={x.id} className={`pick-row${target === x.id ? " on" : ""}`}>
            <input type="radio" name="merge" value={x.id} checked={target === x.id} onChange={() => setTarget(x.id)} />
            <span>
              <b>{x.id}</b> {x.subject}
              <span className="muted small d-block">
                {x.requester.company ?? x.requester.name}
                {x.requester.email.toLowerCase() === t.requester.email.toLowerCase() && " · same customer"}
              </span>
            </span>
          </label>
        ))}
      </div>
      {error && <p className="err small">{error}</p>}
    </Dialog>
  );
}

function EventItem({ e, t }: { e: TicketEvent; t: Ticket }) {
  const d = useData();
  const author = d.people.find((p) => p.id === e.authorId);
  if (e.kind === "customer") {
    return (
      <li className="ev msg-ev customer">
        <span className="avatar" style={{ width: 36, height: 36 }} aria-hidden="true">{initials(t.requester.name)}</span>
        <div className="ev-bubble">
          <div className="ev-meta"><b>{t.requester.name}</b> <span className="muted small">{when(e.at)}</span></div>
          <p>{e.text}</p>
        </div>
      </li>
    );
  }
  if (e.kind === "reply" || e.kind === "note") {
    return (
      <li className={`ev msg-ev ${e.kind}`}>
        {author ? <Avatar person={author} size={36} /> : <span className="avatar" style={{ width: 36, height: 36 }} />}
        <div className="ev-bubble">
          <div className="ev-meta">
            <b>{author?.name ?? "Former member"}</b>
            <span className={`chip ${e.kind === "note" ? "warn" : "accent"}`}>{e.kind === "note" ? "Internal note" : "Reply to customer"}</span>
            <span className="muted small">{when(e.at)}</span>
          </div>
          <div className="msg-text">{renderMarkup(e.text ?? "", { people: d.people, mentions: [], meId: "" })}</div>
        </div>
      </li>
    );
  }
  if (e.kind === "merge") {
    const other = e.from ?? e.to;
    return (
      <li className="ev sys-ev">
        <span className="dot" aria-hidden="true" />
        <span className="muted small">
          {author?.first ?? "Someone"} {e.from ? "merged" : "merged this into"} {other && <Link to={`/tickets/${other}`}>{other}</Link>}
          {e.from ? " into this ticket" : ""} · {when(e.at)}
        </span>
      </li>
    );
  }
  if (e.kind === "rating") {
    return (
      <li className="ev sys-ev">
        <span className="dot" aria-hidden="true" />
        <span className="muted small">
          {t.requester.name} rated this {e.to === "good" ? "👍 good" : "👎 bad"}
          {e.text ? `: “${e.text}”` : ""} · {when(e.at)}
        </span>
      </li>
    );
  }
  const who = author?.first ?? (e.kind === "status" ? "The customer's reply" : "Someone");
  const text =
    e.kind === "created" ? e.text :
    e.kind === "status" ? (e.from ? `${who} changed status from ${e.from} to ${e.to}` : `${who} set status to ${e.text}`) :
    e.kind === "assign" ? `${who} changed owner from ${e.from} to ${e.to}` :
    e.kind === "priority" ? `${who} changed priority from ${e.from} to ${e.to}` :
    `${who} moved it from ${e.from} to ${e.to}`;
  return (
    <li className="ev sys-ev">
      <span className="dot" aria-hidden="true" />
      <span className="muted small">{text} · {when(e.at)}</span>
    </li>
  );
}

function TicketComposer({ t }: { t: Ticket }) {
  const d = useData();
  const [kind, setKind] = useState<"reply" | "note">("reply");
  const [text, setText] = useState("");
  const [after, setAfter] = useState<TicketStatus | "">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (thenStatus?: TicketStatus) => {
    setBusy(true);
    setError(null);
    try {
      await actions.addTicketMessage(t.id, { kind, text, thenStatus: thenStatus || after || undefined });
      setText("");
      setAfter("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`t-composer ${kind}`}>
      <div className="seg" role="radiogroup" aria-label="Message type">
        <button role="radio" aria-checked={kind === "reply"} className={kind === "reply" ? "on" : ""} onClick={() => setKind("reply")}>
          Reply to customer
        </button>
        <button role="radio" aria-checked={kind === "note"} className={kind === "note" ? "on" : ""} onClick={() => setKind("note")}>
          Internal note
        </button>
      </div>
      <textarea
        className="input"
        rows={4}
        placeholder={kind === "reply" ? `Write to ${t.requester.name}. They'll get this by email.` : "Only staff can see notes."}
        aria-label={kind === "reply" ? "Reply to the customer" : "Internal note"}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="t-composer-foot">
        {kind === "reply" && (
          <select
            className="input"
            aria-label="Insert a saved reply"
            value=""
            onChange={(e) => {
              const m = MACROS.find((x) => x.id === e.target.value);
              if (m) {
                setText((x) => (x ? x + "\n\n" : "") + m.text);
                if (m.status) setAfter(m.status);
              }
            }}
          >
            <option value="">Saved replies…</option>
            {MACROS.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
          </select>
        )}
        <select
          className="input"
          aria-label="Insert a help article"
          value=""
          onChange={(e) => {
            const a = d.articles.find((x) => x.id === e.target.value);
            if (!a) return;
            const line = kind === "reply" ? `${a.title}: ${articleUrl(a)}` : `Help article: ${a.title} (in Tickets, Help articles)`;
            setText((x) => (x ? x + "\n\n" : "") + line);
            actions.useArticle(a.id);
          }}
        >
          <option value="">Help article…</option>
          {d.articles.filter((a) => !a.draft && (kind === "note" || a.audience === "public")).map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
        </select>
        <select className="input" aria-label="Status after sending" value={after} onChange={(e) => setAfter(e.target.value as TicketStatus | "")}>
          <option value="">Keep status</option>
          <option value="pending">Then wait on customer</option>
          <option value="on-hold">Then put on hold</option>
          <option value="resolved">Then resolve</option>
        </select>
        <span className="grow" />
        <button className="btn primary" disabled={busy || !text.trim()} onClick={() => send()}>
          {kind === "reply" ? "Send reply" : "Add note"}
        </button>
      </div>
      {error && <p className="err small">{error}</p>}
    </div>
  );
}

function TagEditor({ t, onSave }: { t: Ticket; onSave: (tags: string[]) => void }) {
  const [draft, setDraft] = useState("");
  return (
    <div className="field">
      <label htmlFor="tk-tag">Tags</label>
      <div className="row-gap wrap">
        {t.tags.map((x) => (
          <span key={x} className="chip">
            #{x}
            <button className="chip-x" aria-label={`Remove tag ${x}`} onClick={() => onSave(t.tags.filter((y) => y !== x))}>✕</button>
          </span>
        ))}
      </div>
      <input
        id="tk-tag"
        className="input"
        placeholder="Add a tag and press Enter"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && draft.trim()) {
            e.preventDefault();
            onSave([...t.tags, draft]);
            setDraft("");
          }
        }}
      />
    </div>
  );
}
