import type { Person, Snapshot } from "../data/types";
import { announcementFor, channelLabel, mentionsMe, myChannels } from "./chat";
import { LEAVE_LABEL, canDecide, rangeLabel, todayISO, addDays } from "./leave";
import { isOpen, slaView } from "./tickets";
import { can } from "./permissions";

export type NotifKind = "mention" | "dm" | "announcement" | "ticket" | "leave-decision" | "leave-request" | "onboarding" | "reminder";

export interface Notif {
  id: string;
  kind: NotifKind;
  title: string;
  body?: string;
  at: string;
  link: string;
}

const MAX_AGE_DAYS = 14;

/**
 * Notifications are worked out from the data rather than stored, so they can't drift from it.
 * The server will push the same kinds later; the list and its unread rule stay the same.
 */
export function notifications(d: Snapshot, me: Person, now: Date = new Date()): Notif[] {
  const out: Notif[] = [];
  const reads = d.reads[me.id] ?? {};
  const since = new Date(now.getTime() - MAX_AGE_DAYS * 86_400_000).toISOString();
  const name = (id?: string) => d.people.find((p) => p.id === id)?.name ?? "Someone";

  for (const c of myChannels(d.channels, me.id)) {
    const last = reads[c.id];
    for (const m of d.messages) {
      if (m.channelId !== c.id || m.authorId === me.id || m.at < since || (last && m.at <= last)) continue;
      const link = m.threadOf ? `/chat/${c.id}/${m.threadOf}` : `/chat/${c.id}`;
      if (c.kind === "dm") out.push({ id: `dm-${m.id}`, kind: "dm", title: `${name(m.authorId)} sent you a message`, body: m.text, at: m.at, link });
      else if (mentionsMe(m, me.id)) out.push({ id: `mn-${m.id}`, kind: "mention", title: `${name(m.authorId)} mentioned you in ${channelLabel(c, me.id, d.people)}`, body: m.text, at: m.at, link });
    }
  }

  for (const a of d.announcements) {
    if (announcementFor(a, me) && !a.readBy[me.id] && a.authorId !== me.id && a.at >= since) {
      out.push({ id: `an-${a.id}`, kind: "announcement", title: `Announcement: ${a.title}`, body: a.body, at: a.at, link: `/chat/announcements/${a.id}` });
    }
  }

  const manager = can(me, "tickets.manage");
  for (const t of d.tickets) {
    if (!isOpen(t) || t.mergedInto) continue;
    const v = slaView(t, now);
    const mine = t.assigneeId === me.id;
    const due = v.due ? new Date(v.due).getTime() : now.getTime();
    if (mine && (v.atRisk || v.breached)) {
      // Dated when it became urgent, so it sorts sensibly and counts as new once.
      const span = due - new Date(t.createdAt).getTime();
      const riskAt = new Date(t.createdAt).getTime() + span * 0.75;
      const at = new Date(Math.min(now.getTime(), v.breached ? due : Math.min(riskAt, due - 60 * 60_000))).toISOString();
      out.push({ id: `tk-${t.id}-${v.target}-${v.breached ? "late" : "risk"}`, kind: "ticket", title: `${t.id} ${v.breached ? "is overdue" : "is at risk of missing its deadline"}`, body: t.subject, at, link: `/tickets/${t.id}` });
    } else if (manager && !mine && v.breached && (!t.assigneeId || t.priority === "P1" || t.priority === "P2")) {
      // Managers hear about breaches nobody is on, and urgent ones whoever owns them.
      out.push({ id: `tm-${t.id}-${v.target}`, kind: "ticket", title: `${t.id} is overdue${t.assigneeId ? ` (${name(t.assigneeId)})` : " and unassigned"}`, body: t.subject, at: new Date(Math.min(now.getTime(), due)).toISOString(), link: `/tickets/${t.id}` });
    }
    const assigned = [...t.events].reverse().find((e) => e.kind === "assign");
    if (mine && assigned && assigned.authorId && assigned.authorId !== me.id && assigned.at >= since) {
      out.push({ id: `ta-${t.id}-${assigned.id}`, kind: "ticket", title: `${name(assigned.authorId)} assigned ${t.id} to you`, body: t.subject, at: assigned.at, link: `/tickets/${t.id}` });
    }
    // A customer is waiting on us: tell the owner and followers until someone answers.
    const last = t.events[t.events.length - 1];
    const watching = mine || (t.followers ?? []).includes(me.id);
    if (watching && last?.kind === "customer" && last.at >= since && t.events.length > 2) {
      out.push({ id: `tc-${t.id}-${last.id}`, kind: "ticket", title: `${t.requester.name} replied on ${t.id}`, body: last.text, at: last.at, link: `/tickets/${t.id}` });
    }
  }

  for (const r of d.leave) {
    if (r.personId === me.id && (r.status === "approved" || r.status === "declined") && r.decidedAt && r.decidedAt >= since) {
      out.push({
        id: `ld-${r.id}`, kind: "leave-decision",
        title: `${name(r.approverId)} ${r.status} your leave`,
        body: `${LEAVE_LABEL[r.type]}, ${rangeLabel(r)}${r.decisionNote ? `: "${r.decisionNote}"` : ""}`,
        at: r.decidedAt, link: "/leave",
      });
    }
    const who = d.people.find((p) => p.id === r.personId);
    if (r.status === "pending" && who && canDecide(me, who)) {
      out.push({ id: `lr-${r.id}`, kind: "leave-request", title: `${who.name} asked for leave`, body: `${LEAVE_LABEL[r.type]}, ${rangeLabel(r)}`, at: r.createdAt, link: "/leave?tab=approvals" });
    }
  }

  for (const r of d.reminders) {
    if (r.personId !== me.id || r.done || r.at > now.toISOString()) continue;
    const m = d.messages.find((x) => x.id === r.messageId);
    if (m) out.push({ id: `rm-${r.id}`, kind: "reminder", title: "Reminder about a message", body: m.poll?.question ?? m.text, at: r.at, link: "/chat/saved" });
  }

  const soon = addDays(todayISO(now), 2);
  for (const t of d.onboarding) {
    if (t.ownerId === me.id && !t.doneAt && t.due <= soon) {
      const joiner = d.people.find((p) => p.id === t.personId);
      out.push({ id: `ob-${t.id}`, kind: "onboarding", title: `Onboarding task for ${joiner?.first ?? "a new joiner"}`, body: t.title, at: new Date(t.due + "T03:30:00Z").toISOString(), link: `/people/${t.personId}` });
    }
  }

  return out.sort((a, b) => b.at.localeCompare(a.at));
}

export function unseenCount(list: Notif[], seenAt: string | undefined): number {
  return seenAt ? list.filter((n) => n.at > seenAt).length : list.length;
}
