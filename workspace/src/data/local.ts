import type { Backend, TicketPatch } from "./backend";
import { SEED_VERSION, seedSnapshot } from "./seed";
import { can } from "../lib/permissions";
import { channelNameError } from "../lib/chat";
import { dueDates, isOpen, PRIORITY_LABEL, QUEUE_LABEL, resumeAfterPause, STATUS_LABEL, type SlaContext } from "../lib/tickets";
import { hoursError } from "../lib/hours";
import type { Article, RequestForm, Snapshot, Ticket, TicketEvent } from "./types";
import { addDays, canDecide, leaveError, todayISO, workingDays } from "../lib/leave";

const KEY = "cs-workspace:v1";

/** Small async delay so screens are written to handle loading, as they will with a real server. */
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

function read(storage: Storage | null): Snapshot {
  try {
    const raw = storage?.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as Snapshot;
      if (s.version === SEED_VERSION) return s;
    }
  } catch {
    /* private mode or corrupt data: start from the seed */
  }
  return seedSnapshot();
}

function storageOrNull(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** Applies a status change with its side effects on the SLA clock. */
function setStatus(t: Ticket, status: Ticket["status"], at: string, log: (e: Omit<TicketEvent, "id" | "at" | "authorId">) => void, ctx?: SlaContext) {
  if (t.pausedAt && status !== "pending") {
    t.resolveDue = resumeAfterPause(t, at, ctx);
    t.pausedAt = undefined;
  }
  if (status === "pending") t.pausedAt = at;
  if (status === "resolved" || status === "closed") t.resolvedAt ??= at;
  if (isOpen({ status })) t.resolvedAt = undefined;
  log({ kind: "status", from: STATUS_LABEL[t.status], to: STATUS_LABEL[status], text: STATUS_LABEL[status] });
  t.status = status;
}

const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function createLocalBackend(storage: Storage | null = storageOrNull()): Backend {
  let db = read(storage);
  const save = () => {
    try {
      storage?.setItem(KEY, JSON.stringify(db));
    } catch {
      /* quota or private mode: keep working in memory */
    }
  };

  const me = () => {
    if (!db.session) throw new Error("Not signed in");
    return db.people.find((p) => p.id === db.session!.personId)!;
  };
  const msg = (id: string) => {
    const m = db.messages.find((x) => x.id === id);
    if (!m) throw new Error("Message not found");
    return m;
  };
  const markRead = (personId: string, channelId: string, at: string) => {
    const r = (db.reads[personId] ??= {});
    if (!r[channelId] || r[channelId] < at) r[channelId] = at;
  };

  const person = (id: string) => {
    const p = db.people.find((x) => x.id === id);
    if (!p) throw new Error("Unknown person");
    return p;
  };
  const activeAdmins = () => db.people.filter((p) => p.roles.includes("admin") && !p.deactivated);
  const audit = (actorId: string, action: string, detail: string) => {
    db.audit.unshift({ id: newId("au"), at: new Date().toISOString(), actorId, action, detail });
    if (db.audit.length > 500) db.audit.length = 500;
  };
  const ticket = (id: string) => {
    const t = db.tickets.find((x) => x.id === id);
    if (!t) throw new Error("Ticket not found");
    return t;
  };
  const slaCtx = (): SlaContext => ({ sla: db.settings.sla, hours: db.settings.hours, holidays: db.holidays.map((h) => h.date) });
  const status = (t: Ticket, to: Ticket["status"], at: string, log: (e: Omit<TicketEvent, "id" | "at" | "authorId">) => void) => setStatus(t, to, at, log, slaCtx());
  const editsArticles = (p: { roles: string[]; teamId: string }) => can(p as never, "tickets.manage") || p.teamId === "support" || p.roles.includes("admin");
  /** Applies a patch to one ticket for the signed-in person, with the same rules as the ticket page. */
  const applyPatch = (t: Ticket, patch: TicketPatch, who: ReturnType<typeof me>, at: string) => {
    const log = (e: Omit<TicketEvent, "id" | "at" | "authorId">) => t.events.push({ id: newId("e"), at, authorId: who.id, ...e });
    if (t.mergedInto) throw new Error(`${t.id} was merged into ${t.mergedInto}`);
    if (patch.assigneeId !== undefined && patch.assigneeId !== (t.assigneeId ?? null)) {
      const to = patch.assigneeId;
      const selfChange = to === who.id || (to === null && t.assigneeId === who.id);
      if (!selfChange && !can(who, "tickets.manage")) throw new Error("Only managers can assign tickets to others");
      if (to && !db.people.some((p) => p.id === to && !p.deactivated)) throw new Error("Unknown person");
      const name = (pid?: string | null) => db.people.find((p) => p.id === pid)?.name ?? "nobody";
      log({ kind: "assign", from: name(t.assigneeId), to: name(to) });
      t.assigneeId = to ?? undefined;
      if (to && t.status === "new") t.status = "open";
    }
    if (patch.priority && patch.priority !== t.priority) {
      log({ kind: "priority", from: PRIORITY_LABEL[t.priority], to: PRIORITY_LABEL[patch.priority] });
      t.priority = patch.priority;
      const due = dueDates(t.createdAt, t.priority, slaCtx());
      t.firstResponseDue = due.firstResponseDue;
      t.resolveDue = due.resolveDue;
    }
    if (patch.queue && patch.queue !== t.queue) {
      log({ kind: "queue", from: QUEUE_LABEL[t.queue], to: QUEUE_LABEL[patch.queue] });
      t.queue = patch.queue;
    }
    if (patch.tags) t.tags = [...new Set(patch.tags.map((x) => x.trim().toLowerCase().replace(/^#/, "")).filter(Boolean))];
    if (patch.status && patch.status !== t.status) status(t, patch.status, at, log);
    t.updatedAt = at;
  };

  return {
    async load() {
      await tick();
      return structuredClone(db);
    },
    async signIn(personId) {
      await tick();
      const acct = db.people.find((p) => p.id === personId);
      if (!acct) throw new Error("Unknown account");
      if (acct.deactivated) throw new Error("This account has been deactivated");
      db.session = { personId, since: new Date().toISOString() };
      save();
      return db.session;
    },
    async signOut() {
      await tick();
      db.session = null;
      save();
    },
    async updatePerson(id, patch) {
      await tick();
      const who = me();
      const p = db.people.find((x) => x.id === id);
      if (!p) throw new Error("Unknown person");
      const hrFields = (["title", "teamId", "managerId"] as const).filter((k) => k in patch);
      if (id !== who.id && !can(who, "people.edit")) throw new Error("You can only edit your own profile");
      if (hrFields.length && !can(who, "people.edit")) throw new Error("Only HR can change title, team or manager");
      if (patch.teamId && !db.teams.some((t) => t.id === patch.teamId)) throw new Error("Unknown team");
      if (patch.managerId) {
        // Walk up the chain so nobody ends up managing themselves.
        let m: string | undefined = patch.managerId;
        for (let i = 0; m && i < 50; i++) {
          if (m === id) throw new Error("That would make a loop in the reporting line");
          m = db.people.find((x) => x.id === m)?.managerId;
        }
      }
      if (patch.title !== undefined && !patch.title.trim()) throw new Error("Title can't be empty");
      Object.assign(p, patch);
      if (patch.managerId === "") delete p.managerId;
      save();
      return structuredClone(p);
    },
    async savePrefs(prefs) {
      await tick();
      db.prefs = prefs;
      save();
      return prefs;
    },
    async sendMessage({ channelId, text, threadOf, mentions, attachments }) {
      await tick();
      const author = me();
      const ch = db.channels.find((c) => c.id === channelId);
      if (!ch) throw new Error("Conversation not found");
      if (!ch.memberIds.includes(author.id)) throw new Error("Join the channel to post");
      if (ch.archived) throw new Error("This channel is archived");
      const body = text.trim();
      if (!body && !attachments?.length) throw new Error("Message is empty");
      if (body.length > 4000) throw new Error("Messages can be up to 4,000 characters");
      if (threadOf && msg(threadOf).channelId !== channelId) throw new Error("Thread is in another conversation");
      const m = {
        id: newId("m"),
        channelId,
        authorId: author.id,
        text: body,
        at: new Date().toISOString(),
        mentions: [...new Set(mentions)].filter((id) => id === "@channel" || id === "@here" || db.people.some((p) => p.id === id)),
        reactions: {},
        ...(threadOf ? { threadOf } : {}),
        ...(attachments?.length ? { attachments } : {}),
      };
      db.messages.push(m);
      markRead(author.id, channelId, m.at);
      save();
      return structuredClone(m);
    },
    async editMessage(id, text) {
      await tick();
      const m = msg(id);
      if (m.authorId !== me().id) throw new Error("You can only edit your own messages");
      const body = text.trim();
      if (!body) throw new Error("Message is empty");
      m.text = body;
      m.editedAt = new Date().toISOString();
      save();
      return structuredClone(m);
    },
    async deleteMessage(id) {
      await tick();
      const m = msg(id);
      if (m.authorId !== me().id) throw new Error("You can only delete your own messages");
      db.messages = db.messages.filter((x) => x.id !== id && x.threadOf !== id);
      save();
    },
    async toggleReaction(messageId, emoji) {
      await tick();
      const m = msg(messageId);
      const who = me().id;
      const list = m.reactions[emoji] ?? [];
      m.reactions[emoji] = list.includes(who) ? list.filter((x) => x !== who) : [...list, who];
      if (!m.reactions[emoji].length) delete m.reactions[emoji];
      save();
      return structuredClone(m);
    },
    async markRead(channelId, at) {
      await tick();
      markRead(me().id, channelId, at);
      save();
    },
    async createChannel({ name, topic, private: priv, memberIds }) {
      await tick();
      const who = me().id;
      const clean = name.trim().toLowerCase();
      const err = channelNameError(clean, db.channels);
      if (err) throw new Error(err);
      const c = {
        id: newId("c"),
        kind: "channel" as const,
        name: clean,
        topic: topic?.trim() || undefined,
        private: !!priv,
        memberIds: [...new Set([who, ...memberIds])],
        createdBy: who,
        createdAt: new Date().toISOString(),
      };
      db.channels.push(c);
      save();
      return structuredClone(c);
    },
    async openDm(personIds) {
      await tick();
      const who = me().id;
      const ids = Array.isArray(personIds) ? personIds : [personIds];
      for (const id of ids) if (!db.people.some((p) => p.id === id)) throw new Error("Unknown person");
      if (ids.length > 8) throw new Error("Group messages can have up to 9 people. Create a channel instead.");
      const want = [...new Set([who, ...ids])].sort().join(",");
      let c = db.channels.find((x) => x.kind === "dm" && [...x.memberIds].sort().join(",") === want);
      if (!c) {
        c = { id: newId("d"), kind: "dm", memberIds: want.split(","), createdBy: who, createdAt: new Date().toISOString() };
        db.channels.push(c);
        save();
      }
      return structuredClone(c);
    },
    async updateChannel(id, patch) {
      await tick();
      const who = me();
      const c = db.channels.find((x) => x.id === id);
      if (!c || c.kind !== "channel") throw new Error("Channel not found");
      const manager = c.createdBy === who.id || can(who, "admin.manage");
      if (!c.memberIds.includes(who.id) && !manager) throw new Error("Join the channel first");
      if ((patch.name !== undefined || patch.archived !== undefined || patch.removeMembers?.length) && !manager) throw new Error("Only the channel's creator or an admin can do that");
      if (patch.name !== undefined) {
        const clean = patch.name.trim().toLowerCase();
        const err = channelNameError(clean, db.channels.filter((x) => x.id !== id));
        if (err) throw new Error(err);
        c.name = clean;
      }
      if (patch.topic !== undefined) c.topic = patch.topic.trim() || undefined;
      if (patch.archived !== undefined) c.archived = patch.archived || undefined;
      if (patch.addMembers?.length) c.memberIds = [...new Set([...c.memberIds, ...patch.addMembers.filter((m) => db.people.some((p) => p.id === m))])];
      if (patch.removeMembers?.length) c.memberIds = c.memberIds.filter((m) => !patch.removeMembers!.includes(m) || m === c.createdBy);
      save();
      return structuredClone(c);
    },
    async leaveChannel(id) {
      await tick();
      const who = me().id;
      const c = db.channels.find((x) => x.id === id);
      if (!c) throw new Error("Conversation not found");
      if (c.kind === "channel" && c.name === "general") throw new Error("Everyone stays in #general");
      c.memberIds = c.memberIds.filter((m) => m !== who);
      save();
    },
    async pinMessage(id, pinned) {
      await tick();
      const who = me().id;
      const m = msg(id);
      const c = db.channels.find((x) => x.id === m.channelId)!;
      if (!c.memberIds.includes(who)) throw new Error("Join the conversation first");
      if (pinned) m.pinnedBy = who;
      else delete m.pinnedBy;
      save();
      return structuredClone(m);
    },
    async toggleSaved(messageId) {
      await tick();
      const who = me().id;
      msg(messageId);
      const list = (db.saved[who] ??= []);
      db.saved[who] = list.includes(messageId) ? list.filter((x) => x !== messageId) : [messageId, ...list];
      save();
      return [...db.saved[who]];
    },
    async addReminder(messageId, at) {
      await tick();
      msg(messageId);
      if (Number.isNaN(Date.parse(at))) throw new Error("Choose a time");
      const r = { id: newId("r"), personId: me().id, messageId, at: new Date(at).toISOString() };
      db.reminders.push(r);
      save();
      return structuredClone(r);
    },
    async completeReminder(id) {
      await tick();
      const r = db.reminders.find((x) => x.id === id && x.personId === me().id);
      if (!r) throw new Error("Reminder not found");
      r.done = true;
      save();
    },
    async createPoll(channelId, { question, options, multi }) {
      await tick();
      const opts = options.map((o) => o.trim()).filter(Boolean);
      if (!question.trim()) throw new Error("Add a question");
      if (opts.length < 2 || opts.length > 10) throw new Error("A poll needs 2 to 10 options");
      if (new Set(opts.map((o) => o.toLowerCase())).size !== opts.length) throw new Error("Options must be different");
      const m = await this.sendMessage({ channelId, text: question.trim(), mentions: [] });
      const stored = msg(m.id);
      stored.poll = { question: question.trim(), options: opts.map((text) => ({ text, votes: [] })), multi: !!multi };
      save();
      return structuredClone(stored);
    },
    async votePoll(messageId, option) {
      await tick();
      const who = me().id;
      const m = msg(messageId);
      if (!m.poll) throw new Error("Not a poll");
      if (m.poll.closed) throw new Error("This poll is closed");
      const o = m.poll.options[option];
      if (!o) throw new Error("Unknown option");
      const had = o.votes.includes(who);
      if (!m.poll.multi) for (const x of m.poll.options) x.votes = x.votes.filter((v) => v !== who);
      o.votes = had ? o.votes.filter((v) => v !== who) : [...o.votes.filter((v) => v !== who), who];
      save();
      return structuredClone(m);
    },
    async closePoll(messageId) {
      await tick();
      const m = msg(messageId);
      if (!m.poll) throw new Error("Not a poll");
      if (m.authorId !== me().id) throw new Error("Only the person who asked can close the poll");
      m.poll.closed = true;
      save();
      return structuredClone(m);
    },
    async scheduleMessage({ channelId, text, mentions, sendAt }) {
      await tick();
      const who = me().id;
      const c = db.channels.find((x) => x.id === channelId);
      if (!c || !c.memberIds.includes(who)) throw new Error("Join the conversation first");
      if (!text.trim()) throw new Error("Message is empty");
      if (Date.parse(sendAt) <= Date.now()) throw new Error("Pick a time in the future");
      const s = { id: newId("s"), authorId: who, channelId, text: text.trim(), mentions, sendAt: new Date(sendAt).toISOString() };
      db.scheduled.push(s);
      save();
      return structuredClone(s);
    },
    async cancelScheduled(id) {
      await tick();
      const s = db.scheduled.find((x) => x.id === id);
      if (!s || s.authorId !== me().id) throw new Error("Scheduled message not found");
      db.scheduled = db.scheduled.filter((x) => x.id !== id);
      save();
    },
    async deliverScheduled() {
      await tick();
      const now = new Date().toISOString();
      const due = db.scheduled.filter((x) => x.sendAt <= now);
      if (!due.length) return [];
      const out = due.map((s) => {
        const m = { id: newId("m"), channelId: s.channelId, authorId: s.authorId, text: s.text, at: s.sendAt, mentions: s.mentions, reactions: {} };
        db.messages.push(m);
        return m;
      });
      db.scheduled = db.scheduled.filter((x) => x.sendAt > now);
      save();
      return structuredClone(out);
    },
    async setDnd(until) {
      await tick();
      const p = me();
      if (until) p.dndUntil = new Date(until).toISOString();
      else delete p.dndUntil;
      save();
      return structuredClone(p);
    },
    async joinChannel(channelId) {
      await tick();
      const who = me().id;
      const c = db.channels.find((x) => x.id === channelId);
      if (!c || c.kind !== "channel") throw new Error("Channel not found");
      if (c.private && !c.memberIds.includes(who)) throw new Error("This channel is private");
      if (!c.memberIds.includes(who)) c.memberIds.push(who);
      save();
      return structuredClone(c);
    },
    async postAnnouncement({ title, body, audience, pinned }) {
      await tick();
      const author = me();
      if (!can(author, "announcements.post")) throw new Error("You can't post announcements");
      if (!title.trim() || !body.trim()) throw new Error("Add a title and a message");
      if (audience !== "all" && !db.teams.some((t) => t.id === audience)) throw new Error("Unknown team");
      const at = new Date().toISOString();
      const a = { id: newId("a"), authorId: author.id, title: title.trim(), body: body.trim(), at, audience, pinned: !!pinned, readBy: { [author.id]: at } };
      db.announcements.unshift(a);
      save();
      return structuredClone(a);
    },
    async markAnnouncementRead(id) {
      await tick();
      const a = db.announcements.find((x) => x.id === id);
      if (!a) throw new Error("Announcement not found");
      a.readBy[me().id] ??= new Date().toISOString();
      save();
      return structuredClone(a);
    },
    async createTicket({ subject, body, queue, priority, requester, assigneeId, formId, fields }) {
      await tick();
      const who = me();
      if (!subject.trim() || !body.trim()) throw new Error("Add a subject and a description");
      if (assigneeId && assigneeId !== who.id && !can(who, "tickets.manage")) throw new Error("Only managers can assign tickets to others");
      const at = new Date().toISOString();
      const t: Ticket = {
        id: `T-${db.nextTicket++}`,
        subject: subject.trim(),
        requester: requester ?? { name: who.name, email: who.email, personId: who.id },
        queue,
        priority,
        status: assigneeId ? "open" : "new",
        assigneeId,
        tags: [],
        source: requester ? "email" : "internal",
        createdAt: at,
        updatedAt: at,
        ...dueDates(at, priority, slaCtx()),
        formId,
        fields: fields?.filter((f) => f.value.trim()).map((f) => ({ label: f.label, value: f.value.trim() })),
        followers: requester ? [] : [who.id],
        events: [
          { id: newId("e"), kind: "created", at, authorId: who.id, text: `Opened by ${who.name}` },
          { id: newId("e"), kind: "customer", at, text: body.trim() },
        ],
      };
      db.tickets.unshift(t);
      save();
      return structuredClone(t);
    },
    async updateTicket(id, patch) {
      await tick();
      const t = ticket(id);
      applyPatch(t, patch, me(), new Date().toISOString());
      save();
      return structuredClone(t);
    },
    async bulkUpdateTickets(ids, patch) {
      await tick();
      const who = me();
      const at = new Date().toISOString();
      const list = ids.map(ticket);
      // Check every ticket first so a refused change leaves none half-done.
      const trial = structuredClone(list);
      for (const t of trial) applyPatch(t, patch, who, at);
      for (const t of list) applyPatch(t, patch, who, at);
      save();
      return structuredClone(list);
    },
    async followTicket(id, on) {
      await tick();
      const who = me();
      const t = ticket(id);
      const f = new Set(t.followers ?? []);
      if (on) f.add(who.id);
      else f.delete(who.id);
      t.followers = [...f];
      save();
      return structuredClone(t);
    },
    async mergeTicket(sourceId, targetId) {
      await tick();
      const who = me();
      if (sourceId === targetId) throw new Error("Pick a different ticket");
      const src = ticket(sourceId), dst = ticket(targetId);
      if (!can(who, "tickets.manage") && src.assigneeId !== who.id) throw new Error("Only the owner or a manager can merge this ticket");
      if (src.mergedInto) throw new Error(`${src.id} was already merged into ${src.mergedInto}`);
      if (!isOpen(dst) || dst.mergedInto) throw new Error("You can only merge into an open ticket");
      const at = new Date().toISOString();
      const said = src.events.filter((e) => e.kind === "customer").map((e) => e.text).filter(Boolean);
      dst.events.push({ id: newId("e"), kind: "merge", at, authorId: who.id, from: src.id, text: `Merged ${src.id} (${src.subject}) into this ticket` });
      if (said.length) dst.events.push({ id: newId("e"), kind: "note", at, authorId: who.id, text: `From ${src.id}, ${src.requester.name} wrote:\n\n${said.join("\n\n---\n\n")}` });
      dst.tags = [...new Set([...dst.tags, ...src.tags])];
      dst.followers = [...new Set([...(dst.followers ?? []), ...(src.followers ?? []), ...(src.assigneeId ? [src.assigneeId] : [])])].filter((x) => x !== dst.assigneeId);
      dst.updatedAt = at;
      src.events.push({ id: newId("e"), kind: "merge", at, authorId: who.id, to: dst.id, text: `Merged into ${dst.id}` });
      src.mergedInto = dst.id;
      src.pausedAt = undefined;
      src.status = "closed";
      src.resolvedAt = at;
      src.updatedAt = at;
      save();
      return structuredClone(dst);
    },
    async rateTicket(id, score, comment) {
      await tick();
      const t = ticket(id);
      if (t.status !== "resolved" && t.status !== "closed") throw new Error("Customers rate a ticket once it's resolved");
      if (t.mergedInto) throw new Error("Merged tickets aren't rated");
      const at = new Date().toISOString();
      t.rating = { score, comment: comment?.trim() || undefined, at };
      t.events.push({ id: newId("e"), kind: "rating", at, to: score, text: comment?.trim() || undefined });
      t.updatedAt = at;
      save();
      return structuredClone(t);
    },
    async saveArticle(input) {
      await tick();
      const who = me();
      if (!editsArticles(who)) throw new Error("Only support staff and managers can edit help articles");
      const title = input.title.trim(), body = input.body.trim();
      if (title.length < 5) throw new Error("Give the article a title of at least 5 characters");
      if (body.length < 20) throw new Error("Write at least a couple of sentences");
      const at = new Date().toISOString();
      const tags = [...new Set(input.tags.map((x) => x.trim().toLowerCase().replace(/^#/, "")).filter(Boolean))];
      if (input.id) {
        const a = db.articles.find((x) => x.id === input.id);
        if (!a) throw new Error("Article not found");
        Object.assign(a, { title, body, tags, queue: input.queue, audience: input.audience, draft: input.draft, updatedAt: at });
        save();
        return structuredClone(a);
      }
      let slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "article";
      if (db.articles.some((x) => x.id === slug)) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
      const a: Article = { id: slug, title, body, tags, queue: input.queue, audience: input.audience, draft: input.draft, authorId: who.id, updatedAt: at, uses: 0, helpful: { up: 0, down: 0 } };
      db.articles.unshift(a);
      save();
      return structuredClone(a);
    },
    async deleteArticle(id) {
      await tick();
      const who = me();
      if (!can(who, "tickets.manage")) throw new Error("Only managers can delete help articles");
      db.articles = db.articles.filter((a) => a.id !== id);
      save();
    },
    async useArticle(id) {
      await tick();
      const a = db.articles.find((x) => x.id === id);
      if (a) {
        a.uses++;
        save();
      }
    },
    async rateArticle(id, helpful) {
      await tick();
      const a = db.articles.find((x) => x.id === id);
      if (!a) throw new Error("Article not found");
      if (helpful) a.helpful.up++;
      else a.helpful.down++;
      save();
      return structuredClone(a);
    },
    async saveForm(form) {
      await tick();
      const who = me();
      if (!can(who, "tickets.manage")) throw new Error("Only managers can change request forms");
      if (form.name.trim().length < 3) throw new Error("Give the form a name");
      if (!form.subject.trim()) throw new Error("Add a subject template");
      const ids = new Set<string>();
      for (const f of form.fields) {
        if (!f.label.trim()) throw new Error("Every question needs a label");
        if (!/^[a-z0-9-]+$/.test(f.id) || ids.has(f.id)) throw new Error("Question ids must be unique, using lower-case letters, digits and hyphens");
        ids.add(f.id);
        if (f.type === "select" && (f.options ?? []).filter((o) => o.trim()).length < 2) throw new Error(`Give "${f.label}" at least two choices`);
      }
      const clean: RequestForm = {
        ...structuredClone(form),
        id: form.id ?? (form.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || newId("f")),
        name: form.name.trim(),
        description: form.description.trim(),
        fields: form.fields.map((f) => ({ ...f, label: f.label.trim(), options: f.type === "select" ? (f.options ?? []).map((o) => o.trim()).filter(Boolean) : undefined })),
      };
      const i = db.forms.findIndex((x) => x.id === clean.id);
      if (i >= 0) db.forms[i] = clean;
      else {
        if (db.forms.some((x) => x.id === clean.id)) clean.id = newId("f");
        db.forms.push(clean);
      }
      audit(who.id, i >= 0 ? "Changed a request form" : "Added a request form", clean.name + (clean.retired ? " (retired)" : ""));
      save();
      return structuredClone(clean);
    },
    async addTicketMessage(id, { kind, text, thenStatus }) {
      await tick();
      const who = me();
      const t = ticket(id);
      if (t.mergedInto) throw new Error(`${t.id} was merged into ${t.mergedInto}. Reply on that ticket instead.`);
      const body = text.trim();
      if (!body) throw new Error("Write a message first");
      const at = new Date().toISOString();
      t.events.push({ id: newId("e"), kind, at, authorId: who.id, text: body });
      const log = (e: Omit<TicketEvent, "id" | "at" | "authorId">) => t.events.push({ id: newId("e"), at, authorId: who.id, ...e });
      if (kind === "reply") {
        t.firstRespondedAt ??= at;
        if (!t.assigneeId) {
          t.assigneeId = who.id;
          log({ kind: "assign", from: "nobody", to: who.name });
        }
        if (t.status === "new" && !thenStatus) status(t, "open", at, log);
      }
      if (thenStatus && thenStatus !== t.status) status(t, thenStatus, at, log);
      t.updatedAt = at;
      save();
      return structuredClone(t);
    },
    async simulateCustomerReply(id, text) {
      await tick();
      const t = ticket(id);
      const at = new Date().toISOString();
      t.events.push({ id: newId("e"), kind: "customer", at, text: text.trim() || "Thanks, any update?" });
      const log = (e: Omit<TicketEvent, "id" | "at" | "authorId">) => t.events.push({ id: newId("e"), at, ...e });
      if (t.status === "pending" || !isOpen(t)) status(t, "open", at, log);
      t.updatedAt = at;
      save();
      return structuredClone(t);
    },
    async applyLeave({ type, from, to, half, reason }) {
      await tick();
      const who = me();
      const err = leaveError({ type, from, to, half, personId: who.id }, { requests: db.leave, holidays: db.holidays, today: todayISO(), allowance: db.settings.allowance });
      if (err) throw new Error(err);
      const r = {
        id: newId("l"),
        personId: who.id,
        type,
        from,
        to,
        ...(half && from === to ? { half } : {}),
        days: workingDays(from, to, db.holidays, half),
        reason: reason.trim(),
        status: "pending" as const,
        createdAt: new Date().toISOString(),
      };
      db.leave.push(r);
      save();
      return structuredClone(r);
    },
    async cancelLeave(id) {
      await tick();
      const who = me();
      const r = db.leave.find((x) => x.id === id);
      if (!r) throw new Error("Request not found");
      if (r.personId !== who.id) throw new Error("You can only cancel your own leave");
      if (r.status === "approved" && r.from < todayISO()) throw new Error("Leave that has started can only be changed by HR");
      if (r.status !== "pending" && r.status !== "approved") throw new Error("This request is already closed");
      r.status = "cancelled";
      save();
      return structuredClone(r);
    },
    async decideLeave(id, decision, note) {
      await tick();
      const who = me();
      const r = db.leave.find((x) => x.id === id);
      if (!r) throw new Error("Request not found");
      const requester = db.people.find((p) => p.id === r.personId)!;
      if (!canDecide(who, requester)) throw new Error("You can't decide on this request");
      if (r.status !== "pending") throw new Error("This request has already been decided");
      if (decision === "declined" && !note?.trim()) throw new Error("Add a short note when declining");
      r.status = decision;
      r.approverId = who.id;
      r.decidedAt = new Date().toISOString();
      if (note?.trim()) r.decisionNote = note.trim();
      save();
      return structuredClone(r);
    },
    async setOnboardingDone(taskId, done) {
      await tick();
      const who = me();
      const task = db.onboarding.find((x) => x.id === taskId);
      if (!task) throw new Error("Task not found");
      const joiner = db.people.find((p) => p.id === task.personId);
      const allowed = task.ownerId === who.id || can(who, "people.edit") || joiner?.managerId === who.id;
      if (!allowed) throw new Error("Only the task owner, the manager or HR can tick this off");
      if (done) task.doneAt = new Date().toISOString();
      else delete task.doneAt;
      save();
      return structuredClone(task);
    },
    async scheduleMeeting({ title, inviteeIds, start, minutes, agenda, channelId }) {
      await tick();
      const who = me();
      if (!title.trim()) throw new Error("Give the meeting a title");
      if (Number.isNaN(Date.parse(start))) throw new Error("Choose a start time");
      if (Date.parse(start) < Date.now() - 5 * 60_000) throw new Error("The start time is in the past");
      if (!(minutes >= 5 && minutes <= 480)) throw new Error("Meetings can be 5 minutes to 8 hours");
      const invitees = [...new Set(inviteeIds)].filter((id) => id !== who.id && db.people.some((p) => p.id === id));
      const m = { id: newId("mt"), title: title.trim(), hostId: who.id, inviteeIds: invitees, start: new Date(start).toISOString(), minutes, agenda: agenda?.trim() || undefined, channelId, createdAt: new Date().toISOString() };
      db.meetings.push(m);
      save();
      return structuredClone(m);
    },
    async cancelMeeting(id) {
      await tick();
      const m = db.meetings.find((x) => x.id === id);
      if (!m) throw new Error("Meeting not found");
      if (m.hostId !== me().id) throw new Error("Only the host can cancel a meeting");
      m.cancelled = true;
      save();
      return structuredClone(m);
    },
    async markNotificationsSeen(at) {
      await tick();
      const who = me().id;
      if (!db.notifSeen[who] || db.notifSeen[who] < at) db.notifSeen[who] = at;
      save();
    },
    async setRoles(personId, roles) {
      await tick();
      const who = me();
      if (!can(who, "admin.manage")) throw new Error("Only admins can change roles");
      const p = person(personId);
      const next = [...new Set(roles)].filter((r) => ["employee", "manager", "hr", "admin"].includes(r));
      const clean: typeof next = next.length ? next : ["employee"];
      if (p.id === who.id && p.roles.includes("admin") && !clean.includes("admin")) throw new Error("You can't remove your own admin role");
      if (p.roles.includes("admin") && !clean.includes("admin") && activeAdmins().length <= 1) throw new Error("The Workspace needs at least one admin");
      audit(who.id, "Changed roles", `${p.name}: ${p.roles.join(", ")} to ${clean.join(", ")}`);
      p.roles = clean;
      save();
      return structuredClone(p);
    },
    async setActive(personId, active) {
      await tick();
      const who = me();
      if (!can(who, "admin.manage")) throw new Error("Only admins can deactivate accounts");
      const p = person(personId);
      if (p.id === who.id) throw new Error("You can't deactivate your own account");
      if (!active && p.roles.includes("admin") && activeAdmins().length <= 1) throw new Error("The Workspace needs at least one admin");
      if (active) delete p.deactivated;
      else {
        p.deactivated = true;
        p.presence = "offline";
        // Their open tickets go back to the queue so nothing is stuck with someone who's gone.
        const at = new Date().toISOString();
        for (const t of db.tickets) {
          if (t.assigneeId === p.id && isOpen(t)) {
            t.assigneeId = undefined;
            t.events.push({ id: newId("e"), kind: "assign", at, authorId: who.id, from: p.name, to: "nobody" });
            t.updatedAt = at;
          }
        }
      }
      audit(who.id, active ? "Reactivated account" : "Deactivated account", p.name);
      save();
      return structuredClone(p);
    },
    async invitePerson(input) {
      await tick();
      const who = me();
      if (!can(who, "people.edit")) throw new Error("Only HR and admins can add people");
      const name = input.name.trim();
      const email = input.email.trim().toLowerCase();
      if (!name || !input.title.trim()) throw new Error("Add a name and a title");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Check the email address");
      if (db.people.some((p) => p.email === email)) throw new Error("Someone already uses that email");
      if (!db.teams.some((t) => t.id === input.teamId)) throw new Error("Choose a team");
      if (input.managerId && !db.people.some((p) => p.id === input.managerId)) throw new Error("Unknown manager");
      const roles = input.roles.length ? input.roles : ["employee" as const];
      if (roles.some((r) => r !== "employee") && !can(who, "admin.manage")) throw new Error("Only admins can give extra roles");
      let id = email.split("@")[0].replace(/[^a-z0-9]/g, "") || "person";
      for (let n = 2; db.people.some((p) => p.id === id); n++) id = `${email.split("@")[0].replace(/[^a-z0-9]/g, "")}${n}`;
      const p = { id, name, first: name.split(/\s+/)[0], title: input.title.trim(), teamId: input.teamId, managerId: input.managerId || undefined, roles, email, location: input.location.trim() || "Remote", joined: input.joined, presence: "offline" as const, status: "New joiner" };
      db.people.push(p);
      for (const c of db.channels) if (c.kind === "channel" && (c.name === "general" || c.name === "random")) c.memberIds.push(id);
      // Standard onboarding checklist, owned by HR, IT, the manager and the new joiner.
      const hr = who.id;
      const it = db.people.find((x) => x.title.toLowerCase().includes("platform"))?.id ?? hr;
      const steps: [string, string, number][] = [
        ["Send offer letter and collect signed copy", hr, -7],
        ["Laptop, accounts and email set up", it, 0],
        ["Add to Workspace, chat channels and the team calendar", hr, 0],
        ["Introductions with the team", input.managerId || hr, 2],
        ["Collect PAN, Aadhaar and bank details for payroll", hr, 3],
        ["Read the leave and code of conduct policies", id, 5],
        ["30-day check-in", input.managerId || hr, 30],
      ];
      for (const [title, ownerId, offset] of steps) db.onboarding.push({ id: newId("o"), personId: id, title, ownerId, due: addDays(input.joined, offset) });
      audit(who.id, "Added a person", `${name} (${email}), ${roles.join(", ")}`);
      save();
      return structuredClone(p);
    },
    async saveTeam({ id, name, leadId }) {
      await tick();
      const who = me();
      if (!can(who, "admin.manage")) throw new Error("Only admins can change teams");
      if (!name.trim()) throw new Error("Give the team a name");
      if (!db.people.some((p) => p.id === leadId)) throw new Error("Choose a team lead");
      if (db.teams.some((t) => t.name.toLowerCase() === name.trim().toLowerCase() && t.id !== id)) throw new Error("A team with that name exists");
      let t = id ? db.teams.find((x) => x.id === id) : undefined;
      if (id && !t) throw new Error("Team not found");
      if (t) {
        audit(who.id, "Changed a team", `${t.name} to ${name.trim()}`);
        t.name = name.trim();
        t.leadId = leadId;
      } else {
        t = { id: newId("team"), name: name.trim(), leadId };
        db.teams.push(t);
        audit(who.id, "Created a team", t.name);
      }
      save();
      return structuredClone(t);
    },
    async saveSettings(next) {
      await tick();
      const who = me();
      if (!can(who, "admin.area")) throw new Error("Only HR and admins can change settings");
      const cur = db.settings;
      const slaChanged = JSON.stringify(cur.sla) !== JSON.stringify(next.sla) || cur.workspaceName !== next.workspaceName;
      if (slaChanged && !can(who, "admin.manage")) throw new Error("Only admins can change ticket targets and the Workspace name");
      for (const v of Object.values(next.allowance)) if (!Number.isInteger(v) || v < 0 || v > 60) throw new Error("Leave allowances must be whole days from 0 to 60");
      for (const v of Object.values(next.sla)) {
        if (!(v.firstResponse >= 5 && v.resolve >= v.firstResponse && v.resolve <= 60 * 24 * 30)) throw new Error("Each target needs a first reply of at least 5 minutes and a resolve time no shorter than it");
      }
      if (!next.workspaceName.trim()) throw new Error("The Workspace needs a name");
      const hoursChanged = JSON.stringify(cur.hours) !== JSON.stringify(next.hours);
      if (hoursChanged && !can(who, "admin.manage")) throw new Error("Only admins can change working hours");
      const he = hoursError(next.hours);
      if (he) throw new Error(he);
      const changes: string[] = [];
      for (const k of Object.keys(next.allowance) as (keyof typeof next.allowance)[]) if (cur.allowance[k] !== next.allowance[k]) changes.push(`${k} leave ${cur.allowance[k]} to ${next.allowance[k]} days`);
      if (slaChanged) changes.push("ticket targets or name");
      if (hoursChanged) changes.push(`working hours ${cur.hours.start}–${cur.hours.end} to ${next.hours.start}–${next.hours.end}`);
      db.settings = { ...structuredClone(next), workspaceName: next.workspaceName.trim() };
      if (changes.length) audit(who.id, "Changed settings", changes.join("; "));
      save();
      return structuredClone(db.settings);
    },
    async addHoliday({ date, name }) {
      await tick();
      const who = me();
      if (!can(who, "people.edit")) throw new Error("Only HR and admins can change holidays");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !name.trim()) throw new Error("Add a date and a name");
      if (db.holidays.some((h) => h.date === date)) throw new Error("There's already a holiday on that date");
      db.holidays.push({ date, name: name.trim() });
      db.holidays.sort((a, b) => a.date.localeCompare(b.date));
      audit(who.id, "Added a holiday", `${name.trim()}, ${date}`);
      save();
      return structuredClone(db.holidays);
    },
    async removeHoliday(date) {
      await tick();
      const who = me();
      if (!can(who, "people.edit")) throw new Error("Only HR and admins can change holidays");
      const h = db.holidays.find((x) => x.date === date);
      if (!h) throw new Error("Holiday not found");
      db.holidays = db.holidays.filter((x) => x.date !== date);
      audit(who.id, "Removed a holiday", `${h.name}, ${date}`);
      save();
      return structuredClone(db.holidays);
    },
    async reset() {
      await tick();
      db = seedSnapshot();
      save();
      return structuredClone(db);
    },
  };
}
