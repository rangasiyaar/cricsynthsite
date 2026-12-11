// Series pages (/series/ and /series/{id}/): addresses, status and dates. Safe in the browser (no file reads).
import type { MatchCard, MatchDoc, SeriesRow, SeriesStatus } from "./types.ts";

export const seriesPath = (id: string) => `/series/${encodeURIComponent(id)}/`;

const todayIST = (now: number) => new Date(now + 5.5 * 3600_000).toISOString().slice(0, 10);
const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10);

/** By date, as cricsim/series.py decides it: upcoming before the first match, live through the day after the last
 *  (a late start runs past midnight), then completed. The published status also counts results, so it wins when it
 *  says completed. */
export function seriesStatus(s: Pick<SeriesRow, "start" | "end" | "status">, now = Date.now()): SeriesStatus {
  if (s.status === "completed") return "completed";
  const today = todayIST(now);
  if (s.start && s.start > today) return "upcoming";
  if (s.end && nextDay(s.end) < today) return "completed";
  return "live";
}

const day = (d: string, year: boolean) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });

/** "22 Nov – 12 Dec 2026", or one day. */
export function seriesDates(s: Pick<SeriesRow, "start" | "end">): string {
  if (!s.start) return "";
  if (!s.end || s.end === s.start) return day(s.start, true);
  return `${day(s.start, s.start.slice(0, 4) !== s.end.slice(0, 4))} – ${day(s.end, true)}`;
}

/** A match card (as on /matches/) from a published match document, for a series page's list. */
export function cardOf(d: MatchDoc): MatchCard {
  const m = d.match, t = d.summary.teams;
  return { id: m.id, title: m.title, date: m.date, start_time: m.start_time, format: m.format, competition: m.competition,
    venue: m.venue, teams: m.teams.map((x) => ({ name: x.name, short: x.short })), win: d.summary.result.win,
    projected: t.map((x) => x.batting.score.q?.["50"] ?? x.batting.score.mean ?? null),
    headline: d.insights?.[0]?.text ?? null, xis: !!m.xis, published: true, generated_at: d.generated_at, series_id: m.series_id };
}
