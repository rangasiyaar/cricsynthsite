import { addMinutes, dueDates, DEFAULT_CONTEXT } from "../lib/tickets";
import { HOLIDAYS } from "./seed-people";
import type { Article, Priority, Queue, RequestForm, Ticket } from "./types";

// Sample help articles, request forms and a month of resolved tickets for reports. Customers are fictional.

const ctx = { ...DEFAULT_CONTEXT, holidays: HOLIDAYS.map((h) => h.date) };

export function articleSeed(now = Date.now()): Article[] {
  const ago = (days: number) => new Date(now - days * 86_400_000).toISOString();
  const a = (x: Omit<Article, "helpful" | "uses" | "updatedAt"> & { days: number; uses?: number; up?: number; down?: number }): Article => ({
    id: x.id, title: x.title, body: x.body, tags: x.tags, queue: x.queue, audience: x.audience, authorId: x.authorId, draft: x.draft,
    updatedAt: ago(x.days), uses: x.uses ?? 0, helpful: { up: x.up ?? 0, down: x.down ?? 0 },
  });
  return [
    a({
      id: "api-key-after-plan-change", title: "Your API key after a plan change", audience: "public", queue: "support", authorId: "priya", tags: ["api-keys", "billing", "upgrade"], days: 12, uses: 14, up: 9, down: 1,
      body: "When your account moves to a new plan we issue a **fresh API key**, and the previous key stops working straight away.\n\n- Sign in and open **Account, API keys** to copy the new key.\n- Update the key wherever you call the API: servers, scripts and scheduled jobs.\n- Requests with the old key return *401 Unauthorized*.\n\nIf the new key doesn't appear, reply to your ticket and we'll check the upgrade.",
    }),
    a({
      id: "fixing-401-errors", title: "Fixing 401 Unauthorized errors", audience: "public", queue: "support", authorId: "farhan", tags: ["api-keys", "errors", "401"], days: 30, uses: 9, up: 6,
      body: "A *401* means the API didn't accept your key. Check these in order:\n\n1. The key is sent in the `X-API-Key` header, or as `Authorization: Bearer <key>`.\n2. There are no spaces or line breaks around the key.\n3. The key is the current one. Plan changes issue a new key.\n4. The account isn't disabled.\n\nStill stuck? Send us the time of a failed request (with time zone) and the first 10 characters of the key. **Never send the whole key.**",
    }),
    a({
      id: "daily-request-limits", title: "Daily request limits and what happens when you reach one", audience: "public", queue: "support", authorId: "priya", tags: ["limits", "quota", "429"], days: 20, uses: 6, up: 5,
      body: "Each plan has a daily request limit. When you reach it, the API answers *429 Too Many Requests* until the limit resets at **05:30 IST**.\n\n- Your usage so far today is on the dashboard under **Usage**.\n- Cache responses you reuse, such as venue and player profiles.\n- Need more? A higher plan raises the limit straight away.",
    }),
    a({
      id: "forecast-changes", title: "Why a forecast changes before the match", audience: "public", queue: "data", authorId: "sameer", tags: ["forecast", "toss", "playing-xi"], days: 8, uses: 4, up: 3,
      body: "Forecasts are updated when new information arrives, most often when the **playing XIs** and the **toss** are confirmed. A change of a few points either way at that moment is normal.\n\nIf a forecast looks wrong after the XIs are out, tell us the match and what you expected.",
    }),
    a({
      id: "refunds-and-plan-changes", title: "How refunds and plan changes work", audience: "public", queue: "billing", authorId: "rahul", tags: ["refund", "billing", "plan"], days: 40, uses: 3, up: 2,
      body: "- **Upgrades** take effect straight away and you get a new API key.\n- **Downgrades** take effect at the end of the current period.\n- **Refunds** for a paid period are considered within 7 days of payment if the account made few requests.\n\nReply to your ticket with the payment reference and we'll look into it.",
    }),
    a({
      id: "report-wrong-data", title: "Reporting a wrong score, player or venue", audience: "public", queue: "data", authorId: "rohan", tags: ["data", "correction", "scorecard"], days: 15, uses: 5, up: 4, down: 1,
      body: "Tell us the **match** (teams and date), what's wrong and, if you can, a link to an official scorecard. Corrections usually appear after the next nightly data run.",
    }),
    a({
      id: "rotate-customer-key", title: "Rotating a customer's API key", audience: "internal", queue: "support", authorId: "ishaan", tags: ["api-keys", "admin-console"], days: 25, uses: 7,
      body: "Use this when a customer's key has leaked or they ask for a new one.\n\n1. Open the customer in the **admin console**, then **API keys**.\n2. Choose **Revoke**, then **Create key**. The old key stops working at once.\n3. Tell the customer to copy the new key from their dashboard. Never send keys by email.\n4. Add an internal note on the ticket with the time you rotated it.",
    }),
    a({
      id: "new-joiner-laptop", title: "Laptop setup checklist for new joiners", audience: "internal", queue: "it", authorId: "karthik", tags: ["laptop", "onboarding", "it"], days: 18, uses: 2,
      body: "- Full-disk encryption on, screen lock after 5 minutes.\n- Browser signed in with the work Google account.\n- Password manager installed and shared vaults added.\n- GitHub account added to the organisation with two-step sign-in.\n- Record the asset tag and serial number on the ticket.",
    }),
    a({
      id: "p1-escalation", title: "Escalating a P1 incident", audience: "internal", queue: "support", authorId: "meera", tags: ["incident", "p1", "escalation"], days: 10, uses: 3,
      body: "A **P1** means a paying customer can't use the API, or data on the site is badly wrong during a live match.\n\n1. Set the ticket to P1 and assign it to yourself.\n2. Post in **#ops** with the ticket number and @here.\n3. Update the customer at least every hour until it's fixed.\n4. After the fix, add a short note on the cause.",
    }),
    a({
      id: "webhooks-draft", title: "Receiving match updates by webhook", audience: "public", queue: "support", authorId: "ishaan", tags: ["webhooks"], days: 2, draft: true,
      body: "Draft: webhooks aren't available yet. This article is ready for when they are.",
    }),
  ];
}

export const formSeed: RequestForm[] = [
  {
    id: "laptop", name: "New laptop or equipment", description: "A laptop, monitor, headset or other kit for work.", icon: "💻", audience: "staff", queue: "it", priority: "P3",
    subject: "Equipment request: {item}",
    fields: [
      { id: "item", label: "What do you need?", type: "select", options: ["Laptop", "Monitor", "Keyboard and mouse", "Headset", "Other"], required: true },
      { id: "reason", label: "Why do you need it?", type: "textarea", required: true },
      { id: "by", label: "Needed by", type: "date" },
    ],
  },
  {
    id: "access", name: "Access to a tool", description: "Get added to a service we use, or change your access level.", icon: "🔑", audience: "staff", queue: "it", priority: "P3",
    subject: "Access to {tool} ({level})",
    fields: [
      { id: "tool", label: "Tool", type: "select", options: ["GitHub", "Cloudflare", "Supabase", "Firebase", "Google Analytics", "Search Console", "Other"], required: true },
      { id: "level", label: "Access level", type: "select", options: ["Read only", "Edit", "Admin"], required: true },
      { id: "reason", label: "What do you need it for?", type: "textarea", required: true, help: "Your manager is asked to approve admin access." },
    ],
  },
  {
    id: "locked", name: "Locked out or password reset", description: "You can't sign in to a work account.", icon: "🔒", audience: "staff", queue: "it", priority: "P2",
    subject: "Locked out of {account}",
    fields: [
      { id: "account", label: "Which account?", type: "text", required: true },
      { id: "details", label: "What happens when you try?", type: "textarea" },
    ],
  },
  {
    id: "letter", name: "Letter from HR", description: "Salary certificate, employment verification or address proof.", icon: "📄", audience: "staff", queue: "people", priority: "P3",
    subject: "{type} request",
    fields: [
      { id: "type", label: "Letter", type: "select", options: ["Salary certificate", "Employment verification", "Address proof letter", "Experience letter"], required: true },
      { id: "purpose", label: "Who is it for?", type: "text", help: "For example, a bank or a visa application." },
      { id: "by", label: "Needed by", type: "date" },
    ],
  },
  {
    id: "payroll", name: "Payslip or salary question", description: "A question about pay, deductions or a payslip.", icon: "💰", audience: "staff", queue: "people", priority: "P3",
    subject: "Salary question for {month}",
    fields: [
      { id: "month", label: "Which month?", type: "text", required: true },
      { id: "question", label: "Your question", type: "textarea", required: true, help: "Only HR can see this ticket." },
    ],
  },
  {
    id: "apikey", name: "API key problem", description: "A customer's key is rejected, missing or leaked.", icon: "🗝️", audience: "customer", queue: "support", priority: "P2",
    subject: "API key problem: {error}",
    fields: [
      { id: "prefix", label: "First 10 characters of the key", type: "text", help: "Never record a whole key." },
      { id: "error", label: "Error they see", type: "select", options: ["401 Unauthorized", "403 Forbidden", "429 Too Many Requests", "Key missing from dashboard", "Key leaked"], required: true },
      { id: "details", label: "What the customer said", type: "textarea", required: true },
    ],
  },
  {
    id: "refund", name: "Refund or plan change", description: "A customer wants a refund, downgrade or invoice change.", icon: "🧾", audience: "customer", queue: "billing", priority: "P3",
    subject: "{request} for {plan} plan",
    fields: [
      { id: "request", label: "Request", type: "select", options: ["Refund", "Downgrade", "Invoice change"], required: true },
      { id: "plan", label: "Current plan", type: "select", options: ["Pro", "Enterprise"], required: true },
      { id: "details", label: "What the customer said", type: "textarea", required: true },
    ],
  },
  {
    id: "data", name: "Wrong data or forecast", description: "A score, player, venue or forecast looks wrong.", icon: "📊", audience: "customer", queue: "data", priority: "P3",
    subject: "Data issue: {match}",
    fields: [
      { id: "match", label: "Match (teams and date)", type: "text", required: true },
      { id: "wrong", label: "What's wrong?", type: "textarea", required: true },
      { id: "source", label: "Link to an official scorecard", type: "text" },
    ],
  },
];

// ---------- a month of history for reports ----------

/** Small seeded random generator, so the sample month is the same every time. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const HISTORY: { queue: Queue; subject: string; company: string; owners: string[]; tags: string[] }[] = [
  { queue: "support", subject: "Requests timing out during the evening match", company: "Boundary Bulletin", owners: ["priya", "farhan"], tags: ["latency"] },
  { queue: "support", subject: "How do we page through player results?", company: "Leg Slip Labs", owners: ["farhan", "priya"], tags: ["how-to"] },
  { queue: "support", subject: "401 after rotating our key", company: "Fantasy Pundit", owners: ["priya"], tags: ["api-keys"] },
  { queue: "support", subject: "Hit the daily limit earlier than expected", company: "Third Man Media", owners: ["farhan"], tags: ["limits"] },
  { queue: "support", subject: "Which endpoint gives venue averages?", company: "Cover Drive Club", owners: ["priya", "meera"], tags: ["how-to"] },
  { queue: "billing", subject: "Invoice needs our GST number", company: "Long On Analytics", owners: ["rahul"], tags: ["invoice"] },
  { queue: "billing", subject: "Charged twice for December", company: "Square Leg Sports", owners: ["rahul"], tags: ["refund"] },
  { queue: "data", subject: "Wrong bowler on the 18th over", company: "Boundary Bulletin", owners: ["rohan", "sameer"], tags: ["scorecard"] },
  { queue: "data", subject: "Venue listed under the old name", company: "Gully Stats", owners: ["sameer"], tags: ["venue"] },
  { queue: "data", subject: "Player missing from the squad list", company: "Leg Slip Labs", owners: ["rohan"], tags: ["squad"] },
  { queue: "it", subject: "Need access to Search Console", company: "", owners: ["karthik"], tags: ["access"] },
  { queue: "it", subject: "Second monitor for the office desk", company: "", owners: ["karthik"], tags: ["equipment"] },
  { queue: "people", subject: "Salary certificate for a home loan", company: "", owners: ["rahul"], tags: ["letter"] },
];

const NAMES = ["Asha", "Varun", "Mehul", "Ritu", "Kabir", "Leena", "Tarun", "Nisha", "Omkar", "Pooja", "Yash", "Gauri"];
const STAFF: Record<string, string> = { sameer: "Sameer Patil", divya: "Divya Iyer", zoya: "Zoya Khan", neha: "Neha Gupta", aditya: "Aditya Joshi" };

export function historySeed(now = Date.now(), firstNumber = 1000, count = 42): Ticket[] {
  const r = rng(20261209);
  const out: Ticket[] = [];
  for (let i = 0; i < count; i++) {
    const h = HISTORY[Math.floor(r() * HISTORY.length)];
    const priority: Priority = (["P2", "P3", "P3", "P3", "P4", "P2", "P1"] as Priority[])[Math.floor(r() * 7)];
    // Opened between 30 and 2 days ago.
    const createdAt = new Date(now - (2 + r() * 28) * 86_400_000).toISOString();
    const due = dueDates(createdAt, priority, ctx);
    // Most first replies land inside the target; about one in seven run late.
    const late = r() < 0.15;
    const replySpan = new Date(due.firstResponseDue).getTime() - new Date(createdAt).getTime();
    const firstRespondedAt = late
      ? addMinutes(due.firstResponseDue, 30 + r() * 240)
      : new Date(new Date(createdAt).getTime() + replySpan * (0.1 + r() * 0.6)).toISOString();

    const resolveLate = r() < 0.18;
    const span = new Date(due.resolveDue).getTime() - new Date(createdAt).getTime();
    let resolvedAt = new Date(new Date(createdAt).getTime() + span * (resolveLate ? 1.1 + r() * 0.6 : 0.2 + r() * 0.7)).toISOString();
    if (resolvedAt > new Date(now - 3_600_000).toISOString()) resolvedAt = new Date(now - 3_600_000).toISOString();
    const internal = h.queue === "it" || h.queue === "people";
    const staff = Object.keys(STAFF)[Math.floor(r() * 5)];
    const name = NAMES[Math.floor(r() * NAMES.length)];
    const owner = h.owners[Math.floor(r() * h.owners.length)];
    const ratingRoll = r();
    const rating = internal || ratingRoll > 0.7 ? undefined : { score: (ratingRoll < 0.6 ? "good" : "bad") as "good" | "bad", at: addMinutes(resolvedAt, 90) };
    const id = `T-${firstNumber + i}`;
    out.push({
      id,
      subject: h.subject,
      requester: internal
        ? { name: STAFF[staff], email: `${staff}@cricsynthesis.in`, personId: staff }
        : { name: `${name} ${h.company.split(" ")[0]}`, email: `${name.toLowerCase()}@${h.company.toLowerCase().replace(/\s+/g, "")}.example`, company: h.company },
      queue: h.queue,
      priority,
      status: "closed",
      assigneeId: owner,
      tags: h.tags,
      source: internal ? "internal" : "email",
      createdAt,
      updatedAt: rating?.at ?? resolvedAt,
      ...due,
      firstRespondedAt,
      resolvedAt,
      rating: rating && rating.at < new Date(now).toISOString() ? rating : undefined,
      events: [
        { id: `${id}-1`, kind: "created", at: createdAt, text: internal ? `Opened by ${STAFF[staff]}` : "Opened by email or web form" },
        { id: `${id}-2`, kind: "customer", at: createdAt, text: `${h.subject}. Could you take a look?` },
        { id: `${id}-3`, kind: "reply", at: firstRespondedAt, authorId: owner, text: "Thanks, we're on it and will update you shortly." },
        { id: `${id}-4`, kind: "status", at: resolvedAt, authorId: owner, from: "Open", to: "Resolved", text: "Resolved" },
        { id: `${id}-5`, kind: "status", at: addMinutes(resolvedAt, 3 * 24 * 60) < new Date(now).toISOString() ? addMinutes(resolvedAt, 3 * 24 * 60) : resolvedAt, from: "Resolved", to: "Closed", text: "Closed" },
      ],
    });
  }
  return out;
}
