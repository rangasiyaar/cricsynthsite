import type { Priority, Ticket, TicketStatus } from "../../data/types";
import { PRIORITY_LABEL, STATUS_LABEL, slaView } from "../../lib/tickets";

const PRI_TONE: Record<Priority, string> = { P1: "bad", P2: "warn", P3: "accent", P4: "" };
const STATUS_TONE: Record<TicketStatus, string> = { new: "accent", open: "accent", pending: "", "on-hold": "warn", resolved: "good", closed: "" };

export function PriorityChip({ p, short = false }: { p: Priority; short?: boolean }) {
  return <span className={`chip ${PRI_TONE[p]}`} title={PRIORITY_LABEL[p]}>{short ? p : PRIORITY_LABEL[p]}</span>;
}

export function StatusChip({ s }: { s: TicketStatus }) {
  return <span className={`chip ${STATUS_TONE[s]}`}>{STATUS_LABEL[s]}</span>;
}

export function SlaChip({ t, now }: { t: Ticket; now: Date }) {
  const v = slaView(t, now);
  if (v.target === "none") return <span className="muted small">{v.label}</span>;
  return <span className={`sla ${v.tone}`}>{v.label}</span>;
}
