import type { Channel, Meeting, Person } from "../data/types";

/**
 * How a call connects, from the research plan: up to 4 people connect browser to browser,
 * 5 or more go through Cloudflare Realtime SFU.
 */
export const DIRECT_MAX = 4;
export type Path = "direct" | "server";
export const pathFor = (participants: number): Path => (participants <= DIRECT_MAX ? "direct" : "server");
export const PATH_LABEL: Record<Path, string> = {
  direct: "Direct between browsers",
  server: "Through the call server",
};

/** Design target per viewer on the server path; the SFU budget rules work from this. */
export const TARGET_MBPS = 1.5;
/** Server data per person-minute at the target, in MB. */
export const mbPerMinute = (mbps = TARGET_MBPS) => (mbps * 60) / 8;

export interface MeetingView extends Meeting {
  end: string;
  state: "upcoming" | "live" | "ended";
}

export function view(m: Meeting, now: Date = new Date()): MeetingView {
  const end = new Date(new Date(m.start).getTime() + m.minutes * 60_000).toISOString();
  const t = now.toISOString();
  return { ...m, end, state: t < m.start ? "upcoming" : t < end ? "live" : "ended" };
}

/** The person's meetings that haven't ended, soonest first. Live meetings first. */
export function myMeetings(list: Meeting[], meId: string, now: Date = new Date()): MeetingView[] {
  return list
    .filter((m) => !m.cancelled && (m.hostId === meId || m.inviteeIds.includes(meId)))
    .map((m) => view(m, now))
    .filter((m) => m.state !== "ended")
    .sort((a, b) => (a.state === "live" ? -1 : 0) - (b.state === "live" ? -1 : 0) || a.start.localeCompare(b.start));
}

/** Can join from 10 minutes before the start until the end. */
export function joinable(m: MeetingView, now: Date = new Date()): boolean {
  return m.state === "live" || new Date(m.start).getTime() - now.getTime() <= 10 * 60_000;
}

export function timeRange(m: MeetingView): string {
  const f = (iso: string) => new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(iso)).toLowerCase();
  return `${f(m.start)} to ${f(m.end)}`;
}

export function dayOf(iso: string, now: Date = new Date()): string {
  const k = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
  const day = k(new Date(iso));
  if (day === k(now)) return "Today";
  if (day === k(new Date(now.getTime() + 86_400_000))) return "Tomorrow";
  return new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(new Date(iso));
}

export interface Room {
  id: string;
  title: string;
  /** Everyone expected in the call, including the current person. */
  people: Person[];
  meeting?: Meeting;
}

/**
 * Works out who a room is for. Room ids: a meeting id, "c:<channelId>" for a call in a conversation,
 * "p:<personId>" for a call with one person, or "instant-..." for an ad-hoc room.
 */
export function roomFor(id: string, d: { meetings: Meeting[]; channels: Channel[]; people: Person[] }, me: Person): Room {
  const by = (ids: string[]) => [me, ...d.people.filter((p) => ids.includes(p.id) && p.id !== me.id)];
  const m = d.meetings.find((x) => x.id === id);
  if (m) return { id, title: m.title, people: by([m.hostId, ...m.inviteeIds]), meeting: m };
  if (id.startsWith("c:")) {
    const c = d.channels.find((x) => x.id === id.slice(2));
    if (c) {
      const other = c.kind === "dm" ? d.people.find((p) => c.memberIds.includes(p.id) && p.id !== me.id) : undefined;
      return { id, title: c.kind === "channel" ? `#${c.name} call` : `Call with ${other?.name ?? "them"}`, people: by(c.memberIds) };
    }
  }
  if (id.startsWith("p:")) {
    const p = d.people.find((x) => x.id === id.slice(2));
    if (p) return { id, title: `Call with ${p.name}`, people: by([p.id]) };
  }
  return { id, title: "Instant meeting", people: [me] };
}

export function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}
