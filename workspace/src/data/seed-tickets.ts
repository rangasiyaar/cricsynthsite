import { addMinutes, dueDates, DEFAULT_CONTEXT } from "../lib/tickets";
import { HOLIDAYS } from "./seed-people";
import type { Priority, Queue, Requester, Ticket, TicketEvent, TicketStatus } from "./types";

// Sample tickets, timed relative to when the sample data is created. Customers and companies are fictional.

interface Spec {
  n: number;
  subject: string;
  requester: Requester;
  queue: Queue;
  priority: Priority;
  status: TicketStatus;
  assigneeId?: string;
  tags?: string[];
  source?: Ticket["source"];
  /** Minutes ago the ticket was opened. */
  opened: number;
  /** Minutes after opening that the first reply went out, if it did. */
  replied?: number;
  /** Minutes ago it started waiting on the customer, if pending. */
  pausedFor?: number;
  /** Minutes ago it was resolved. */
  resolved?: number;
  thread: { kind: TicketEvent["kind"]; after: number; text: string; authorId?: string }[];
}

const cust = (name: string, company: string, domain: string): Requester => ({
  name,
  company,
  email: `${name.split(" ")[0].toLowerCase()}@${domain}`,
});

const SPECS: Spec[] = [
  {
    n: 1042, subject: "API key stopped working after upgrading to Pro", requester: cust("Nikhil Bhatt", "Fantasy Pundit", "fantasypundit.example"),
    queue: "support", priority: "P2", status: "open", assigneeId: "priya", tags: ["api-keys", "billing"], source: "email", opened: 180, replied: 25,
    thread: [
      { kind: "customer", after: 0, text: "Hi, we upgraded to Pro this morning and since then every request returns 401. Our key starts with cs_live_9f. Can you help? Our match-day posts go out at 6 pm." },
      { kind: "note", after: 10, authorId: "priya", text: "Upgrade flow issued a new key and revoked the old one. Customer probably hasn't seen the new key. Checking with Ishaan whether the email mentions it." },
      { kind: "reply", after: 25, authorId: "priya", text: "Hi Nikhil, thanks for flagging this. When an account moves to a new plan we issue a fresh API key. You'll find it under Account, API keys. Could you try the new key and let me know?" },
      { kind: "customer", after: 160, text: "Found it, thanks. One question: can we keep the old key active for a day while we roll out the change?" },
    ],
  },
  {
    n: 1043, subject: "Win probability looks wrong for yesterday's chase", requester: cust("Aisha Rahman", "Cover Drive Media", "coverdrive.example"),
    queue: "data", priority: "P3", status: "open", assigneeId: "sameer", tags: ["forecast"], source: "web", opened: 60 * 20, replied: 60 * 3,
    thread: [
      { kind: "customer", after: 0, text: "Your live win probability had the chasing side at 12% with 40 needed off 30 balls and 8 wickets left. That seems low. Can you check?" },
      { kind: "reply", after: 60 * 3, authorId: "sameer", text: "Thanks Aisha. We're replaying that innings through the model now and will come back with what we find." },
    ],
  },
  {
    n: 1044, subject: "Invoice shows the wrong GST number", requester: cust("Rakesh Iyer", "Stumps and Bails Pvt Ltd", "stumpsbails.example"),
    queue: "billing", priority: "P3", status: "pending", assigneeId: "rahul", tags: ["invoice", "gst"], source: "email", opened: 60 * 26, replied: 60 * 2, pausedFor: 60 * 20,
    thread: [
      { kind: "customer", after: 0, text: "Our November invoice has an old GSTIN. Please reissue with the correct one." },
      { kind: "reply", after: 60 * 2, authorId: "rahul", text: "Hi Rakesh, happy to reissue. Could you send the correct GSTIN and the billing address as it appears on your registration?" },
      { kind: "status", after: 60 * 2, authorId: "rahul", text: "Waiting on customer" },
    ],
  },
  {
    n: 1045, subject: "MCP connector returns empty match list", requester: cust("Devika Menon", "Third Man Analytics", "thirdman.example"),
    queue: "support", priority: "P1", status: "open", assigneeId: "ishaan", tags: ["mcp", "outage?"], source: "email", opened: 70, replied: 12,
    thread: [
      { kind: "customer", after: 0, text: "Since about an hour ago list_matches returns an empty array for every competition. Nothing changed on our side." },
      { kind: "reply", after: 12, authorId: "ishaan", text: "Thanks Devika, we can reproduce this and are on it. I'll update you within the hour." },
      { kind: "note", after: 30, authorId: "ishaan", text: "Edge data cache had an empty fixtures file after the 09:41 run. Re-running the job now." },
    ],
  },
  {
    n: 1046, subject: "Request: ball-by-ball export for a research project", requester: cust("Prof. Anand Kulkarni", "Institute of Sports Science", "iss.example"),
    queue: "support", priority: "P4", status: "new", tags: ["sales"], source: "web", opened: 60 * 5,
    thread: [{ kind: "customer", after: 0, text: "We'd like to use your data for a study on death-over bowling. Is there an academic plan?" }],
  },
  {
    n: 1047, subject: "Dream team endpoint times out", requester: cust("Sahil Arora", "Gully Fantasy", "gullyfantasy.example"),
    queue: "support", priority: "P2", status: "new", tags: ["api"], source: "email", opened: 60 * 4 + 20,
    thread: [{ kind: "customer", after: 0, text: "POST /v2/fantasy/team takes over 30 seconds and then fails with 504, for every match today." }],
  },
  {
    n: 1048, subject: "Laptop battery swelling", requester: { name: "Neha Gupta", email: "neha@cricsynthesis.in", personId: "neha" },
    queue: "it", priority: "P2", status: "open", assigneeId: "karthik", tags: ["hardware"], source: "internal", opened: 60 * 6, replied: 40,
    thread: [
      { kind: "customer", after: 0, text: "My laptop's trackpad is bulging, I think the battery is swelling. Should I stop using it?" },
      { kind: "reply", after: 40, authorId: "karthik", text: "Yes, please shut it down and keep it off the charger. I'll arrange a replacement for tomorrow." },
    ],
  },
  {
    n: 1049, subject: "Salary certificate for a home loan", requester: { name: "Aditya Joshi", email: "aditya@cricsynthesis.in", personId: "aditya" },
    queue: "people", priority: "P3", status: "open", assigneeId: "meera", tags: ["letters"], source: "internal", opened: 60 * 30, replied: 60 * 4,
    thread: [
      { kind: "customer", after: 0, text: "Could I get a salary certificate addressed to my bank for a home loan application?" },
      { kind: "reply", after: 60 * 4, authorId: "meera", text: "Sure Aditya. I'll have it signed and shared by tomorrow." },
    ],
  },
  {
    n: 1050, subject: "Venue stats for Wankhede missing 2025 matches", requester: cust("Kunal Shah", "Boundary Line", "boundaryline.example"),
    queue: "data", priority: "P3", status: "on-hold", assigneeId: "rohan", tags: ["venues"], source: "web", opened: 60 * 48, replied: 60 * 2,
    thread: [
      { kind: "customer", after: 0, text: "The venue profile for Wankhede stops at 2024." },
      { kind: "reply", after: 60 * 2, authorId: "rohan", text: "Thanks Kunal. The 2025 season is waiting on a data source fix; we'll update you when it's loaded." },
      { kind: "status", after: 60 * 3, authorId: "rohan", text: "On hold" },
    ],
  },
  {
    n: 1039, subject: "How do I rotate my API key?", requester: cust("Meghna Rao", "Square Leg Labs", "squareleg.example"),
    queue: "support", priority: "P4", status: "resolved", assigneeId: "farhan", tags: ["api-keys"], source: "email", opened: 60 * 72, replied: 60, resolved: 60 * 60,
    thread: [
      { kind: "customer", after: 0, text: "Is there a way to rotate our key without downtime?" },
      { kind: "reply", after: 60, authorId: "farhan", text: "Yes: create a second key under Account, API keys, switch your services over, then revoke the old one." },
      { kind: "status", after: 60 * 12, authorId: "farhan", text: "Resolved" },
    ],
  },
  {
    n: 1040, subject: "Refund for duplicate payment", requester: cust("Harsh Vardhan", "Silly Point Sports", "sillypoint.example"),
    queue: "billing", priority: "P2", status: "closed", assigneeId: "rahul", tags: ["refund"], source: "email", opened: 60 * 24 * 6, replied: 90, resolved: 60 * 24 * 4,
    thread: [
      { kind: "customer", after: 0, text: "We were charged twice for December." },
      { kind: "reply", after: 90, authorId: "rahul", text: "Sorry about that. The duplicate charge has been refunded; it should reach your account in 5 to 7 working days." },
    ],
  },
];

export function ticketSeed(now = Date.now()): { tickets: Ticket[]; nextTicket: number } {
  const ago = (min: number) => new Date(now - min * 60_000).toISOString();
  let e = 0;
  const tickets = SPECS.map((s): Ticket => {
    const createdAt = ago(s.opened);
    const due = dueDates(createdAt, s.priority, { ...DEFAULT_CONTEXT, holidays: HOLIDAYS.map((h) => h.date) });
    const events: TicketEvent[] = [
      { id: `e${++e}`, kind: "created", at: createdAt, text: `Opened by ${s.source === "internal" ? s.requester.name : "email or web form"}` },
      ...s.thread.map((t) => ({ id: `e${++e}`, kind: t.kind, at: addMinutes(createdAt, t.after), authorId: t.authorId, text: t.text })),
    ];
    const last = events.reduce((m, x) => (x.at > m ? x.at : m), createdAt);
    return {
      id: `T-${s.n}`,
      subject: s.subject,
      requester: s.requester,
      queue: s.queue,
      priority: s.priority,
      status: s.status,
      assigneeId: s.assigneeId,
      tags: s.tags ?? [],
      source: s.source ?? "email",
      createdAt,
      updatedAt: last,
      firstResponseDue: due.firstResponseDue,
      firstRespondedAt: s.replied !== undefined ? addMinutes(createdAt, s.replied) : undefined,
      resolveDue: due.resolveDue,
      pausedAt: s.pausedFor !== undefined ? ago(s.pausedFor) : undefined,
      resolvedAt: s.resolved !== undefined ? ago(s.resolved) : undefined,
      events,
    };
  });
  return { tickets, nextTicket: 1051 };
}
