import type { Announcement, Channel, Message } from "./types";

// Sample conversations, timed relative to when the sample data is first created so they always look recent.

const ALL = [
  "arjun", "meera", "vikram", "ananya", "sneha", "rohan", "aditya", "sameer", "ishaan",
  "neha", "karthik", "divya", "kavya", "priya", "farhan", "zoya", "rahul", "tanvi",
];

export function chatSeed(now = Date.now()) {
  const ago = (min: number) => new Date(now - min * 60_000).toISOString();
  const created = ago(60 * 24 * 200);

  const channels: Channel[] = [
    { id: "c-general", kind: "channel", name: "general", topic: "Company-wide news and questions", memberIds: ALL, createdBy: "arjun", createdAt: created },
    { id: "c-support", kind: "channel", name: "support", topic: "Customer tickets that need a hand", memberIds: ["meera", "priya", "farhan", "arjun", "vikram", "ishaan", "rohan"], createdBy: "meera", createdAt: created },
    { id: "c-data", kind: "channel", name: "data", topic: "Pipelines, models and nightly runs", memberIds: ["ananya", "rohan", "aditya", "sameer", "vikram", "karthik", "meera"], createdBy: "ananya", createdAt: created },
    { id: "c-eng", kind: "channel", name: "engineering", topic: "API, site and app work", memberIds: ["vikram", "ishaan", "neha", "karthik", "divya", "kavya", "rohan", "arjun"], createdBy: "vikram", createdAt: created },
    { id: "c-growth", kind: "channel", name: "growth", topic: "Content, social and partnerships", memberIds: ["sneha", "zoya", "arjun", "kavya"], createdBy: "sneha", createdAt: created },
    { id: "c-random", kind: "channel", name: "random", topic: "Cricket talk and everything else", memberIds: ALL, createdBy: "arjun", createdAt: created },
    { id: "c-leads", kind: "channel", name: "leads", topic: "Team leads", private: true, memberIds: ["arjun", "meera", "vikram", "ananya", "sneha"], createdBy: "arjun", createdAt: created },
    { id: "d-meera-rohan", kind: "dm", memberIds: ["meera", "rohan"], createdBy: "rohan", createdAt: created },
    { id: "d-meera-priya", kind: "dm", memberIds: ["meera", "priya"], createdBy: "priya", createdAt: created },
    { id: "d-arjun-meera", kind: "dm", memberIds: ["arjun", "meera"], createdBy: "arjun", createdAt: created },
    { id: "d-leads-hiring", kind: "dm", memberIds: ["arjun", "meera", "tanvi"], createdBy: "tanvi", createdAt: created },
  ];

  let n = 0;
  const m = (channelId: string, authorId: string, minAgo: number, text: string, extra: Partial<Message> = {}): Message => ({
    id: `m${++n}`,
    channelId,
    authorId,
    text,
    at: ago(minAgo),
    mentions: [],
    reactions: {},
    ...extra,
  });

  const messages: Message[] = [
    m("c-general", "arjun", 60 * 26, "Morning all. Quick one: the **December all-hands** moves to *Friday 4 pm* so the data team can join after the nightly run review.", { reactions: { "👍": ["meera", "vikram", "rohan", "priya"] }, pinnedBy: "arjun" }),
    m("c-general", "tanvi", 60 * 3, "Hi everyone, I joined this week as recruiter. Looking forward to meeting you all."),
    m("c-general", "meera", 60 * 3 - 4, "Welcome Tanvi! Your onboarding checklist is in People. Ping me with anything.", { reactions: { "🎉": ["arjun", "sneha", "zoya", "kavya", "neha"] } }),
    m("c-general", "kavya", 50, "The new Workspace screens are up for review. Comments welcome before Friday."),

    m("c-support", "priya", 140, "T-1042: a customer says their API key stopped working after they upgraded to Pro. Looks like the old key was revoked on upgrade."),
    m("c-support", "meera", 135, "Thanks Priya. @Ishaan Verma can you check whether the upgrade flow revokes the old key?", { mentions: ["ishaan"] }),
    m("c-support", "ishaan", 120, "Checking now. The upgrade issues a new key on purpose, but the email should say so. I'll confirm in the ticket."),
    m("c-support", "system", 40, "Ticket T-1047 is due in 2 hours and has no owner.", { system: true }),
    m("c-support", "farhan", 12, "I'll take T-1047."),

    m("c-data", "rohan", 300, "Last night's run finished at 03:12. 4 new fixtures loaded, 2 squads still waiting for the XI source."),
    m("c-data", "ananya", 290, "Thanks. Let's keep the probable XIs until the source is back."),
    m("c-data", "sameer", 45, "Venue numbers for Chepauk look off: average first-innings score jumped by 18. Anyone else seeing it?"),
    m("c-data", "aditya", 30, "Yes, a duplicate match from the backfill. I'll fix it in the next run.", { reactions: { "✅": ["sameer", "ananya"] } }),

    m("c-eng", "vikram", 200, "Release train: site Thursday, API Friday morning. Anything risky, flag it here by Wednesday."),
    m("c-eng", "neha", 25, "Tooltip change is in. @Kavya Nair can you check the spacing on phones?", { mentions: ["kavya"] }),

    m("c-growth", "zoya", 80, "Draft of the match-preview carousel for Friday is ready."),
    m("c-random", "sameer", 20, "Who's watching the final tonight?", { reactions: { "🏏": ["rohan", "aditya", "farhan"] } }),
    m("c-random", "zoya", 18, "Team lunch on Friday: where should we go?", { poll: { question: "Team lunch on Friday", options: [{ text: "South Indian", votes: ["zoya", "sameer", "rohan"] }, { text: "Biryani", votes: ["farhan", "aditya"] }, { text: "Pizza", votes: ["kavya"] }] } }),
    m("c-eng", "karthik", 15, "Deploy steps for the API, for reference:\n```\nnpm run build\nwrangler deploy --env production\n```\nCheck https://status.cricsynthesis.in after.", { pinnedBy: "vikram" }),
    m("d-leads-hiring", "tanvi", 70, "Shortlist for the data analyst role is ready. Can we do panels on Thursday?"),

    m("c-leads", "arjun", 60 * 20, "Headcount plan for Q1 is in the Drive folder. Please add your team's asks by Monday."),

    m("d-meera-rohan", "rohan", 95, "Hi Meera, I've applied for casual leave from the 14th to the 16th. Family function in Pune."),
    m("d-meera-rohan", "rohan", 94, "Ananya is fine with it, the nightly run has cover."),
    m("d-meera-priya", "priya", 15, "Could we move our 1:1 to 4 pm today?"),
    m("d-arjun-meera", "arjun", 60 * 5, "Can you share the leave policy draft before the all-hands?"),
    m("d-arjun-meera", "meera", 60 * 5 - 10, "Yes, by Thursday."),
  ];

  // A thread under Priya's ticket message.
  const root = messages.find((x) => x.text.startsWith("T-1042"))!;
  messages.push(
    m("c-support", "priya", 110, "Customer confirmed the new key works. Closing the loop with them now.", { threadOf: root.id }),
    m("c-support", "meera", 100, "Great. Let's add a line to the upgrade email.", { threadOf: root.id }),
  );

  // Everyone has read everything up to a point; Meera has a few unread.
  const reads: Record<string, Record<string, string>> = {};
  for (const id of ALL) {
    reads[id] = {};
    for (const c of channels) if (c.memberIds.includes(id)) reads[id][c.id] = ago(60 * 6);
  }
  reads.meera["c-general"] = ago(60);
  reads.meera["c-leads"] = ago(60 * 19);
  reads.meera["d-arjun-meera"] = ago(60 * 4);

  const announcements: Announcement[] = [
    {
      id: "a1",
      authorId: "meera",
      title: "Holiday list for 2027 is out",
      body: "The 2027 holiday list is now in Leave. You get 10 fixed holidays and 2 floating holidays to pick from the optional list. Please choose your floating days by 31 January.",
      at: ago(60 * 22),
      audience: "all",
      pinned: true,
      readBy: Object.fromEntries(["meera", "arjun", "vikram", "ananya", "rohan", "priya", "kavya", "zoya", "sameer", "neha", "rahul", "tanvi"].map((id) => [id, ago(60 * 20)])),
    },
    {
      id: "a2",
      authorId: "arjun",
      title: "All-hands moves to Friday 4 pm",
      body: "This month's all-hands is on Friday at 4 pm instead of Thursday, so the data team can join after the nightly run review. Agenda: Q4 numbers, the Workspace launch and Q1 hiring.",
      at: ago(60 * 26),
      audience: "all",
      readBy: Object.fromEntries(["arjun", "vikram", "rohan", "priya", "ishaan", "sneha"].map((id) => [id, ago(60 * 24)])),
    },
    {
      id: "a3",
      authorId: "vikram",
      title: "Release freeze from 20 December",
      body: "No production releases from 20 December to 2 January except fixes for outages. Plan your work so it lands by the 19th.",
      at: ago(60 * 50),
      audience: "eng",
      readBy: Object.fromEntries(["vikram", "ishaan", "neha", "karthik"].map((id) => [id, ago(60 * 48)])),
    },
  ];

  return { channels, messages, reads, announcements };
}
