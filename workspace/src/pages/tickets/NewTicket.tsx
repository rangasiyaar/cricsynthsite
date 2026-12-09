import { useState } from "react";
import { Dialog } from "../../components/Dialog";
import { actions, useData, useMe } from "../../data/store";
import type { Priority, Queue } from "../../data/types";
import { can } from "../../lib/permissions";
import { PRIORITY_LABEL, QUEUE_LABEL, duration } from "../../lib/tickets";

export function NewTicket({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const d = useData();
  const me = useMe()!;
  const [forCustomer, setForCustomer] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [queue, setQueue] = useState<Queue>("it");
  const [priority, setPriority] = useState<Priority>("P3");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [assignee, setAssignee] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const emailOk = !forCustomer || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const ready = subject.trim() && body.trim() && (!forCustomer || (name.trim() && emailOk));
  const assignable = can(me, "tickets.manage") ? d.people : d.people.filter((p) => p.id === me.id);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const t = await actions.createTicket({
        subject,
        body,
        queue,
        priority,
        assigneeId: assignee || undefined,
        requester: forCustomer ? { name: name.trim(), email: email.trim(), company: company.trim() || undefined } : undefined,
      });
      onCreated(t.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create the ticket");
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="New ticket"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!ready || busy} onClick={submit}>Create ticket</button>
        </>
      }
    >
      <div className="seg" role="radiogroup" aria-label="Who the ticket is for">
        <button role="radio" aria-checked={!forCustomer} className={!forCustomer ? "on" : ""} onClick={() => { setForCustomer(false); setQueue("it"); }}>
          A request from me
        </button>
        <button role="radio" aria-checked={forCustomer} className={forCustomer ? "on" : ""} onClick={() => { setForCustomer(true); setQueue("support"); }}>
          On behalf of a customer
        </button>
      </div>

      {forCustomer && (
        <div className="form-grid">
          <div className="field">
            <label htmlFor="nt-name">Customer name</label>
            <input id="nt-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="nt-email">Customer email</label>
            <input id="nt-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!emailOk} />
            {!emailOk && email && <span className="err small">Check the email address</span>}
          </div>
          <div className="field">
            <label htmlFor="nt-company">Company (optional)</label>
            <input id="nt-company" className="input" value={company} onChange={(e) => setCompany(e.target.value)} />
          </div>
        </div>
      )}

      <div className="field">
        <label htmlFor="nt-subject">Subject</label>
        <input id="nt-subject" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={140} autoFocus />
      </div>
      <div className="field">
        <label htmlFor="nt-body">{forCustomer ? "What the customer said" : "What do you need?"}</label>
        <textarea id="nt-body" className="input" rows={5} value={body} onChange={(e) => setBody(e.target.value)} />
      </div>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="nt-queue">Queue</label>
          <select id="nt-queue" className="input" value={queue} onChange={(e) => setQueue(e.target.value as Queue)}>
            {(Object.keys(QUEUE_LABEL) as Queue[]).map((k) => <option key={k} value={k}>{QUEUE_LABEL[k]}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="nt-pri">Priority</label>
          <select id="nt-pri" className="input" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
            {(["P1", "P2", "P3", "P4"] as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </select>
          <span className="muted small">
            First reply within {duration(d.settings.sla[priority].firstResponse)}, resolved within {duration(d.settings.sla[priority].resolve)}
          </span>
        </div>
        <div className="field">
          <label htmlFor="nt-owner">Owner</label>
          <select id="nt-owner" className="input" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">Unassigned</option>
            {assignable.map((p) => <option key={p.id} value={p.id}>{p.id === me.id ? `${p.name} (me)` : p.name}</option>)}
          </select>
        </div>
      </div>
      {error && <p className="err small">{error}</p>}
    </Dialog>
  );
}
