import type { Holiday, LeaveRequest, LeaveType, Person } from "../data/types";

const TZ = "Asia/Kolkata";

export const LEAVE_LABEL: Record<LeaveType, string> = { casual: "Casual leave", sick: "Sick leave", earned: "Earned leave", unpaid: "Unpaid leave" };

/** Days a year for each paid leave type. Unpaid leave has no allowance. */
export const ALLOWANCE: Record<Exclude<LeaveType, "unpaid">, number> = { casual: 12, sick: 12, earned: 18 };

/** Today's date in India, yyyy-mm-dd. */
export function todayISO(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now);
}

export function addDays(date: string, n: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function weekday(date: string): number {
  return new Date(date + "T00:00:00Z").getUTCDay();
}

export const isWeekend = (date: string) => weekday(date) === 0 || weekday(date) === 6;

export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Working days in a range: weekends and holidays don't count; a half day counts 0.5. */
export function workingDays(from: string, to: string, holidays: Pick<Holiday, "date">[], half?: LeaveRequest["half"]): number {
  if (to < from) return 0;
  const off = new Set(holidays.map((h) => h.date));
  const n = eachDay(from, to).filter((d) => !isWeekend(d) && !off.has(d)).length;
  return half && from === to && n === 1 ? 0.5 : n;
}

export interface Balance {
  type: Exclude<LeaveType, "unpaid">;
  allowance: number;
  taken: number;
  pending: number;
  left: number;
}

/** Balances for a calendar year from the person's requests. Pending requests are held against the balance. */
export function balances(requests: LeaveRequest[], personId: string, year: number, allowance: Record<keyof typeof ALLOWANCE, number> = ALLOWANCE): Balance[] {
  return (Object.keys(ALLOWANCE) as (keyof typeof ALLOWANCE)[]).map((type) => {
    const mine = requests.filter((r) => r.personId === personId && r.type === type && r.from.startsWith(String(year)));
    const taken = mine.filter((r) => r.status === "approved").reduce((s, r) => s + r.days, 0);
    const pending = mine.filter((r) => r.status === "pending").reduce((s, r) => s + r.days, 0);
    return { type, allowance: allowance[type], taken, pending, left: allowance[type] - taken - pending };
  });
}

export function overlaps(a: Pick<LeaveRequest, "from" | "to">, b: Pick<LeaveRequest, "from" | "to">): boolean {
  return a.from <= b.to && b.from <= a.to;
}

export const isActive = (r: Pick<LeaveRequest, "status">) => r.status === "pending" || r.status === "approved";

/** Problems with a new request, or null if it can be submitted. */
export function leaveError(
  input: Pick<LeaveRequest, "type" | "from" | "to" | "half" | "personId">,
  ctx: { requests: LeaveRequest[]; holidays: Holiday[]; today: string; allowance?: Record<keyof typeof ALLOWANCE, number> },
): string | null {
  if (!input.from || !input.to) return "Choose the dates";
  if (input.to < input.from) return "The end date is before the start date";
  if (input.half && input.from !== input.to) return "Half days are for a single day";
  if (input.from < addDays(ctx.today, -30)) return "Leave more than 30 days ago needs HR to record it";
  const days = workingDays(input.from, input.to, ctx.holidays, input.half);
  if (days === 0) return "Those dates are all weekends or holidays";
  if (ctx.requests.some((r) => r.personId === input.personId && isActive(r) && overlaps(r, input))) return "You already have leave on some of these days";
  if (input.type !== "unpaid") {
    const b = balances(ctx.requests, input.personId, Number(input.from.slice(0, 4)), ctx.allowance).find((x) => x.type === input.type)!;
    if (days > b.left) return `Only ${b.left} ${LEAVE_LABEL[input.type].toLowerCase()} days left this year`;
  }
  return null;
}

/** Who approves a person's leave: their manager. HR can approve anyone's. Nobody approves their own. */
export function canDecide(approver: Pick<Person, "id" | "roles">, requester: Pick<Person, "id" | "managerId">): boolean {
  if (approver.id === requester.id) return false;
  return requester.managerId === approver.id || approver.roles.includes("hr");
}

/** People away on a date (approved leave). */
export function awayOn(date: string, requests: LeaveRequest[]): LeaveRequest[] {
  return requests.filter((r) => r.status === "approved" && r.from <= date && date <= r.to && !isWeekend(date));
}

/** "14 to 16 Dec", "14 Dec" or "14 Dec, morning". */
export function rangeLabel(r: Pick<LeaveRequest, "from" | "to" | "half">): string {
  const f = (d: string, withMonth: boolean) =>
    new Intl.DateTimeFormat("en-IN", { day: "numeric", ...(withMonth ? { month: "short" } : {}), timeZone: "UTC" }).format(new Date(d + "T00:00:00Z"));
  if (r.from === r.to) return f(r.from, true) + (r.half ? `, ${r.half}` : "");
  const sameMonth = r.from.slice(0, 7) === r.to.slice(0, 7);
  return `${f(r.from, !sameMonth)} to ${f(r.to, true)}`;
}

/** The month grid for a calendar: weeks starting Monday, with blanks outside the month. */
export function monthGrid(year: number, month: number): (string | null)[][] {
  const first = `${year}-${String(month).padStart(2, "0")}-01`;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lead = (weekday(first) + 6) % 7;
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => addDays(first, i))];
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
