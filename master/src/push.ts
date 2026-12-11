// Phone alerts for the console app (master.cricsynthesis.in/m/, an installable web app). Web Push with VAPID and no
// payload: the push only wakes the phone; its service worker then fetches the waiting alerts with the subscription's
// own token (GET /api/push/pending), so nothing has to be encrypted per message and an expired session still gets alerts.
//
// Firestore (server-only, like every admin* collection):
//   adminPush/vapid          the VAPID key pair (made on first use unless VAPID_PRIVATE_JWK is set)
//   adminPush/state          what was already alerted: watermarks, uptime and workflow states, today's counts
//   adminPushSubs/{id}       one phone: endpoint, token hash, admin email, preferences, waiting alerts
// Detection runs in the 5-minute uptime cron. Money and requests are read every 15 minutes (whole collections, few docs).
import type { Doc, Google } from "./gcp.ts";
import { dueSoon, matchLabel } from "./players.ts";

type Row = Record<string, any>;
export type Category = "ops" | "money" | "inbox" | "digest";
export type Alert = { cat: Category; title: string; body: string; url: string; tag: string; at: string };
export type Prefs = { ops: boolean; money: boolean; inbox: boolean; digest: boolean; quiet: boolean };
export const DEFAULT_PREFS: Prefs = { ops: true, money: true, inbox: true, digest: true, quiet: true };
const QUEUE_MAX = 20;
const CONSOLE = "https://master.cricsynthesis.in";
const PRO_MONTHLY = 349, PRO_YEARLY = 3769;

// ── small helpers ───────────────────────────────────────────────────────────────────────────────────────────────────
const enc = new TextEncoder();
export const b64url = (b: ArrayBuffer | Uint8Array): string => {
  let s = "";
  for (const x of new Uint8Array(b)) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
export const rupee = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
/** a•••@gmail.com: alerts show on the lock screen, so never a full address. */
export const mask = (email: unknown): string => {
  const e = String(email || "");
  const at = e.indexOf("@");
  return at > 0 ? `${e[0]}•••${e.slice(at)}` : "an account";
};
const istHour = (now: Date) => (now.getUTCHours() + 5 + (now.getUTCMinutes() + 30 >= 60 ? 1 : 0)) % 24;
export const istDay = (now: Date) => new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
/** Quiet hours 11 pm to 7 am India time: only operations alerts get through. */
export const quietNow = (now: Date) => { const h = istHour(now); return h >= 23 || h < 7; };
export const wants = (p: Prefs, a: Alert, now: Date) => Boolean(p[a.cat]) && !(p.quiet && a.cat !== "ops" && quietNow(now));
export const parsePrefs = (v: unknown): Prefs => {
  const o = (typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return {}; } })() : v) as Row || {};
  return Object.fromEntries(Object.entries(DEFAULT_PREFS).map(([k, d]) => [k, typeof o[k] === "boolean" ? o[k] : d])) as Prefs;
};
export async function sha256(s: string): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// ── VAPID ───────────────────────────────────────────────────────────────────────────────────────────────────────────
export type Vapid = { key: CryptoKey; pub: string };
export async function vapid(g: Google, jwkSecret?: string): Promise<Vapid> {
  let jwk: JsonWebKey | null = jwkSecret ? JSON.parse(jwkSecret) : null;
  if (!jwk) {
    const d = await g.get("adminPush/vapid").catch(() => null);
    if (d?.jwk) jwk = JSON.parse(String(d.jwk));
  }
  if (!jwk) {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
    jwk = await crypto.subtle.exportKey("jwk", pair.privateKey) as JsonWebKey;
    await g.put("adminPush/vapid", { jwk: JSON.stringify(jwk), made: new Date().toISOString() });
  }
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const raw = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
  const pub = new Uint8Array(65);
  pub[0] = 4; pub.set(raw(jwk.x!), 1); pub.set(raw(jwk.y!), 33);
  return { key, pub: b64url(pub) };
}

export async function vapidHeader(v: Vapid, endpoint: string, now = Date.now()): Promise<string> {
  const aud = new URL(endpoint).origin;
  const head = b64url(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64url(enc.encode(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: "mailto:support@cricsynthesis.in" })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, v.key, enc.encode(`${head}.${body}`));
  return `vapid t=${head}.${body}.${b64url(sig)}, k=${v.pub}`;
}

/** Only push services we know: the phone's browser hands us the endpoint, so don't let it point anywhere else. */
export const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /\.notify\.windows\.com$/, /^updates\.push\.services\.mozilla\.com$/];
export const okEndpoint = (e: unknown) => {
  try { const u = new URL(String(e)); return u.protocol === "https:" && PUSH_HOSTS.some((r) => r.test(u.hostname)); } catch { return false; }
};

// ── subscriptions ───────────────────────────────────────────────────────────────────────────────────────────────────
export type Sub = { id: string; endpoint: string; tokenHash: string; email: string; prefs: Prefs; queue: Alert[] };
const subOf = (d: Doc): Sub => ({ id: d._id, endpoint: String(d.endpoint || ""), tokenHash: String(d.tokenHash || ""), email: String(d.email || ""),
  prefs: parsePrefs(d.prefs), queue: (() => { try { return JSON.parse(String(d.queue || "[]")); } catch { return []; } })() });

export async function subscribe(g: Google, email: string, endpoint: string, prefs: Prefs): Promise<{ id: string; token: string }> {
  const id = (await sha256(endpoint)).slice(0, 32);
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  await g.put(`adminPushSubs/${id}`, { endpoint, tokenHash: await sha256(token), email, prefs: JSON.stringify(prefs), queue: "[]",
                                       created: new Date().toISOString() });
  return { id, token };
}
export async function subs(g: Google): Promise<Sub[]> { return (await g.list("adminPushSubs").catch(() => [])).map(subOf); }
export async function getSub(g: Google, id: string): Promise<Sub | null> {
  if (!/^[0-9a-f]{32}$/.test(id)) return null;
  const d = await g.get(`adminPushSubs/${id}`).catch(() => null);
  return d ? subOf(d) : null;
}
/** The waiting alerts for a phone (its token proves it), emptied as they're read. */
export async function pending(g: Google, id: string, token: string): Promise<Alert[] | null> {
  const s = await getSub(g, id);
  if (!s || !token || s.tokenHash !== await sha256(token)) return null;
  if (s.queue.length) await g.patch(`adminPushSubs/${id}`, { queue: "[]" });
  return s.queue;
}

/** Queue alerts for every phone that wants them and wake those phones. Gone subscriptions are removed. */
export async function deliver(g: Google, v: Vapid, list: Sub[], alerts: Alert[], now = new Date(),
                              fetcher: typeof fetch = (i, o) => fetch(i, o)): Promise<number> {
  let sent = 0;
  for (const s of list) {
    const mine = alerts.filter((a) => wants(s.prefs, a, now));
    if (!mine.length) continue;
    const queue = [...s.queue, ...mine].slice(-QUEUE_MAX);
    await g.patch(`adminPushSubs/${s.id}`, { queue: JSON.stringify(queue) });
    const r = await fetcher(s.endpoint, { method: "POST", headers: { Authorization: await vapidHeader(v, s.endpoint, now.getTime()), TTL: "86400",
      Urgency: mine.some((a) => a.cat === "ops" || a.cat === "money") ? "high" : "normal", "Content-Length": "0" } }).catch(() => null);
    if (r && (r.status === 404 || r.status === 410)) await g.remove(`adminPushSubs/${s.id}`);
    else if (r?.ok) sent += 1;
  }
  return sent;
}

// ── what happened: pure functions over the documents read (unit-tested) ─────────────────────────────────────────────
export type State = {
  msgAt: string; appAt: string; reqs: Record<string, string>; bills: Record<string, string>; pays: string[];
  down: Record<string, number>; runs: Record<string, string>; digest: string; counts: Record<string, number>; countsDay: string;
  prev: Record<string, number>;                              // yesterday's counts, for the morning summary
  players?: Record<string, string>;                          // matches already alerted for players to check (id → start)
};
export const freshState = (now: Date): State => ({ msgAt: now.toISOString(), appAt: now.toISOString(), reqs: {}, bills: {}, pays: [],
  down: {}, runs: {}, digest: istDay(now), counts: {}, countsDay: istDay(now), prev: {} });

const alert = (cat: Category, title: string, body: string, url: string, tag: string, now: Date): Alert =>
  ({ cat, title, body: body.slice(0, 180), url, tag, at: now.toISOString() });

export function fromMessages(rows: Row[], since: string, now: Date): Alert[] {
  return rows.filter((r) => String(r.at || "") > since).map((r) => {
    const plan = r.kind === "api-access" || /plus|business|enterprise|api/i.test(String(r.topic || ""));
    return plan
      ? alert("inbox", "API request", `${r.company || mask(r.email)} · ${String(r.message || "").slice(0, 90)}`, "#/inbox", `msg-${r._id}`, now)
      : alert("inbox", "New message", String(r.topic ? `${r.topic}: ${r.message || ""}` : r.message || "").slice(0, 120), "#/inbox", `msg-${r._id}`, now);
  });
}
export const fromApplications = (rows: Row[], since: string, now: Date): Alert[] =>
  rows.filter((r) => String(r.at || "") > since).map((r) => alert("inbox", "New application", String(r.jobTitle || r.job || "A role"), "#/inbox/applications", `app-${r._id}`, now));

const planName = (p: string) => ({ "api-plus": "API Plus", business: "Business", pro: "Pro" } as Record<string, string>)[p] || p.replace(/-/g, " ");
/** Upgrade requests from the dashboard (users/{uid}/requests): new pending ones. */
export function fromRequests(docs: Doc[], seen: Record<string, string>, emails: Record<string, string>, now: Date): { alerts: Alert[]; seen: Record<string, string> } {
  const next: Record<string, string> = {}, out: Alert[] = [];
  for (const d of docs) {
    const uid = d._path.split("/")[1], k = `${uid}/${d._id}`, status = String(d.status || "pending");
    next[k] = status;
    if (status === "pending" && seen[k] !== "pending")
      out.push(alert("inbox", `${planName(String(d.plan || d._id))} request`,
        `${mask(emails[uid])}${d.volume ? ` · ${d.volume} calls a day` : ""}`, `#/account/${uid}`, `req-${k}`, now));
  }
  return { alerts: out, seen: next };
}

/** Pro subscriptions (users/{uid}/billing/pro): a signature per account, compared with the last one seen. */
export const billSig = (d: Row) => `${d.status || ""}|${Number(d.paidCount || 0)}|${d.cancelAtEnd === true}`;
export function fromBilling(docs: Doc[], seen: Record<string, string>, emails: Record<string, string>, now: Date):
    { alerts: Alert[]; seen: Record<string, string>; counts: Record<string, number> } {
  const next: Record<string, string> = {}, out: Alert[] = [], counts: Record<string, number> = {};
  const first = !Object.keys(seen).length;                  // the first read only learns the current state
  for (const d of docs.filter((x) => x._id === "pro")) {
    const uid = d._path.split("/")[1], sig = billSig(d), prev = seen[uid];
    next[uid] = sig;
    if (first || prev === sig) continue;
    const [pStatus, pPaid, pCancel] = (prev || "||false").split("|");
    const who = mask(emails[uid]), price = d.billing === "yearly" ? PRO_YEARLY : PRO_MONTHLY, plan = d.billing === "yearly" ? "Pro yearly" : "Pro monthly";
    const url = `#/account/${uid}`, tag = `bill-${uid}-${sig}`, paid = Number(d.paidCount || 0);
    if (paid > Number(pPaid || 0)) {
      const kind = paid === 1 ? (pStatus === "trial" ? "Free day → paid" : "New Pro subscription") : "Pro renewed";
      out.push(alert("money", kind, `${who} · ${plan} · ${rupee(price)}`, url, tag, now));
      counts[paid === 1 ? "newPaid" : "renewed"] = (counts[paid === 1 ? "newPaid" : "renewed"] || 0) + 1;
      counts.revenue = (counts.revenue || 0) + price;
    } else if (d.status === "trial" && pStatus !== "trial") {
      out.push(alert("money", "Free day started", `${who} · ${plan} after the free day`, url, tag, now));
      counts.trials = (counts.trials || 0) + 1;
    } else if (["past_due", "halted"].includes(String(d.status)) && pStatus !== d.status) {
      out.push(alert("money", "Payment failed", `${who} · ${plan} · Razorpay will retry`, url, tag, now));
    } else if ((d.cancelAtEnd === true && pCancel !== "true") || (d.status === "cancelled" && pStatus !== "cancelled")) {
      out.push(alert("money", pStatus === "trial" && !paid ? "Free day ended without paying" : "Pro cancelled",
        `${who} · ${plan}${d.cancelReason ? ` · ${d.cancelReason}` : ""}`, url, tag, now));
      counts.cancelled = (counts.cancelled || 0) + 1;
    }
  }
  return { alerts: out, seen: next, counts };
}

/** Uptime: a target counts as down after two failed checks in a row (10 minutes), and recovers on the first good one. */
export function fromUptime(codes: number[], labels: string[], down: Record<string, number>, now: Date): { alerts: Alert[]; down: Record<string, number> } {
  const next: Record<string, number> = {}, out: Alert[] = [];
  codes.forEach((c, i) => {
    const key = labels[i], bad = !(c >= 200 && c < 299), streak = bad ? (down[key] || 0) + 1 : 0;
    next[key] = streak;
    if (streak === 2) out.push(alert("ops", `${key} is down`, c ? `Answering ${c === 299 ? "with the wrong content" : `HTTP ${c}`} for 10 minutes` : "No answer for 10 minutes", "#/ops", `up-${key}`, now));
    if (!bad && (down[key] || 0) >= 2) out.push(alert("ops", `${key} is back`, "Answering normally again", "#/ops", `up-${key}`, now));
  });
  return { alerts: out, down: next };
}

/** Workflows (GitHub Actions): alert on a failed run, and once on the first success after failures. */
export function fromRuns(latest: { label: string; id: string; conclusion: string | null; url: string }[], seen: Record<string, string>, now: Date):
    { alerts: Alert[]; seen: Record<string, string> } {
  const next = { ...seen }, out: Alert[] = [];
  for (const r of latest) {
    if (!r.conclusion) continue;                               // still running
    const prev = seen[r.label] || "", [prevId, prevConc] = prev.split(":");
    next[r.label] = `${r.id}:${r.conclusion}`;
    if (!prev || prevId === r.id) continue;
    if (r.conclusion === "failure") out.push(alert("ops", `${r.label} failed`, "Tap to see the run", r.url, `run-${r.label}`, now));
    else if (r.conclusion === "success" && prevConc === "failure") out.push(alert("ops", `${r.label} recovered`, "The latest run succeeded", r.url, `run-${r.label}`, now));
  }
  return { alerts: out, seen: next };
}

export function digestText(c: Record<string, number>, signups: number, waiting: number, opsOk: boolean): string {
  const bits = [`${signups} new accounts`];
  if (c.newPaid) bits.push(`${c.newPaid} new Pro`);
  if (c.revenue) bits.push(`${rupee(c.revenue)} collected`);
  if (c.trials) bits.push(`${c.trials} free days`);
  if (c.cancelled) bits.push(`${c.cancelled} cancelled`);
  bits.push(waiting ? `${waiting} waiting in the inbox` : "inbox clear");
  bits.push(opsOk ? "all systems OK" : "check Operations");
  return bits.join(" · ");
}

// ── the 5-minute run ────────────────────────────────────────────────────────────────────────────────────────────────
const WATCHED = [["publish-site.yml", "Nightly publish"], ["site-check.yml", "Site check"], ["deploy-worker.yml", "API deploy"]] as const;

export type DetectDeps = {
  g: Google; vapidJwk?: string; codes: number[]; labels: string[]; now: Date;
  gh?: (path: string) => Promise<any>; branch?: string; fetcher?: typeof fetch;
};

/** Read what changed since the last run, turn it into alerts, deliver them. Nothing is read when no phone is subscribed. */
export async function detect(d: DetectDeps): Promise<{ alerts: Alert[]; sent: number }> {
  const { g, now } = d;
  const list = await subs(g);
  if (!list.length) return { alerts: [], sent: 0 };
  const sd = await g.get("adminPush/state").catch(() => null);
  let st: State = sd?.json ? { ...freshState(now), ...JSON.parse(String(sd.json)) } : freshState(now);
  const today = istDay(now);
  if (st.countsDay !== today) { st.prev = st.counts; st.counts = {}; st.countsDay = today; }
  const alerts: Alert[] = [];
  const add = (c: Record<string, number>) => { for (const [k, v] of Object.entries(c)) st.counts[k] = (st.counts[k] || 0) + v; };

  // operations, every run (the uptime check just made)
  const up = fromUptime(d.codes, d.labels, st.down, now); alerts.push(...up.alerts); st.down = up.down;

  // inbox, every run: only documents newer than the last one seen (ordered by time, so no index is needed)
  // a filter and order on the same single field: no composite index, and only new documents are read (a query that
  // finds none costs one read)
  const newer = async (col: string, since: string) => (await g.query("", { from: [{ collectionId: col }],
    where: { fieldFilter: { field: { fieldPath: "at" }, op: "GREATER_THAN", value: { stringValue: since } } },
    orderBy: [{ field: { fieldPath: "at" }, direction: "ASCENDING" }], limit: 10 }).catch(() => [] as Doc[])).filter((r) => String(r.at || "") > since);
  const msgs = await newer("contactMessages", st.msgAt), apps = await newer("applications", st.appAt);
  alerts.push(...fromMessages(msgs, st.msgAt, now), ...fromApplications(apps, st.appAt, now));
  if (msgs.length) st.msgAt = msgs.map((m) => String(m.at)).sort().pop()!;
  if (apps.length) st.appAt = apps.map((m) => String(m.at)).sort().pop()!;
  st.counts.messages = (st.counts.messages || 0) + msgs.length;

  // money, requests and workflows every 15 minutes (whole collections, so not every 5)
  if (now.getUTCMinutes() % 15 < 5) {
    const [bills, reqs] = await Promise.all([g.group("billing").catch(() => null), g.group("requests").catch(() => null)]);
    const uids = new Set<string>();
    const emails: Record<string, string> = {};
    const firstBill = !Object.keys(st.bills).length;
    for (const b of bills || []) if (b._id === "pro" && !firstBill && st.bills[b._path.split("/")[1]] !== billSig(b)) uids.add(b._path.split("/")[1]);
    for (const r of reqs || []) if (String(r.status || "pending") === "pending" && st.reqs[`${r._path.split("/")[1]}/${r._id}`] !== "pending") uids.add(r._path.split("/")[1]);
    for (const uid of [...uids].slice(0, 10)) emails[uid] = String((await g.get(`users/${uid}`).catch(() => null))?.email || "");
    if (bills) { const b = fromBilling(bills, st.bills, emails, now); alerts.push(...b.alerts); st.bills = b.seen; add(b.counts); }
    if (reqs) { const r = fromRequests(reqs, st.reqs, emails, now); alerts.push(...(Object.keys(st.reqs).length ? r.alerts : [])); st.reqs = r.seen; }
    if (d.gh) {
      const latest = await Promise.all(WATCHED.map(async ([file, label]) => {
        const j = await d.gh!(`/actions/workflows/${file}/runs?per_page=1&branch=${encodeURIComponent(d.branch || "")}`).catch(() => null);
        const r = j?.workflow_runs?.[0];
        return r ? { label, id: String(r.id), conclusion: r.status === "completed" ? String(r.conclusion) : null, url: String(r.html_url) } : null;
      }));
      const runs = fromRuns(latest.filter(Boolean) as any, st.runs, now); alerts.push(...runs.alerts); st.runs = runs.seen;
    }
  }

  // players still to check in a match starting within 2 hours: one alert per match (every 15 minutes, one query)
  if (now.getUTCMinutes() % 15 < 5) {
    const due = await dueSoon(g, now, 2).catch(() => []);
    const seen = st.players || {};
    for (const d of due) {
      if (seen[d.match]) continue;
      const n = d.names.length;
      alerts.push(alert("ops", `${n} player${n === 1 ? "" : "s"} to check: ${matchLabel(d.match)}`,
        `${d.names.slice(0, 4).join(", ")}${n > 4 ? ` and ${n - 4} more` : ""}: no sure Cricsheet match yet. Starts in under 2 hours.`,
        // the full console (the phone app has no Players screen); an absolute link opens it from the alert
        `${CONSOLE}/#/players/~${encodeURIComponent(d.match)}`, `players-${d.match}`, now));
      seen[d.match] = d.start;
    }
    const cutoff = new Date(now.getTime() - 86400_000).toISOString();
    st.players = Object.fromEntries(Object.entries(seen).filter(([, s]) => s >= cutoff));
  }

  // the morning summary, once a day from 9 am India time
  if (st.digest !== today && istHour(now) >= 9) {
    const snap = await g.get("adminSnapshot/latest").catch(() => null);
    let signups = 0;
    const yday = new Date(now.getTime() - 86400_000).toISOString().slice(0, 10);
    try { const s = JSON.parse(String(snap?.json || "{}")); signups = Number(((s.series || []) as Row[]).find((x) => x.day === yday)?.signups ?? 0); } catch { /* no snapshot */ }
    const waiting = (await g.latest("contactMessages", 30).catch(() => [] as Doc[])).filter((m) => (m.status || "new") === "new").length;
    const opsOk = !Object.values(st.down).some((v) => v >= 2) && !Object.values(st.runs).some((v) => v.endsWith(":failure"));
    alerts.push(alert("digest", "Yesterday at CricSynthesis", digestText(st.prev || {}, signups, waiting, opsOk), "#/", `digest-${today}`, now));
    st.digest = today;
  }

  const v = alerts.length ? await vapid(g, d.vapidJwk) : null;
  const sent = v ? await deliver(g, v, list, alerts, now, d.fetcher) : 0;
  await g.put("adminPush/state", { json: JSON.stringify(st), at: now.toISOString() });
  return { alerts, sent };
}
