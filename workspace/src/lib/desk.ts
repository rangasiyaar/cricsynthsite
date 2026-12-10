import type { Article, Person, Queue, Ticket } from "../data/types";
import { isOpen } from "./tickets";

// Help-article suggestions and service desk reports.

const STOP = new Set("a an and are as at be but by can do does for from has have how i if in is it its me my no not of on or our so that the their them there this to up was we what when where which who why will with you your after before".split(" "));

export function words(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
}

/** Help articles that match the text, best first. Drafts are left out; internal ones only when allowed. */
export function suggestArticles(articles: Article[], text: string, opts: { internal?: boolean; queue?: Queue; limit?: number } = {}): Article[] {
  const ws = new Set(words(text));
  if (!ws.size) return [];
  const scored = articles
    .filter((a) => !a.draft && (opts.internal || a.audience === "public"))
    .map((a) => {
      const title = words(a.title), tags = a.tags.flatMap(words), body = new Set(words(a.body));
      let score = 0;
      for (const w of ws) {
        if (title.some((t) => t === w || (w.length > 4 && t.startsWith(w.slice(0, -1))))) score += 3;
        if (tags.includes(w)) score += 2;
        if (body.has(w)) score += 1;
      }
      if (opts.queue && a.queue === opts.queue && score > 0) score += 1;
      return { a, score };
    })
    .filter((x) => x.score >= 3)
    .sort((x, y) => y.score - x.score || y.a.uses - x.a.uses);
  return scored.slice(0, opts.limit ?? 3).map((x) => x.a);
}

/** The public link a customer gets for an article. */
export const articleUrl = (a: Article) => `https://cricsynthesis.in/help/${a.id}`;

export function matchesArticle(a: Article, q: string): boolean {
  if (!q.trim()) return true;
  const hay = `${a.title} ${a.tags.join(" ")} ${a.body}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

// ---------- reports ----------

const MIN = 60_000;
const istDay = (iso: string) => new Date(new Date(iso).getTime() + 330 * MIN).toISOString().slice(0, 10);

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : null);

export interface DeskReport {
  created: number;
  resolved: number;
  backlog: number;
  /** Percent of first replies sent on time (null when there were none to judge). */
  firstReplyMet: number | null;
  resolveMet: number | null;
  medianFirstReply: number | null;
  medianResolve: number | null;
  /** Percent of ratings that were good, and how many ratings there were. */
  rating: number | null;
  ratings: number;
  daily: { day: string; created: number; resolved: number }[];
  byQueue: { queue: Queue; created: number; open: number; resolved: number; met: number | null }[];
  byAgent: { person: Person; open: number; resolved: number; met: number | null; rating: number | null }[];
  tags: { tag: string; count: number }[];
}

/** Service desk numbers for the last `days` days up to `now`. Merged duplicates are left out. */
export function deskReport(all: Ticket[], people: Person[], days: number, now: Date = new Date()): DeskReport {
  const tickets = all.filter((t) => !t.mergedInto);
  const from = new Date(now.getTime() - days * 86_400_000).toISOString();
  const to = now.toISOString();
  const inRange = (iso?: string) => !!iso && iso >= from && iso <= to;

  const created = tickets.filter((t) => inRange(t.createdAt));
  const resolved = tickets.filter((t) => inRange(t.resolvedAt));

  // A first reply is judged once it was sent, or once its deadline passed without one.
  const replyJudged = created.filter((t) => t.firstRespondedAt || t.firstResponseDue < to);
  const replyOnTime = replyJudged.filter((t) => t.firstRespondedAt && t.firstRespondedAt <= t.firstResponseDue);
  const resolvedOnTime = resolved.filter((t) => t.resolvedAt! <= t.resolveDue);

  const replyTimes = created.filter((t) => t.firstRespondedAt).map((t) => (new Date(t.firstRespondedAt!).getTime() - new Date(t.createdAt).getTime()) / MIN);
  const resolveTimes = resolved.map((t) => (new Date(t.resolvedAt!).getTime() - new Date(t.createdAt).getTime()) / MIN);

  const rated = tickets.filter((t) => t.rating && inRange(t.rating.at));
  const good = rated.filter((t) => t.rating!.score === "good").length;

  const daily: DeskReport["daily"] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = istDay(new Date(now.getTime() - i * 86_400_000).toISOString());
    daily.push({ day, created: created.filter((t) => istDay(t.createdAt) === day).length, resolved: resolved.filter((t) => istDay(t.resolvedAt!) === day).length });
  }

  const queues = [...new Set(tickets.map((t) => t.queue))];
  const byQueue = queues
    .map((queue) => {
      const r = resolved.filter((t) => t.queue === queue);
      return {
        queue,
        created: created.filter((t) => t.queue === queue).length,
        open: tickets.filter((t) => t.queue === queue && isOpen(t)).length,
        resolved: r.length,
        met: pct(r.filter((t) => t.resolvedAt! <= t.resolveDue).length, r.length),
      };
    })
    .sort((a, b) => b.created + b.open - (a.created + a.open));

  const agents = people.filter((p) => tickets.some((t) => t.assigneeId === p.id));
  const byAgent = agents
    .map((person) => {
      const mine = tickets.filter((t) => t.assigneeId === person.id);
      const r = resolved.filter((t) => t.assigneeId === person.id);
      const rt = rated.filter((t) => t.assigneeId === person.id);
      return {
        person,
        open: mine.filter(isOpen).length,
        resolved: r.length,
        met: pct(r.filter((t) => t.resolvedAt! <= t.resolveDue).length, r.length),
        rating: pct(rt.filter((t) => t.rating!.score === "good").length, rt.length),
      };
    })
    .sort((a, b) => b.resolved + b.open - (a.resolved + a.open));

  const tagCount = new Map<string, number>();
  for (const t of created) for (const g of t.tags) tagCount.set(g, (tagCount.get(g) ?? 0) + 1);

  return {
    created: created.length,
    resolved: resolved.length,
    backlog: tickets.filter(isOpen).length,
    firstReplyMet: pct(replyOnTime.length, replyJudged.length),
    resolveMet: pct(resolvedOnTime.length, resolved.length),
    medianFirstReply: median(replyTimes),
    medianResolve: median(resolveTimes),
    rating: pct(good, rated.length),
    ratings: rated.length,
    daily,
    byQueue,
    byAgent,
    tags: [...tagCount].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count).slice(0, 8),
  };
}

/** Tickets as CSV for the accountant or a spreadsheet. Customer emails are left out on purpose. */
export function ticketsCsv(tickets: Ticket[], people: Person[]): string {
  const name = (id?: string) => people.find((p) => p.id === id)?.name ?? "";
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const rows = [["id", "subject", "company", "queue", "priority", "status", "owner", "created", "first reply", "resolved", "reply on time", "resolved on time", "rating"]];
  for (const t of tickets) {
    rows.push([
      t.id, t.subject, t.requester.company ?? "", t.queue, t.priority, t.status, name(t.assigneeId), t.createdAt, t.firstRespondedAt ?? "", t.resolvedAt ?? "",
      t.firstRespondedAt ? String(t.firstRespondedAt <= t.firstResponseDue) : "",
      t.resolvedAt ? String(t.resolvedAt <= t.resolveDue) : "",
      t.rating?.score ?? "",
    ]);
  }
  return rows.map((r) => r.map(esc).join(",")).join("\n");
}
