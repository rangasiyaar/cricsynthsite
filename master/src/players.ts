// The player ID map in the admin console (cricsim/player_map.py writes it at every site publish).
//
// Firestore (server-only, like every admin collection):
//   playerMap/{key}      one source player: the matcher's suggestion (status auto or review) or an admin's decision
//                        (confirmed, corrected, newcomer); `pending` until the site picks the decision up
//   playerMapLog/{id}    every decision: key, player, before, after, who, when
//
// A decision only changes which Cricsheet player a name stands for. The Auto loop sees `pending` and starts a site
// update: a match that hasn't started is resolved again (a frozen forecast with a changed XI player is re-run, as for
// any corrected XI); a match under way keeps its forecast, and the decision counts from the next match.
import type { Doc, Google } from "./gcp.ts";

type Row = Record<string, any>;
export class PlayerError extends Error { status: number; constructor(m: string, s = 422) { super(m); this.status = s; } }

export const KEY = /^[a-z]{2}\.[a-z0-9.-]{1,180}$/;
export const CRICSHEET = /^[0-9a-f]{8}$/;
const DECIDED = ["confirmed", "corrected", "newcomer"];
const MAX_BULK = 60;

export type PlayerAction =
  | { type: "player.confirm"; uid: ""; key: string }
  | { type: "player.fix"; uid: ""; key: string; cricsheet: string; name?: string }
  | { type: "player.newcomer"; uid: ""; key: string }
  | { type: "player.undo"; uid: ""; key: string }
  | { type: "player.confirmMany"; uid: ""; keys: string[] };

export function validatePlayer(a: Row): PlayerAction {
  if (a.type === "player.confirmMany") {
    const keys = Array.isArray(a.keys) ? a.keys.map(String) : [];
    if (!keys.length || keys.length > MAX_BULK || !keys.every((k) => KEY.test(k))) throw new PlayerError(`1 to ${MAX_BULK} players`);
    return { type: a.type, uid: "", keys: [...new Set(keys)] };
  }
  if (!KEY.test(String(a.key || ""))) throw new PlayerError("Bad player");
  if (a.type === "player.fix") {
    const id = String(a.cricsheet || "").trim().toLowerCase();
    if (!CRICSHEET.test(id)) throw new PlayerError("A Cricsheet ID is 8 characters, 0-9 and a-f");
    const name = a.name == null ? undefined : String(a.name).slice(0, 120);
    return { type: a.type, uid: "", key: a.key, cricsheet: id, ...(name ? { name } : {}) };
  }
  if (a.type === "player.confirm" || a.type === "player.newcomer" || a.type === "player.undo") return { type: a.type, uid: "", key: a.key };
  throw new PlayerError("Unknown action");
}

/** The fields an entry had before a decision, so Undo can put them back. */
const snapshot = (p: Row) => JSON.stringify({ status: p.status ?? null, cricsheet_id: p.cricsheet_id ?? null,
  method: p.method ?? null, confidence: p.confidence ?? null });

async function log(g: Google, key: string, p: Row, after: Row, admin: string, now: Date) {
  await g.put(`playerMapLog/${now.getTime()}-${key.slice(0, 120)}`, { at: now.toISOString(), key, by: admin,
    name: String(p.name || ""), team: String(p.team || ""), before: `${p.status || "?"} ${p.cricsheet_id || "-"}`,
    after: `${after.status} ${after.cricsheet_id || "-"}` });
}

export async function applyPlayer(g: Google, admin: string, a: PlayerAction, now = new Date()): Promise<{ done: string; detail: Row }> {
  const stamp = { changed_by: admin, changed_at: now.toISOString(), pending: true, check_at: null };
  if (a.type === "player.confirmMany") {
    let n = 0;
    for (const key of a.keys) {
      const p = await g.get(`playerMap/${key}`);
      if (!p || p.status !== "auto" || !p.cricsheet_id) continue;       // only the matcher's confident links
      await g.patch(`playerMap/${key}`, { status: "confirmed", prev: snapshot(p), ...stamp });
      await log(g, key, p, { status: "confirmed", cricsheet_id: p.cricsheet_id }, admin, now);
      n++;
    }
    return { done: `${n} player${n === 1 ? "" : "s"} confirmed (the site updates within a few minutes)`, detail: { n } };
  }
  const p = await g.get(`playerMap/${a.key}`);
  if (!p) throw new PlayerError("No such player", 404);
  const who = `${p.name} (${p.team})`;
  if (a.type === "player.undo") {
    if (!p.prev) throw new PlayerError("Nothing to undo", 409);
    const prev = JSON.parse(String(p.prev));
    await g.patch(`playerMap/${a.key}`, { status: prev.status || "review", cricsheet_id: prev.cricsheet_id, method: prev.method,
      confidence: prev.confidence, prev: null, ...stamp,
      check_at: (prev.status || "review") === "review" && p.next_start ? String(p.next_start) : null });
    await log(g, a.key, p, prev, admin, now);
    return { done: `${who}: back to the matcher's ${prev.status === "auto" ? "link" : "suggestion"}`, detail: { key: a.key } };
  }
  if (a.type === "player.confirm") {
    if (!p.cricsheet_id) throw new PlayerError("No suggestion to confirm: fix the ID or mark a newcomer", 409);
    const after = { status: "confirmed", cricsheet_id: p.cricsheet_id };
    await g.patch(`playerMap/${a.key}`, { ...after, prev: DECIDED.includes(p.status) ? p.prev ?? null : snapshot(p), ...stamp });
    await log(g, a.key, p, after, admin, now);
    return { done: `${who} confirmed as ${p.cricsheet_id}`, detail: { key: a.key } };
  }
  if (a.type === "player.newcomer") {
    const after = { status: "newcomer", cricsheet_id: null };
    await g.patch(`playerMap/${a.key}`, { ...after, method: "admin", confidence: 1, prev: DECIDED.includes(p.status) ? p.prev ?? null : snapshot(p), ...stamp });
    await log(g, a.key, p, after, admin, now);
    return { done: `${who} marked a newcomer (simulated as a league-average player)`, detail: { key: a.key } };
  }
  const after = { status: "corrected", cricsheet_id: a.cricsheet };
  await g.patch(`playerMap/${a.key}`, { ...after, method: "admin", confidence: 1, suggested_name: a.name ?? p.suggested_name ?? null,
    prev: DECIDED.includes(p.status) ? p.prev ?? null : snapshot(p), ...stamp });
  await log(g, a.key, p, after, admin, now);
  return { done: `${who} linked to ${a.name ? `${a.name}, ` : ""}${a.cricsheet}`, detail: { key: a.key, cricsheet: a.cricsheet } };
}

// ── reads for the Players screen ────────────────────────────────────────────────────────────────────────────────────

const eq = (field: string, value: Row) => ({ fieldFilter: { field: { fieldPath: field }, op: "EQUAL", value } });
const contains = (field: string, s: string) => ({ fieldFilter: { field: { fieldPath: field }, op: "ARRAY_CONTAINS", value: { stringValue: s } } });

export function shape(d: Doc): Row {
  return { key: d._id, name: d.name, team: d.team, source: d.source, gender: d.gender, status: d.status || "review",
    cricsheet: d.cricsheet_id || null, suggested: d.suggested_name || null, method: d.method || null,
    confidence: typeof d.confidence === "number" ? d.confidence : null, n: d.n ?? null, last: d.last || null,
    candidates: Array.isArray(d.candidates) ? d.candidates : [], matches: d.matches || [], series: d.series || [],
    nextStart: d.next_start || null, nextMatch: d.next_match || null, inXi: d.in_xi === true, xiNamed: d.xi_named === true,
    recent: Array.isArray(d.recent) ? d.recent : [], pending: d.pending === true,
    changedBy: d.changed_by || null, changedAt: d.changed_at || null, undo: Boolean(d.prev) };
}

/** Players by one filter: a match, a series, a status, a name prefix or a Cricsheet ID (each a single-field query,
 *  so no composite index is needed). */
export async function players(g: Google, f: { match?: string; series?: string; status?: string; q?: string }): Promise<Row[]> {
  const where = f.match ? contains("matches", f.match) : f.series ? contains("series", f.series)
    : f.q && CRICSHEET.test(f.q.trim().toLowerCase()) ? eq("cricsheet_id", { stringValue: f.q.trim().toLowerCase() })
    : f.q && !/\s/.test(f.q.trim()) ? contains("words", f.q.trim().toLowerCase().replace(/[^a-z0-9]/g, ""))   // any one word
    : f.q ? { compositeFilter: { op: "AND", filters: [
        { fieldFilter: { field: { fieldPath: "name_lc" }, op: "GREATER_THAN_OR_EQUAL", value: { stringValue: f.q.trim().toLowerCase() } } },
        { fieldFilter: { field: { fieldPath: "name_lc" }, op: "LESS_THAN", value: { stringValue: `${f.q.trim().toLowerCase()}` } } }] } }
    : null;
  if (!where) {        // the queue: players to check whose match is still to come (check_at is set on those alone)
    const rows = await toCheck(g, new Date(Date.now() - 6 * 3600_000), new Date(Date.now() + 14 * 86400_000));
    return rows.map(shape).filter((r) => r.status === "review");
  }
  const rows = await g.query("", { from: [{ collectionId: "playerMap" }], where, limit: 400 });
  return rows.map(shape);
}

/** Players to check whose match starts between `from` and `to`: a range on check_at, which only players to check
 *  carry (one field: no composite index, and confident links are never read). */
function toCheck(g: Google, from: Date, to: Date): Promise<Doc[]> {
  const iso = (d: Date) => d.toISOString().slice(0, 16);
  return g.query("", { from: [{ collectionId: "playerMap" }], where: { compositeFilter: { op: "AND", filters: [
    { fieldFilter: { field: { fieldPath: "check_at" }, op: "GREATER_THAN_OR_EQUAL", value: { stringValue: iso(from) } } },
    { fieldFilter: { field: { fieldPath: "check_at" }, op: "LESS_THAN_OR_EQUAL", value: { stringValue: `${iso(to)}~` } } }] } },
    orderBy: [{ field: { fieldPath: "check_at" }, direction: "ASCENDING" }], limit: 800 });
}

/** A player's decisions, newest first. */
export async function history(g: Google, key: string): Promise<Row[]> {
  const rows = await g.query("", { from: [{ collectionId: "playerMapLog" }], where: eq("key", { stringValue: key }), limit: 50 });
  return rows.map((r) => ({ at: r.at, by: r.by, before: r.before, after: r.after })).sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

/** Players still to check whose next match starts within `hours`, grouped by match (for the phone alert). */
export async function dueSoon(g: Google, now: Date, hours = 2): Promise<{ match: string; start: string; names: string[] }[]> {
  // players in the listed eleven only: a bench player is worth checking, not worth waking anyone for
  const rows = (await toCheck(g, now, new Date(now.getTime() + hours * 3600_000)))
    .filter((r) => (r.status || "review") === "review" && r.in_xi === true);
  const lo = now.toISOString(), hi = new Date(now.getTime() + hours * 3600_000).toISOString();
  const by = new Map<string, { match: string; start: string; names: string[] }>();
  for (const r of rows) {
    const s = String(r.check_at || r.next_start || ""), m = String(r.next_match || "");
    if (!m || s.slice(0, 16) < lo.slice(0, 16) || s.slice(0, 16) > hi.slice(0, 16)) continue;
    const e = by.get(m) || { match: m, start: s, names: [] };
    e.names.push(String(r.name));
    by.set(m, e);
  }
  return [...by.values()].sort((a, b) => a.start.localeCompare(b.start));
}

/** "adkr-v-dv-t20-dubai-2026-12-12" → "ADKR v DV, 12 Dec" (fixture ids are written that way). */
export function matchLabel(id: string): string {
  const m = id.match(/^(.+?)-v-(.+?)-(?:t20i?|odi|t10|hundred|od)-.*?(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return id;
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[4]) - 1];
  return `${m[1].toUpperCase()} v ${m[2].toUpperCase()}, ${Number(m[5])} ${mon}`;
}
