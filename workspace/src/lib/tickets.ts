import type { Priority, Queue, SlaClock, Ticket, TicketStatus } from "../data/types";
import { addBusinessMinutes, businessMinutesBetween, DEFAULT_HOURS, type BusinessHours } from "./hours";

export type SlaTargets = Record<Priority, { firstResponse: number; resolve: number; clock: SlaClock }>;

/**
 * Response and resolution targets in minutes, by priority. P1 runs round the clock; the rest count
 * working hours only (a 9-hour working day, so P3's 27 working hours is three working days).
 */
export const SLA: SlaTargets = {
  P1: { firstResponse: 60, resolve: 4 * 60, clock: "24x7" },
  P2: { firstResponse: 4 * 60, resolve: 9 * 60, clock: "business" },
  P3: { firstResponse: 8 * 60, resolve: 27 * 60, clock: "business" },
  P4: { firstResponse: 9 * 60, resolve: 45 * 60, clock: "business" },
};

/** What deadline maths needs: the targets, the working hours and the holiday dates. */
export interface SlaContext {
  sla: SlaTargets;
  hours: BusinessHours;
  holidays: string[];
}

export const DEFAULT_CONTEXT: SlaContext = { sla: SLA, hours: DEFAULT_HOURS, holidays: [] };

/** Share of the target used up at which a ticket counts as at risk. */
export const AT_RISK = 0.75;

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

/** Moves a time forward by a target, in working minutes or plain minutes depending on the priority's clock. */
export function addTarget(iso: string, minutes: number, clock: SlaClock, ctx: SlaContext): string {
  return clock === "24x7" ? addMinutes(iso, minutes) : addBusinessMinutes(iso, minutes, ctx.hours, ctx.holidays);
}

export function dueDates(createdAt: string, p: Priority, ctx: SlaContext = DEFAULT_CONTEXT) {
  const t = ctx.sla[p];
  return { firstResponseDue: addTarget(createdAt, t.firstResponse, t.clock, ctx), resolveDue: addTarget(createdAt, t.resolve, t.clock, ctx) };
}

export type Tone = "good" | "warn" | "bad" | "quiet";

export interface SlaView {
  /** What the clock is measuring right now. */
  target: "first response" | "resolution" | "none";
  /** Minutes left; negative when overdue. Null when paused or done. */
  minutesLeft: number | null;
  paused: boolean;
  breached: boolean;
  /** Three quarters or more of the time allowed has gone. */
  atRisk: boolean;
  tone: Tone;
  label: string;
  /** The deadline being measured. */
  due?: string;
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
  const base = { paused: false, breached: false, atRisk: false };
  if (!isOpen(t)) return { ...base, target: "none", minutesLeft: null, tone: "quiet", label: t.mergedInto ? `Merged into ${t.mergedInto}` : t.status === "resolved" ? "Resolved" : "Closed" };
  const target = t.firstRespondedAt ? "resolution" : "first response";
  if (t.pausedAt) return { ...base, target, minutesLeft: null, paused: true, tone: "quiet", label: "Paused, waiting on customer" };
  const dueIso = t.firstRespondedAt ? t.resolveDue : t.firstResponseDue;
  const due = new Date(dueIso).getTime();
  const left = (due - now.getTime()) / MIN;
  const breached = left < 0;
  const span = due - new Date(t.createdAt).getTime();
  const used = span > 0 ? (now.getTime() - new Date(t.createdAt).getTime()) / span : 1;
  const atRisk = !breached && (used >= AT_RISK || left <= 60);
  const tone: Tone = breached ? "bad" : atRisk ? "warn" : "good";
  const what = target === "first response" ? "Reply" : "Resolve";
  return { ...base, target, minutesLeft: left, breached, atRisk, tone, due: dueIso, label: breached ? `${what} overdue by ${duration(left)}` : `${what} due in ${duration(left)}` };
}

/** Moves the resolution target later by the time spent waiting on the customer, counted on the priority's clock. */
export function resumeAfterPause(t: Pick<Ticket, "pausedAt" | "resolveDue" | "priority">, now: string, ctx: SlaContext = DEFAULT_CONTEXT): string {
  if (!t.pausedAt) return t.resolveDue;
  const clock = ctx.sla[t.priority].clock;
  if (clock === "24x7") {
    const paused = new Date(now).getTime() - new Date(t.pausedAt).getTime();
    return new Date(new Date(t.resolveDue).getTime() + Math.max(0, paused)).toISOString();
  }
  const pausedWork = businessMinutesBetween(t.pausedAt, now, ctx.hours, ctx.holidays);
  return addBusinessMinutes(t.resolveDue, pausedWork, ctx.hours, ctx.holidays);
}

/** Short day-and-time label in IST, for deadlines more than a few hours away. */
export function dueLabel(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

export type View = "mine" | "following" | "unassigned" | "open" | "at-risk" | "overdue" | "done" | "all";

export const VIEW_LABEL: Record<View, string> = {
  mine: "My tickets",
  following: "Following",
  unassigned: "Unassigned",
  open: "All open",
  "at-risk": "At risk",
  overdue: "Overdue",
  done: "Resolved",
  all: "Everything",
};

export function inView(t: Ticket, view: View, meId: string, now: Date = new Date()): boolean {
  switch (view) {
    case "mine": return isOpen(t) && t.assigneeId === meId;
    case "following": return isOpen(t) && (t.followers ?? []).includes(meId);
    case "at-risk": return slaView(t, now).atRisk;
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
  const hay = `${t.id} ${t.subject} ${t.requester.name} ${t.requester.email} ${t.requester.company ?? ""} ${t.tags.join(" ")} ${(t.fields ?? []).map((f) => f.value).join(" ")}`.toLowerCase();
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
    return v.breached || v.atRisk;
  }).length;
}

/** Ids of open tickets the ticket could be merged into: same requester email first, then the rest. */
export function mergeCandidates(list: Ticket[], t: Ticket): Ticket[] {
  const others = list.filter((x) => x.id !== t.id && isOpen(x) && !x.mergedInto);
  const same = others.filter((x) => x.requester.email.toLowerCase() === t.requester.email.toLowerCase());
  return [...same, ...others.filter((x) => !same.includes(x))];
}

/** Fills a form's subject template with the answers given. */
export function fillSubject(template: string, answers: Record<string, string>): string {
  return template.replace(/\{([a-z0-9-]+)\}/g, (_, k: string) => answers[k]?.trim() || "…").replace(/\s+/g, " ").trim();
}
