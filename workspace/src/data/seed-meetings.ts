import type { Meeting } from "./types";

/** Sample meetings around today, on the quarter hour in India time. */
export function meetingSeed(now = Date.now()): Meeting[] {
  // Today at a given IST hour and minute.
  const ist = (dayOffset: number, h: number, m = 0) => {
    const d = new Date(now + 5.5 * 3600_000);
    d.setUTCDate(d.getUTCDate() + dayOffset);
    d.setUTCHours(h, m, 0, 0);
    return new Date(d.getTime() - 5.5 * 3600_000).toISOString();
  };
  const created = new Date(now - 3 * 86_400_000).toISOString();
  return [
    { id: "mt-standup", title: "Support stand-up", hostId: "meera", inviteeIds: ["priya", "farhan", "rahul"], channelId: "c-support", start: ist(0, 10, 0), minutes: 15, agenda: "Overdue tickets, today's owners", createdAt: created },
    { id: "mt-data", title: "Nightly run review", hostId: "ananya", inviteeIds: ["rohan", "aditya", "sameer", "vikram"], channelId: "c-data", start: ist(0, 17, 30), minutes: 30, agenda: "Missing XIs, Chepauk duplicate", createdAt: created },
    { id: "mt-1on1", title: "Meera and Priya 1:1", hostId: "meera", inviteeIds: ["priya"], start: ist(0, 16, 0), minutes: 30, createdAt: created },
    { id: "mt-allhands", title: "December all-hands", hostId: "arjun", inviteeIds: ["meera", "vikram", "ananya", "sneha", "rohan", "aditya", "sameer", "ishaan", "neha", "karthik", "divya", "kavya", "priya", "farhan", "zoya", "rahul", "tanvi"], start: ist(2, 16, 0), minutes: 60, agenda: "Q4 numbers, Workspace launch, Q1 hiring", createdAt: created },
    { id: "mt-design", title: "Workspace screens review", hostId: "kavya", inviteeIds: ["vikram", "neha", "meera"], start: ist(1, 11, 30), minutes: 45, createdAt: created },
  ];
}
