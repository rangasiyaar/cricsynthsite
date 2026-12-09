import type { Announcement, Channel, Message, Person, Snapshot } from "../data/types";

const TZ = "Asia/Kolkata";

export function channelNameError(name: string, channels: Pick<Channel, "name">[]): string | null {
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(name)) return "Use 2 to 40 lowercase letters, numbers or hyphens, starting with a letter or number";
  if (channels.some((c) => c.name === name)) return "A channel with that name already exists";
  return null;
}

/** Conversations the person belongs to. */
export function myChannels(channels: Channel[], meId: string): Channel[] {
  return channels.filter((c) => c.memberIds.includes(meId));
}

/** Public channels the person could join. */
export function joinableChannels(channels: Channel[], meId: string): Channel[] {
  return channels.filter((c) => c.kind === "channel" && !c.private && !c.memberIds.includes(meId));
}

export function dmPartner(c: Channel, meId: string, people: Person[]): Person | undefined {
  const other = c.memberIds.find((id) => id !== meId) ?? meId;
  return people.find((p) => p.id === other);
}

/** Mention tokens that reach everyone in a conversation. */
export const EVERYONE = ["@channel", "@here"] as const;

/** True if a message mentions this person, directly or through @channel or @here. */
export function mentionsMe(m: Pick<Message, "mentions">, meId: string): boolean {
  return m.mentions.includes(meId) || m.mentions.includes("@channel") || m.mentions.includes("@here");
}

export function channelLabel(c: Channel, meId: string, people: Person[]): string {
  if (c.kind === "channel") return `#${c.name}`;
  if (c.memberIds.length > 2) {
    const names = c.memberIds.filter((id) => id !== meId).map((id) => people.find((p) => p.id === id)?.first ?? "someone");
    return names.join(", ");
  }
  const p = dmPartner(c, meId, people);
  if (!p) return "Direct message";
  return p.id === meId ? `${p.name} (you)` : p.name;
}

/** Top-level messages after the last read time, not written by the reader. */
export function unreadCount(messages: Message[], channelId: string, lastRead: string | undefined, meId: string): number {
  return messages.filter((m) => m.channelId === channelId && !m.threadOf && m.authorId !== meId && (!lastRead || m.at > lastRead)).length;
}

export function mentionCount(messages: Message[], channelId: string, lastRead: string | undefined, meId: string): number {
  return messages.filter((m) => m.channelId === channelId && m.authorId !== meId && mentionsMe(m, meId) && (!lastRead || m.at > lastRead)).length;
}

export function announcementFor(a: Announcement, me: Pick<Person, "teamId">): boolean {
  return a.audience === "all" || a.audience === me.teamId;
}

export interface UnreadSummary {
  /** Unread messages across all the person's conversations. */
  messages: number;
  mentions: number;
  /** Unread messages in direct messages (each counts as a mention for badges). */
  direct: number;
  announcements: number;
}

export function unreadSummary(d: Pick<Snapshot, "channels" | "messages" | "reads" | "announcements">, me: Person): UnreadSummary {
  const reads = d.reads[me.id] ?? {};
  let messages = 0, mentions = 0, direct = 0;
  for (const c of myChannels(d.channels, me.id)) {
    const u = unreadCount(d.messages, c.id, reads[c.id], me.id);
    messages += u;
    mentions += mentionCount(d.messages, c.id, reads[c.id], me.id);
    if (c.kind === "dm") direct += u;
  }
  const announcements = d.announcements.filter((a) => announcementFor(a, me) && !a.readBy[me.id]).length;
  return { messages, mentions, direct, announcements };
}

/** Number shown on the Chat badge: things addressed to you, not every message in busy channels. */
export function chatBadge(s: UnreadSummary): number {
  return s.mentions + s.direct + s.announcements;
}

export function threadReplies(messages: Message[], rootId: string): Message[] {
  return messages.filter((m) => m.threadOf === rootId).sort((a, b) => a.at.localeCompare(b.at));
}

export function topLevel(messages: Message[], channelId: string): Message[] {
  return messages.filter((m) => m.channelId === channelId && !m.threadOf).sort((a, b) => a.at.localeCompare(b.at));
}

/** The longest person's name that appears as "@Name" at position i, ending at a word boundary. */
function nameAt<T extends Pick<Person, "id" | "name">>(text: string, i: number, people: T[]): T | undefined {
  if (text[i] !== "@") return undefined;
  return people
    .filter((p) => text.startsWith("@" + p.name, i) && !/[\p{L}\p{N}]/u.test(text[i + p.name.length + 1] ?? ""))
    .sort((a, b) => b.name.length - a.name.length)[0];
}

/** People named in the text as "@Full Name", in the order they appear. */
export function findMentions(text: string, people: Pick<Person, "id" | "name">[]): string[] {
  const out: string[] = [];
  for (const t of EVERYONE) if (new RegExp(`(^|\\s)${t}(?![\\p{L}\\p{N}])`, "u").test(text)) out.push(t);
  for (let i = 0; i < text.length; i++) {
    const p = nameAt(text, i, people);
    if (p) {
      if (!out.includes(p.id)) out.push(p.id);
      i += p.name.length;
    }
  }
  return out;
}

export type Segment = { kind: "text"; text: string } | { kind: "mention"; personId: string; text: string };

/** Splits message text so mentions can be drawn as chips. Only the message's own mentions are matched. */
export function segments(text: string, mentionIds: string[], people: Pick<Person, "id" | "name">[]): Segment[] {
  const names = people.filter((p) => mentionIds.includes(p.id));
  const out: Segment[] = [];
  let i = 0, buf = "";
  while (i < text.length) {
    const hit = nameAt(text, i, names);
    if (hit) {
      if (buf) out.push({ kind: "text", text: buf });
      buf = "";
      out.push({ kind: "mention", personId: hit.id, text: "@" + hit.name });
      i += hit.name.length + 1;
    } else {
      buf += text[i++];
    }
  }
  if (buf) out.push({ kind: "text", text: buf });
  return out;
}

/** "Today", "Yesterday" or "Monday 7 December", in India time. */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const key = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
  const d = new Date(iso);
  const today = key(now);
  const yest = key(new Date(now.getTime() - 86_400_000));
  if (key(d) === today) return "Today";
  if (key(d) === yest) return "Yesterday";
  return new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: TZ }).format(d);
}

export function dayKey(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));
}

export function timeLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: TZ }).format(new Date(iso)).toLowerCase();
}

/** "just now", "5 min ago", "3 h ago", then a date. */
export function relative(iso: string, now: Date = new Date()): string {
  const s = (now.getTime() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: TZ }).format(new Date(iso));
}

/** Messages from the same author within 5 minutes are drawn as one group. */
export function startsGroup(prev: Message | undefined, m: Message): boolean {
  if (!prev || prev.system || m.system) return true;
  if (prev.authorId !== m.authorId) return true;
  if (dayKey(prev.at) !== dayKey(m.at)) return true;
  return new Date(m.at).getTime() - new Date(prev.at).getTime() > 5 * 60_000;
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
