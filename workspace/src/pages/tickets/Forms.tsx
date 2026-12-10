import { useState } from "react";
import { actions, useData, useMe } from "../../data/store";
import type { FormField, FormFieldType, Priority, Queue, RequestForm } from "../../data/types";
import { can } from "../../lib/permissions";
import { PRIORITY_LABEL, QUEUE_LABEL, fillSubject } from "../../lib/tickets";
import { DeskNav } from "./DeskNav";

const TYPE_LABEL: Record<FormFieldType, string> = { text: "Short answer", textarea: "Long answer", select: "Choice", date: "Date" };

/** The request catalogue: what people can ask for, and the questions each request asks. Managers only. */
export function Forms() {
  const d = useData();
  const me = useMe()!;
  const [editing, setEditing] = useState<RequestForm | "new" | null>(null);
  if (!can(me, "tickets.manage")) {
    return (
      <>
        <DeskNav />
        <div className="card empty"><h2>No access</h2><p>Only managers can change request forms.</p></div>
      </>
    );
  }
  const used = (id: string) => d.tickets.filter((t) => t.formId === id).length;
  return (
    <>
      <DeskNav />
      <div className="page-head">
        <div>
          <h1>Request forms</h1>
          <p>What people pick when they raise a ticket. Each form sets the queue, the priority and the questions asked.</p>
        </div>
        <button className="btn primary" onClick={() => setEditing("new")}>New form</button>
      </div>
      {(["staff", "customer"] as const).map((aud) => (
        <section key={aud} className="card">
          <h2>{aud === "staff" ? "Requests from staff" : "Logged for customers"}</h2>
          <ul className="form-list">
            {d.forms.filter((f) => f.audience === aud).map((f) => (
              <li key={f.id} className={f.retired ? "retired" : ""}>
                <span className="cat-icon" aria-hidden="true">{f.icon}</span>
                <span className="grow">
                  <b>{f.name}</b> {f.retired && <span className="chip">Retired</span>}
                  <span className="muted small d-block">
                    {QUEUE_LABEL[f.queue]} · {f.priority} · {f.fields.length} question{f.fields.length === 1 ? "" : "s"} · used on {used(f.id)} ticket{used(f.id) === 1 ? "" : "s"}
                  </span>
                </span>
                <button className="btn small" onClick={() => setEditing(f)}>Edit</button>
                <button className="btn small" onClick={() => actions.saveForm({ ...f, retired: !f.retired })}>{f.retired ? "Bring back" : "Retire"}</button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {editing && <FormEditor key={editing === "new" ? "new" : editing.id} initial={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

const blank = (): Omit<RequestForm, "id"> => ({ name: "", description: "", icon: "📝", audience: "staff", queue: "it", priority: "P3", subject: "", fields: [] });

function FormEditor({ initial, onClose }: { initial: RequestForm | null; onClose: () => void }) {
  const [f, setF] = useState<Omit<RequestForm, "id"> & { id?: string }>(initial ? structuredClone(initial) : blank());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof RequestForm>(k: K, v: RequestForm[K]) => setF((x) => ({ ...x, [k]: v }));
  const setField = (i: number, patch: Partial<FormField>) => setF((x) => ({ ...x, fields: x.fields.map((q, j) => (j === i ? { ...q, ...patch } : q)) }));
  const move = (i: number, dir: -1 | 1) => setF((x) => {
    const fields = [...x.fields];
    const j = i + dir;
    if (j < 0 || j >= fields.length) return x;
    [fields[i], fields[j]] = [fields[j], fields[i]];
    return { ...x, fields };
  });
  const addField = () => setF((x) => {
    let n = x.fields.length + 1;
    while (x.fields.some((q) => q.id === `q${n}`)) n++;
    return { ...x, fields: [...x.fields, { id: `q${n}`, label: "", type: "text" }] };
  });
  const example = fillSubject(f.subject, Object.fromEntries(f.fields.map((q) => [q.id, q.options?.[0] ?? q.label])));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await actions.saveForm(f);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the form");
      setBusy(false);
    }
  };

  return (
    <div className="drawer-scrim" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={initial ? `Edit ${initial.name}` : "New request form"} onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <h2>{initial ? "Edit form" : "New request form"}</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>✕</button>
        </header>
        <div className="drawer-body">
          <div className="form-grid">
            <div className="field">
              <label htmlFor="fe-name">Name</label>
              <input id="fe-name" className="input" value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="New laptop or equipment" />
            </div>
            <div className="field narrow">
              <label htmlFor="fe-icon">Icon</label>
              <input id="fe-icon" className="input" value={f.icon} maxLength={4} onChange={(e) => set("icon", e.target.value)} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="fe-desc">Short description</label>
            <input id="fe-desc" className="input" value={f.description} onChange={(e) => set("description", e.target.value)} />
          </div>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="fe-aud">For</label>
              <select id="fe-aud" className="input" value={f.audience} onChange={(e) => set("audience", e.target.value as RequestForm["audience"])}>
                <option value="staff">Staff requests</option>
                <option value="customer">Customer issues</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="fe-queue">Queue</label>
              <select id="fe-queue" className="input" value={f.queue} onChange={(e) => set("queue", e.target.value as Queue)}>
                {(Object.keys(QUEUE_LABEL) as Queue[]).map((k) => <option key={k} value={k}>{QUEUE_LABEL[k]}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="fe-pri">Priority</label>
              <select id="fe-pri" className="input" value={f.priority} onChange={(e) => set("priority", e.target.value as Priority)}>
                {(["P1", "P2", "P3", "P4"] as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
              </select>
            </div>
          </div>

          <h3>Questions</h3>
          {f.fields.length === 0 && <p className="muted small">No questions yet. Without any, people just write a description.</p>}
          {f.fields.map((q, i) => (
            <div key={i} className="q-row">
              <div className="form-grid">
                <div className="field">
                  <label htmlFor={`fq-${i}-label`}>Question</label>
                  <input id={`fq-${i}-label`} className="input" value={q.label} onChange={(e) => setField(i, { label: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor={`fq-${i}-type`}>Answer type</label>
                  <select id={`fq-${i}-type`} className="input" value={q.type} onChange={(e) => setField(i, { type: e.target.value as FormFieldType, options: e.target.value === "select" ? q.options ?? ["", ""] : undefined })}>
                    {(Object.keys(TYPE_LABEL) as FormFieldType[]).map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
                  </select>
                </div>
                <div className="field narrow">
                  <label htmlFor={`fq-${i}-id`}>Id</label>
                  <input id={`fq-${i}-id`} className="input" value={q.id} onChange={(e) => setField(i, { id: e.target.value.toLowerCase() })} />
                </div>
              </div>
              {q.type === "select" && (
                <div className="field">
                  <label htmlFor={`fq-${i}-opts`}>Choices, one per line</label>
                  <textarea id={`fq-${i}-opts`} className="input" rows={3} value={(q.options ?? []).join("\n")} onChange={(e) => setField(i, { options: e.target.value.split("\n") })} />
                </div>
              )}
              <div className="row-gap wrap">
                <label className="check"><input type="checkbox" checked={!!q.required} onChange={(e) => setField(i, { required: e.target.checked })} /> Required</label>
                <input className="input grow" aria-label="Help text" placeholder="Help text (optional)" value={q.help ?? ""} onChange={(e) => setField(i, { help: e.target.value || undefined })} />
                <button className="icon-btn" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                <button className="icon-btn" aria-label="Move down" disabled={i === f.fields.length - 1} onClick={() => move(i, 1)}>↓</button>
                <button className="icon-btn" aria-label="Remove question" onClick={() => setF((x) => ({ ...x, fields: x.fields.filter((_, j) => j !== i) }))}>✕</button>
              </div>
            </div>
          ))}
          <button className="btn" onClick={addField}>Add a question</button>

          <div className="field" style={{ marginTop: 16 }}>
            <label htmlFor="fe-subject">Ticket subject</label>
            <input id="fe-subject" className="input" value={f.subject} onChange={(e) => set("subject", e.target.value)} placeholder="Equipment request: {item}" />
            <span className="muted small">Put a question's id in braces to fill it in. Example: {example || "…"}</span>
          </div>
          {error && <p className="err small">{error}</p>}
        </div>
        <footer className="drawer-foot">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy} onClick={save}>Save form</button>
        </footer>
      </aside>
    </div>
  );
}
