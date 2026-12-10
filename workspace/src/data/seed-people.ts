import { addDays, isWeekend, todayISO, workingDays } from "../lib/leave";
import type { Holiday, LeaveRequest, OnboardingTask } from "./types";

// Fixed-date public holidays only. The full list with festival dates comes from HR each year.
export const HOLIDAYS: Holiday[] = [
  { date: "2026-12-25", name: "Christmas" },
  { date: "2027-01-01", name: "New Year's Day" },
  { date: "2027-01-26", name: "Republic Day" },
  { date: "2027-05-01", name: "May Day" },
  { date: "2027-08-15", name: "Independence Day" },
  { date: "2027-10-02", name: "Gandhi Jayanti" },
  { date: "2027-12-25", name: "Christmas" },
];

/** The nth working day from today (0 = today if it's a working day). Negative goes back. */
function workday(today: string, n: number): string {
  let d = today;
  const step = n < 0 ? -1 : 1;
  let left = Math.abs(n);
  while (isWeekend(d) || HOLIDAYS.some((h) => h.date === d)) d = addDays(d, step);
  while (left > 0) {
    d = addDays(d, step);
    if (!isWeekend(d) && !HOLIDAYS.some((h) => h.date === d)) left--;
  }
  return d;
}

export function peopleSeed(now = Date.now()): { leave: LeaveRequest[]; holidays: Holiday[]; onboarding: OnboardingTask[] } {
  const today = todayISO(new Date(now));
  const at = (minAgo: number) => new Date(now - minAgo * 60_000).toISOString();
  let n = 0;
  const req = (x: Omit<LeaveRequest, "id" | "days" | "createdAt"> & { createdMinAgo: number }): LeaveRequest => {
    const { createdMinAgo, ...rest } = x;
    return { id: `l${++n}`, days: workingDays(x.from, x.to, HOLIDAYS, x.half), createdAt: at(createdMinAgo), ...rest };
  };

  const leave: LeaveRequest[] = [
    req({ personId: "rohan", type: "casual", from: workday(today, 3), to: workday(today, 5), reason: "Family function in Pune", status: "pending", createdMinAgo: 95 }),
    req({ personId: "farhan", type: "sick", from: workday(today, 1), to: workday(today, 1), half: "morning", reason: "Doctor's appointment", status: "pending", createdMinAgo: 40 }),
    req({ personId: "zoya", type: "earned", from: workday(today, 8), to: workday(today, 12), reason: "Trip home", status: "pending", createdMinAgo: 60 * 26 }),
    req({ personId: "kavya", type: "casual", from: workday(today, 0), to: workday(today, 0), reason: "Personal work", status: "approved", approverId: "vikram", decidedAt: at(60 * 30), createdMinAgo: 60 * 48 }),
    req({ personId: "ananya", type: "earned", from: workday(today, 6), to: workday(today, 10), reason: "Holiday", status: "approved", approverId: "arjun", decidedAt: at(60 * 70), createdMinAgo: 60 * 80 }),
    req({ personId: "neha", type: "sick", from: workday(today, -1), to: workday(today, -1), reason: "Fever", status: "approved", approverId: "vikram", decidedAt: at(60 * 20), createdMinAgo: 60 * 22 }),
    req({ personId: "aditya", type: "casual", from: workday(today, 2), to: workday(today, 2), reason: "Bank work", status: "declined", approverId: "ananya", decidedAt: at(60 * 5), decisionNote: "That's the model release day. Could you move it to the following week?", createdMinAgo: 60 * 8 }),
    req({ personId: "meera", type: "earned", from: workday(today, -40), to: workday(today, -36), reason: "Vacation", status: "approved", approverId: "arjun", decidedAt: at(60 * 24 * 70), createdMinAgo: 60 * 24 * 75 }),
    req({ personId: "meera", type: "casual", from: workday(today, -15), to: workday(today, -15), reason: "Errands", status: "approved", approverId: "arjun", decidedAt: at(60 * 24 * 25), createdMinAgo: 60 * 24 * 26 }),
    req({ personId: "rohan", type: "sick", from: workday(today, -20), to: workday(today, -19), reason: "Flu", status: "approved", approverId: "ananya", decidedAt: at(60 * 24 * 28), createdMinAgo: 60 * 24 * 28 }),
    req({ personId: "priya", type: "casual", from: workday(today, 4), to: workday(today, 4), reason: "Sister's graduation", status: "approved", approverId: "meera", decidedAt: at(60 * 3), createdMinAgo: 60 * 5 }),
  ];

  // Leave from earlier in the year falls in the same year only if today is late enough; drop requests that cross into another year.
  const sameYear = leave.filter((r) => r.from.slice(0, 4) === r.to.slice(0, 4));

  const t = (title: string, ownerId: string, dueIn: number, doneMinAgo?: number): OnboardingTask => ({
    id: `o${++n}`,
    personId: "tanvi",
    title,
    ownerId,
    due: addDays(today, dueIn),
    ...(doneMinAgo !== undefined ? { doneAt: at(doneMinAgo) } : {}),
  });
  const onboarding: OnboardingTask[] = [
    t("Send offer letter and collect signed copy", "meera", -10, 60 * 24 * 12),
    t("Laptop, accounts and email set up", "karthik", -3, 60 * 24 * 4),
    t("Add to Workspace, chat channels and the team calendar", "meera", -2, 60 * 24 * 3),
    t("Welcome call with the founder", "arjun", -1, 60 * 24),
    t("Collect PAN, Aadhaar and bank details for payroll", "rahul", 2),
    t("Read the leave and code of conduct policies", "tanvi", 3),
    t("Shadow two hiring calls", "meera", 5),
    t("30-day check-in", "meera", 28),
  ];

  return { leave: sameYear, holidays: HOLIDAYS, onboarding };
}
