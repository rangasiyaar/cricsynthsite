import { useSyncExternalStore } from "react";
import type { Backend } from "./backend";
import { createLocalBackend } from "./local";
import type { LeaveRequest, Message, Person, Prefs, Snapshot, Ticket } from "./types";

type State = { status: "loading" } | { status: "ready"; data: Snapshot } | { status: "error"; message: string };

let backend: Backend = createLocalBackend();
let state: State = { status: "loading" };
const listeners = new Set<() => void>();

function set(next: State) {
  state = next;
  listeners.forEach((l) => l());
}

function patch(fn: (d: Snapshot) => Snapshot) {
  if (state.status === "ready") set({ status: "ready", data: fn(state.data) });
}

function putLeave(r: LeaveRequest) {
  patch((d) => ({ ...d, leave: d.leave.map((x) => (x.id === r.id ? r : x)) }));
}

function putTicket(t: Ticket) {
  patch((d) => ({ ...d, tickets: d.tickets.map((x) => (x.id === t.id ? t : x)) }));
}

function replaceMsg(list: Message[], m: Message): Message[] {
  return list.map((x) => (x.id === m.id ? m : x));
}

function withRead(reads: Snapshot["reads"], personId: string, channelId: string, at: string): Snapshot["reads"] {
  const mine = reads[personId] ?? {};
  if (mine[channelId] && mine[channelId] >= at) return reads;
  return { ...reads, [personId]: { ...mine, [channelId]: at } };
}

let ticker: ReturnType<typeof setInterval> | undefined;

/** Background work the server will do later: delivering scheduled messages when they're due. */
async function tickBackground() {
  if (state.status !== "ready" || !state.data.scheduled.some((s) => s.sendAt <= new Date().toISOString())) return;
  const sent = await backend.deliverScheduled();
  if (sent.length) set({ status: "ready", data: await backend.load() });
}

export async function boot(b?: Backend) {
  if (b) backend = b;
  try {
    set({ status: "ready", data: await backend.load() });
    if (!ticker && typeof window !== "undefined") ticker = setInterval(tickBackground, 15_000);
  } catch (e) {
    set({ status: "error", message: e instanceof Error ? e.message : "Could not load the Workspace" });
  }
}

export function useStore(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}

/** The ready snapshot. Only call inside screens rendered after boot. */
export function useData(): Snapshot {
  const s = useStore();
  if (s.status !== "ready") throw new Error("Workspace data used before it loaded");
  return s.data;
}

export function useMe(): Person | null {
  const d = useData();
  return d.session ? (d.people.find((p) => p.id === d.session!.personId) ?? null) : null;
}

export const actions = {
  async signIn(personId: string) {
    const session = await backend.signIn(personId);
    patch((d) => ({ ...d, session }));
  },
  async signOut() {
    await backend.signOut();
    patch((d) => ({ ...d, session: null }));
  },
  async updatePerson(id: string, p: Parameters<Backend["updatePerson"]>[1]) {
    const person = await backend.updatePerson(id, p);
    patch((d) => ({ ...d, people: d.people.map((x) => (x.id === id ? person : x)) }));
  },
  async savePrefs(prefs: Prefs) {
    await backend.savePrefs(prefs);
    patch((d) => ({ ...d, prefs }));
  },
  async sendMessage(input: Parameters<Backend["sendMessage"]>[0]) {
    const m = await backend.sendMessage(input);
    patch((d) => ({ ...d, messages: [...d.messages, m], reads: withRead(d.reads, m.authorId, m.channelId, m.at) }));
    return m;
  },
  async editMessage(id: string, text: string) {
    const m = await backend.editMessage(id, text);
    patch((d) => ({ ...d, messages: replaceMsg(d.messages, m) }));
  },
  async deleteMessage(id: string) {
    await backend.deleteMessage(id);
    patch((d) => ({ ...d, messages: d.messages.filter((x) => x.id !== id && x.threadOf !== id) }));
  },
  async toggleReaction(messageId: string, emoji: string) {
    const m = await backend.toggleReaction(messageId, emoji);
    patch((d) => ({ ...d, messages: replaceMsg(d.messages, m) }));
  },
  async markRead(channelId: string, at: string) {
    if (state.status !== "ready" || !state.data.session) return;
    const who = state.data.session.personId;
    const cur = state.data.reads[who]?.[channelId];
    if (cur && cur >= at) return;
    await backend.markRead(channelId, at);
    patch((d) => ({ ...d, reads: withRead(d.reads, who, channelId, at) }));
  },
  async createChannel(input: Parameters<Backend["createChannel"]>[0]) {
    const c = await backend.createChannel(input);
    patch((d) => ({ ...d, channels: [...d.channels, c] }));
    return c;
  },
  async openDm(personId: string | string[]) {
    const c = await backend.openDm(personId);
    patch((d) => (d.channels.some((x) => x.id === c.id) ? d : { ...d, channels: [...d.channels, c] }));
    return c;
  },
  async joinChannel(channelId: string) {
    const c = await backend.joinChannel(channelId);
    patch((d) => ({ ...d, channels: d.channels.map((x) => (x.id === c.id ? c : x)) }));
  },
  async postAnnouncement(input: Parameters<Backend["postAnnouncement"]>[0]) {
    const a = await backend.postAnnouncement(input);
    patch((d) => ({ ...d, announcements: [a, ...d.announcements] }));
    return a;
  },
  async markAnnouncementRead(id: string) {
    if (state.status !== "ready" || !state.data.session) return;
    const a0 = state.data.announcements.find((x) => x.id === id);
    if (!a0 || a0.readBy[state.data.session.personId]) return;
    const a = await backend.markAnnouncementRead(id);
    patch((d) => ({ ...d, announcements: d.announcements.map((x) => (x.id === id ? a : x)) }));
  },
  async createTicket(input: Parameters<Backend["createTicket"]>[0]) {
    const t = await backend.createTicket(input);
    patch((d) => ({ ...d, tickets: [t, ...d.tickets], nextTicket: d.nextTicket + 1 }));
    return t;
  },
  async updateTicket(id: string, p: Parameters<Backend["updateTicket"]>[1]) {
    putTicket(await backend.updateTicket(id, p));
  },
  async bulkUpdateTickets(ids: string[], p: Parameters<Backend["bulkUpdateTickets"]>[1]) {
    for (const t of await backend.bulkUpdateTickets(ids, p)) putTicket(t);
  },
  async followTicket(id: string, on: boolean) {
    putTicket(await backend.followTicket(id, on));
  },
  async mergeTicket(sourceId: string, targetId: string) {
    return actions.run((b) => b.mergeTicket(sourceId, targetId));
  },
  async rateTicket(id: string, score: "good" | "bad", comment?: string) {
    putTicket(await backend.rateTicket(id, score, comment));
  },
  async saveArticle(input: Parameters<Backend["saveArticle"]>[0]) {
    const a = await backend.saveArticle(input);
    patch((d) => ({ ...d, articles: d.articles.some((x) => x.id === a.id) ? d.articles.map((x) => (x.id === a.id ? a : x)) : [a, ...d.articles] }));
    return a;
  },
  async deleteArticle(id: string) {
    await backend.deleteArticle(id);
    patch((d) => ({ ...d, articles: d.articles.filter((x) => x.id !== id) }));
  },
  async useArticle(id: string) {
    await backend.useArticle(id);
    patch((d) => ({ ...d, articles: d.articles.map((x) => (x.id === id ? { ...x, uses: x.uses + 1 } : x)) }));
  },
  async rateArticle(id: string, helpful: boolean) {
    const a = await backend.rateArticle(id, helpful);
    patch((d) => ({ ...d, articles: d.articles.map((x) => (x.id === id ? a : x)) }));
  },
  async saveForm(form: Parameters<Backend["saveForm"]>[0]) {
    return actions.run((b) => b.saveForm(form));
  },
  async addTicketMessage(id: string, input: Parameters<Backend["addTicketMessage"]>[1]) {
    putTicket(await backend.addTicketMessage(id, input));
  },
  async simulateCustomerReply(id: string, text: string) {
    putTicket(await backend.simulateCustomerReply(id, text));
  },
  async applyLeave(input: Parameters<Backend["applyLeave"]>[0]) {
    const r = await backend.applyLeave(input);
    patch((d) => ({ ...d, leave: [...d.leave, r] }));
    return r;
  },
  async cancelLeave(id: string) {
    putLeave(await backend.cancelLeave(id));
  },
  async decideLeave(id: string, decision: "approved" | "declined", note?: string) {
    putLeave(await backend.decideLeave(id, decision, note));
  },
  async setOnboardingDone(taskId: string, done: boolean) {
    const t = await backend.setOnboardingDone(taskId, done);
    patch((d) => ({ ...d, onboarding: d.onboarding.map((x) => (x.id === t.id ? t : x)) }));
  },
  async scheduleMeeting(input: Parameters<Backend["scheduleMeeting"]>[0]) {
    const m = await backend.scheduleMeeting(input);
    patch((d) => ({ ...d, meetings: [...d.meetings, m] }));
    return m;
  },
  async cancelMeeting(id: string) {
    const m = await backend.cancelMeeting(id);
    patch((d) => ({ ...d, meetings: d.meetings.map((x) => (x.id === id ? m : x)) }));
  },
  async markNotificationsSeen(at: string) {
    if (state.status !== "ready" || !state.data.session) return;
    const who = state.data.session.personId;
    await backend.markNotificationsSeen(at);
    patch((d) => ({ ...d, notifSeen: { ...d.notifSeen, [who]: at } }));
  },
  /** Runs a backend call and reloads the data, so every screen sees the change. Fine at our size. */
  async run<T>(fn: (b: Backend) => Promise<T>): Promise<T> {
    const out = await fn(backend);
    set({ status: "ready", data: await backend.load() });
    return out;
  },
  /** Admin actions return fresh data; reloading keeps people, tickets, settings and the audit log in step. */
  async admin<T>(run: (b: Backend) => Promise<T>): Promise<T> {
    const out = await run(backend);
    set({ status: "ready", data: await backend.load() });
    return out;
  },
  async reset() {
    set({ status: "ready", data: await backend.reset() });
  },
};
