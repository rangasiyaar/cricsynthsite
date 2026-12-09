import type { Priority, Queue, Ticket, TicketStatus } from "../data/types";

/** Response and resolution targets in minutes, by priority. Calendar time for now; business hours come later. */
export const SLA: Record<Priority, { firstResponse: number; resolve: number }> = {
  P1: { firstResponse: 60, resolve: 4 * 60 },
  P2: { firstResponse: 4 * 60, resolve: 24 * 60 },
  P3: { firstResponse: 8 * 60, resolve: 3 * 24 * 60 },
  P4: { firstResponse: 24 * 60, resolve: 5 * 24 * 60 },
};

export const PRIORITY_LABEL: Record<Priority, string> = { P1: "P1 Urgent", P2: "P2 High", P3: "P3 Normal", P4: "P4 Low" };
export const STATUS_LABEL: Record<TicketStatus, string> = {
  new: "New",
  open: "Open",
  pending: "Waiting on customer",
  "on-hold": "On hold",
  resolved: "Resolved",
  closed: "Closed",
};
export const QUEUE_LABEL: Record<Queue, string> = { support: "Customer support", billing: "Billing", data: "Data issues", it: "IT", people: "HR requests" };

export const OPEN_STATUSES: TicketStatus[] = ["new", "open", "pending", "on-hold"];
export const isOpen = (t: Pick<Ticket, "status">) => OPEN_STATUSES.includes(t.status);

const MIN = 60_000;

export function addMinutes(iso: string, min: number): string {
  return new Date(new Date(iso).getTime() + min * MIN).toISOString();
}

export function dueDates(createdAt: string, p: Priority, sla: Record<Priority, { firstResponse: number; resolve: number }> = SLA) {
  return { firstResponseDue: addMinutes(createdAt, sla[p].firstResponse), resolveDue: addMinutes(createdAt, sla[p].resolve) };
}

export type Tone = "good" | "warn" | "bad" | "quiet";

export interface SlaView {
  /** What the clock is measuring right now. */
  target: "first response" | "resolution" | "none";
  /** Minutes left; negative when overdue. Null when paused or done. */
  minutesLeft: number | null;
  paused: boolean;
  breached: boolean;
  tone: Tone;
  label: string;
}

export function duration(min: number): string {
  const m = Math.abs(Math.round(min));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h${m % 60 && h < 10 ? ` ${m % 60} min` : ""}`;
  return `${Math.floor(h / 24)} days`;
}

/** The clock that matters now: first response until someone replies, then resolution. */
export function slaView(t: Ticket, now: Date = new Date()): SlaView {
  if (!isOpen(t)) return { target: "none", minutesLeft: null, paused: false, breached: false, tone: "quiet", label: t.status === "resolved" ? "Resolved" : "Closed" };
  const target = t.firstRespondedAt ? "resolution" : "first response";
  if (t.pausedAt) return { target, minutesLeft: null, paused: true, breached: false, tone: "quiet", label: "Paused, waiting on customer" };
  const due = new Date(t.firstRespondedAt ? t.resolveDue : t.firstResponseDue).getTime();
  const left = (due - now.getTime()) / MIN;
  const breached = left < 0;
  const tone: Tone = breached ? "bad" : left <= 60 ? "warn" : "good";
  const what = target === "first response" ? "Reply" : "Resolve";
  return { target, minutesLeft: left, paused: false, breached, tone, label: breached ? `${what} overdue by ${duration(left)}` : `${what} due in ${duration(left)}` };
}

/** Moves the resolution target later by the time spent waiting on the customer. */
export function resumeAfterPause(t: Pick<Ticket, "pausedAt" | "resolveDue">, now: string): string {
  if (!t.pausedAt) return t.resolveDue;
  const paused = new Date(now).getTime() - new Date(t.pausedAt).getTime();
  return new Date(new Date(t.resolveDue).getTime() + Math.max(0, paused)).toISOString();
}

export type View = "mine" | "unassigned" | "open" | "overdue" | "done" | "all";

export const VIEW_LABEL: Record<View, string> = {
  mine: "My tickets",
  unassigned: "Unassigned",
  open: "All open",
  overdue: "Overdue",
  done: "Resolved",
  all: "Everything",
};

export function inView(t: Ticket, view: View, meId: string, now: Date = new Date()): boolean {
  switch (view) {
    case "mine": return isOpen(t) && t.assigneeId === meId;
    case "unassigned": return isOpen(t) && !t.assigneeId;
    case "open": return isOpen(t);
    case "overdue": return slaView(t, now).breached;
    case "done": return !isOpen(t);
    case "all": return true;
  }
}

const PRI_RANK: Record<Priority, number> = { P1: 0, P2: 1, P3: 2, P4: 3 };

/** Overdue first, then soonest due, then priority. Closed tickets by most recently updated. */
export function sortTickets(list: Ticket[], now: Date = new Date()): Ticket[] {
  return [...list].sort((a, b) => {
    const oa = isOpen(a), ob = isOpen(b);
    if (oa !== ob) return oa ? -1 : 1;
    if (!oa) return b.updatedAt.localeCompare(a.updatedAt);
    const la = slaView(a, now).minutesLeft ?? Number.POSITIVE_INFINITY;
    const lb = slaView(b, now).minutesLeft ?? Number.POSITIVE_INFINITY;
    if (la !== lb) return la - lb;
    return PRI_RANK[a.priority] - PRI_RANK[b.priority];
  });
}

export function matchesSearch(t: Ticket, q: string): boolean {
  if (!q.trim()) return true;
  const hay = `${t.id} ${t.subject} ${t.requester.name} ${t.requester.email} ${t.requester.company ?? ""} ${t.tags.join(" ")}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

export const MACROS: { id: string; title: string; text: string; status?: TicketStatus }[] = [
  { id: "ack", title: "Acknowledge", text: "Thanks for getting in touch. We're looking into this and will update you within the day." },
  { id: "more", title: "Ask for details", text: "Could you share the request you made, the time it happened (with time zone) and the error message you saw? That will help us find it quickly.", status: "pending" },
  { id: "key", title: "New API key after upgrade", text: "When an account moves to a new plan we issue a fresh API key, and the previous key stops working. You'll find the new key under Account, API keys. Sorry for the trouble." },
  { id: "fixed", title: "Fixed, closing", text: "This is now fixed on our side. I'll close this ticket, but reply here if anything still looks wrong and it will reopen.", status: "resolved" },
];

/** Your open tickets that are overdue or due within the hour: the number on the Tickets badge. */
export function myUrgentTickets(list: Ticket[], meId: string, now: Date = new Date()): number {
  return list.filter((t) => {
    if (t.assigneeId !== meId) return false;
    const v = slaView(t, now);
    return v.minutesLeft !== null && v.minutesLeft <= 60;
  }).length;
}
