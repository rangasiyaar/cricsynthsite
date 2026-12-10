import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Dialog } from "../../components/Dialog";
import { actions, useData, useMe } from "../../data/store";
import type { Priority, Queue, RequestForm } from "../../data/types";
import { suggestArticles } from "../../lib/desk";
import { can } from "../../lib/permissions";
import { fillSubject, PRIORITY_LABEL, QUEUE_LABEL, duration } from "../../lib/tickets";

type Mode = "staff" | "customer";

export function NewTicket({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const d = useData();
  const me = useMe()!;
  const [mode, setMode] = useState<Mode>("staff");
  /** null: still choosing; "blank": no form. */
  const [form, setForm] = useState<RequestForm | "blank" | null>(null);

  const forms = d.forms.filter((f) => !f.retired && f.audience === mode);
  return (
    <Dialog
      title={form ? (form === "blank" ? "New ticket" : form.name) : "What do you need?"}
      onClose={onClose}
      wide
      footer={!form ? <button className="btn" onClick={onClose}>Cancel</button> : undefined}
    >
      {!form ? (
        <>
          <div className="seg" role="radiogroup" aria-label="Who the ticket is for">
            <button role="radio" aria-checked={mode === "staff"} className={mode === "staff" ? "on" : ""} onClick={() => setMode("staff")}>A request from me</button>
            <button role="radio" aria-checked={mode === "customer"} className={mode === "customer" ? "on" : ""} onClick={() => setMode("customer")}>On behalf of a customer</button>
          </div>
          <div className="catalogue">
            {forms.map((f) => (
              <button key={f.id} className="cat-item" onClick={() => setForm(f)}>
                <span className="cat-icon" aria-hidden="true">{f.icon}</span>
                <span>
                  <b>{f.name}</b>
                  <span className="muted small d-block">{f.description}</span>
                </span>
              </button>
            ))}
            <button className="cat-item other" onClick={() => setForm("blank")}>
              <span className="cat-icon" aria-hidden="true">✏️</span>
              <span>
                <b>Something else</b>
                <span className="muted small d-block">Describe it in your own words.</span>
              </span>
            </button>
          </div>
          {can(me, "tickets.manage") && (
            <p className="muted small">
              <Link to="/tickets/forms" onClick={onClose}>Manage request forms</Link>
            </p>
          )}
        </>
      ) : (
        <TicketForm mode={mode} form={form === "blank" ? null : form} onBack={() => setForm(null)} onCreated={onCreated} />
      )}
    </Dialog>
  );
}

function TicketForm({ mode, form, onBack, onCreated }: { mode: Mode; form: RequestForm | null; onBack: () => void; onCreated: (id: string) => void }) {
  const d = useData();
  const me = useMe()!;
  const forCustomer = mode === "customer";
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [subject, setSubject] = useState("");
  const [subjectTouched, setSubjectTouched] = useState(false);
  const [body, setBody] = useState("");
  const [queue, setQueue] = useState<Queue>(form?.queue ?? (forCustomer ? "support" : "it"));
  const [priority, setPriority] = useState<Priority>(form?.priority ?? "P3");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [assignee, setAssignee] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const autoSubject = form ? fillSubject(form.subject, answers) : "";
  const finalSubject = subjectTouched || !form ? subject : autoSubject;
  const missing = (form?.fields ?? []).filter((f) => f.required && !answers[f.id]?.trim());
  const emailOk = !forCustomer || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const needsBody = !form;
  const ready = finalSubject.trim() && !finalSubject.includes("…") && missing.length === 0 && (!needsBody || body.trim()) && (!forCustomer || (name.trim() && emailOk));
  const assignable = can(me, "tickets.manage") ? d.people.filter((p) => !p.deactivated) : d.people.filter((p) => p.id === me.id);
  const suggestions = useMemo(
    () => suggestArticles(d.articles, `${finalSubject} ${body} ${Object.values(answers).join(" ")}`, { internal: !forCustomer, queue }),
    [d.articles, finalSubject, body, answers, forCustomer, queue],
  );

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const fields = (form?.fields ?? []).map((f) => ({ label: f.label, value: answers[f.id] ?? "" }));
      const description = body.trim() || fields.filter((f) => f.value.trim()).map((f) => `${f.label}: ${f.value.trim()}`).join("\n");
      const t = await actions.createTicket({
        subject: finalSubject,
        body: description,
        queue,
        priority,
        assigneeId: assignee || undefined,
        formId: form?.id,
        fields: form ? fields : undefined,
        requester: forCustomer ? { name: name.trim(), email: email.trim(), company: company.trim() || undefined } : undefined,
      });
      onCreated(t.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create the ticket");
      setBusy(false);
    }
  };

  return (
    <>
      <button className="link-btn back-step" onClick={onBack}>‹ All request types</button>
      {form && <p className="muted">{form.description}</p>}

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

      {form?.fields.map((f) => {
        const id = `nf-${f.id}`;
        const val = answers[f.id] ?? "";
        const set = (v: string) => setAnswers((a) => ({ ...a, [f.id]: v }));
        return (
          <div className="field" key={f.id}>
            <label htmlFor={id}>{f.label}{f.required ? "" : " (optional)"}</label>
            {f.type === "textarea" ? (
              <textarea id={id} className="input" rows={3} value={val} onChange={(e) => set(e.target.value)} />
            ) : f.type === "select" ? (
              <select id={id} className="input" value={val} onChange={(e) => set(e.target.value)}>
                <option value="">Choose…</option>
                {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : (
              <input id={id} className="input" type={f.type === "date" ? "date" : "text"} value={val} onChange={(e) => set(e.target.value)} />
            )}
            {f.help && <span className="muted small">{f.help}</span>}
          </div>
        );
      })}

      <div className="field">
        <label htmlFor="nt-subject">Subject</label>
        <input
          id="nt-subject"
          className="input"
          value={finalSubject}
          onChange={(e) => { setSubject(e.target.value); setSubjectTouched(true); }}
          maxLength={140}
          autoFocus={!form}
          placeholder={form ? "Filled in from your answers" : undefined}
        />
      </div>
      <div className="field">
        <label htmlFor="nt-body">{form ? "Anything else? (optional)" : forCustomer ? "What the customer said" : "What do you need?"}</label>
        <textarea id="nt-body" className="input" rows={form ? 2 : 5} value={body} onChange={(e) => setBody(e.target.value)} />
      </div>

      {suggestions.length > 0 && (
        <div className="suggest-box" aria-live="polite">
          <b>These articles might answer it</b>
          <ul>
            {suggestions.map((a) => (
              <li key={a.id}>
                <Link to={`/tickets/help/${a.id}`} target="_blank" rel="noreferrer" onClick={() => actions.useArticle(a.id)}>{a.title}</Link>
                {a.audience === "internal" && <span className="chip">Staff only</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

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
            {d.settings.sla[priority].clock === "business" ? " of working time" : ", round the clock"}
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
      {missing.length > 0 && <p className="muted small">Still needed: {missing.map((f) => f.label).join(", ")}</p>}
      {error && <p className="err small">{error}</p>}
      <div className="dialog-actions">
        <button className="btn" onClick={onBack}>Back</button>
        <button className="btn primary" disabled={!ready || busy} onClick={submit}>Create ticket</button>
      </div>
    </>
  );
}
