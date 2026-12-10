import type { Person, Snapshot } from "../data/types";
import { announcementFor, channelLabel, myChannels } from "./chat";
import { NAV } from "../components/nav";
import { can } from "./permissions";

export type ResultKind = "page" | "person" | "channel" | "message" | "ticket" | "article" | "announcement";

export interface Result {
  id: string;
  kind: ResultKind;
  title: string;
  sub?: string;
  link: string;
  score: number;
}

export const KIND_LABEL: Record<ResultKind, string> = {
  page: "Go to",
  person: "People",
  channel: "Conversations",
  ticket: "Tickets",
  article: "Help articles",
  announcement: "Announcements",
  message: "Messages",
};

/** Higher is better: an exact or prefix match on a word beats a match in the middle. */
function score(hay: string, words: string[]): number {
  const h = hay.toLowerCase();
  let s = 0;
  for (const w of words) {
    const i = h.indexOf(w);
    if (i < 0) return 0;
    s += h === w ? 100 : h.startsWith(w) ? 60 : i > 0 && /\W/.test(h[i - 1]) ? 40 : 10;
  }
  return s;
}

/** Search across what the person is allowed to see. Private channels and messages are only searched if they're a member. */
export function search(d: Snapshot, me: Person, query: string, limitPerKind = 5): Result[] {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out: Result[] = [];
  const push = (r: Omit<Result, "score">, hay: string, boost = 0) => {
    const s = score(hay, words);
    if (s) out.push({ ...r, score: s + boost });
  };

  for (const n of NAV) if (!n.needs || can(me, n.needs)) push({ id: `pg-${n.to}`, kind: "page", title: n.label, link: n.to }, n.label, 20);

  for (const p of d.people) {
    const team = d.teams.find((t) => t.id === p.teamId)?.name ?? "";
    push({ id: `p-${p.id}`, kind: "person", title: p.name, sub: `${p.title} · ${team}`, link: `/people/${p.id}` }, `${p.name} ${p.title} ${team} ${p.location}`, 10);
  }

  const visible = d.channels.filter((c) => c.memberIds.includes(me.id) || (c.kind === "channel" && !c.private));
  for (const c of visible) {
    const label = channelLabel(c, me.id, d.people);
    push({ id: `c-${c.id}`, kind: "channel", title: label, sub: c.topic, link: `/chat/${c.id}` }, `${label} ${c.topic ?? ""}`);
  }

  const mine = new Set(myChannels(d.channels, me.id).map((c) => c.id));
  for (const m of d.messages) {
    if (!mine.has(m.channelId) || m.system) continue;
    const c = d.channels.find((x) => x.id === m.channelId)!;
    const who = d.people.find((p) => p.id === m.authorId)?.name ?? "";
    push({ id: `m-${m.id}`, kind: "message", title: m.text, sub: `${who} in ${channelLabel(c, me.id, d.people)}`, link: m.threadOf ? `/chat/${c.id}/${m.threadOf}` : `/chat/${c.id}` }, m.text);
  }

  for (const t of d.tickets) {
    push({ id: `t-${t.id}`, kind: "ticket", title: `${t.id} ${t.subject}`, sub: `${t.requester.company ?? t.requester.name} · ${t.status}`, link: `/tickets/${t.id}` }, `${t.id} ${t.subject} ${t.requester.name} ${t.requester.company ?? ""} ${t.tags.join(" ")}`, 5);
  }

  const editor = me.teamId === "support" || me.roles.includes("manager") || me.roles.includes("admin");
  for (const a of d.articles ?? []) {
    if (a.draft && !editor) continue;
    push({ id: `ar-${a.id}`, kind: "article", title: a.title, sub: `${a.audience === "internal" ? "Staff only" : "For customers"}${a.draft ? " · draft" : ""}`, link: `/tickets/help/${a.id}` }, `${a.title} ${a.tags.join(" ")} ${a.body}`, 2);
  }

  for (const a of d.announcements) {
    if (!announcementFor(a, me) && a.authorId !== me.id) continue;
    push({ id: `a-${a.id}`, kind: "announcement", title: a.title, sub: a.body, link: `/chat/announcements/${a.id}` }, `${a.title} ${a.body}`);
  }

  const order: ResultKind[] = ["page", "person", "ticket", "article", "channel", "announcement", "message"];
  return order.flatMap((k) => out.filter((r) => r.kind === k).sort((a, b) => b.score - a.score).slice(0, limitPerKind));
}
