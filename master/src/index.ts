// CricSynthesis admin console (master.cricsynthesis.in), read-only. Static pages from ./public; JSON under /api/*,
// all behind the admin session (src/session.ts). The overview and tables come from a snapshot rebuilt every 6 hours
// by the cron (and on demand with POST /api/refresh), stored in Firestore adminSnapshot/latest so page views cost one
// read; a user's profile is read live. Never writes anything about users.
import { dueSoon, history as playerHistory, matchLabel, players as playerRows } from "./players.ts";
import { daysAgo, profile, snapshot, type Snapshot } from "./data.ts";
import { type Env, project } from "./env.ts";
import { accuracy, register, seriesIndex, seriesPage, analytics, appStats, bing, CLARITY_TTL_MS, clarityFetch, clarityShape, health, meters, search, traffic } from "./external.ts";
import { type AuthUser, Google } from "./gcp.ts";
import { current, seal, setCookie, signIn } from "./session.ts";
import { check, summarize } from "./uptime.ts";
import { ActionError, apply, expire, mailer, notices, validate } from "./actions.ts";
import { gh } from "./external.ts";
import { DEFAULT_PREFS, deliver, detect, getSub, okEndpoint, parsePrefs, pending, subscribe, vapid } from "./push.ts";
import { TARGETS, parse } from "./uptime.ts";

const SECURITY: Record<string, string> = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy": [
    "default-src 'self'", "script-src 'self' https://apis.google.com https://www.gstatic.com",
    "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com",
    "frame-src https://cricsynthesis.firebaseapp.com https://accounts.google.com https://apis.google.com",
    "img-src 'self' data: https://*.googleusercontent.com", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'", "object-src 'none'",
  ].join("; "),
};

const UPTIME_CRON = "*/5 * * * *";    // must match wrangler.toml
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...SECURITY, "Content-Type": "application/json", "Cache-Control": "no-store", ...extra } });
const fail = (status: number, detail: string) => json({ detail }, status);

const google = (env: Env) => {
  if (!env.GOOGLE_SA) throw new Error("GOOGLE_SA isn't set");
  return new Google(env.GOOGLE_SA, project(env));
};

/** Read everything and build the snapshot: a fixed handful of requests whatever the number of accounts (Workers on the free plan may make 50 per call). */
export async function build(env: Env, now = new Date()): Promise<Snapshot> {
  const g = google(env), errors: string[] = [];
  let auth: AuthUser[] | null = null;
  try { auth = await g.users(); } catch (e) {
    errors.push(`Firebase Auth: ${(e as Error).message} — grant the service account the Firebase Authentication Viewer role`);
  }
  let [profiles, keys, requests, billing, activity] = await Promise.all([g.list("users", true), g.group("keys"), g.group("requests"),
                                                                g.group("billing").catch(() => []), g.group("activity").catch(() => [])]);
  // console assignments past their end date go back to Free, then the tables are read again
  const ended = await expire(g, billing, now).catch(() => [] as string[]);
  if (ended.length) [keys, billing] = await Promise.all([g.group("keys"), g.group("billing").catch(() => [])]);
  // reminders before a given subscription ends, and "Pro has ended" (each once)
  await notices(g, billing, mailer(g, env.RESEND_API_KEY), now).catch((e) => errors.push(`emails: ${(e as Error).message}`));
  const uids = new Set<string>([...(auth || []).map((a) => a.uid), ...profiles.map((p) => p._id),
                                ...keys.map((k) => k._path.split("/")[1]), ...requests.map((r) => r._path.split("/")[1])]);
  // every account's usage in one request (Cloudflare's free plan allows 50 subrequests per call, so never one per user)
  const from = daysAgo(89, now), usage: Record<string, any[]> = {};   // 90 days: the console's 7 / 30 / 90-day ranges
  try {
    for (const d of await g.group("usage")) {
      const uid = d._path.split("/")[1];
      if (d._path.startsWith("users/") && uid && d._id >= from) (usage[uid] ||= []).push(d);
    }
  } catch (e) { errors.push(`usage: ${(e as Error).message}`); }
  return { ...snapshot({ now, auth, profiles, keys, requests, usage, billing, activity }), errors };
}

async function refresh(env: Env): Promise<Snapshot> {
  const s = await build(env);
  const text = JSON.stringify(s);
  if (text.length < 900_000) await google(env).put("adminSnapshot/latest", { json: text, built: s.built });
  return s;
}

/** Payment problems (paymentEvents/{uid}_{day}) are kept 12 months (privacy policy, Retention): up to 20 older docs a run. */
export async function prunePayments(env: Env, now = new Date()) {
  const g = google(env), cutoff = new Date(now.getTime() - 365 * 86400_000).toISOString().slice(0, 10);
  const old = await g.query("", { from: [{ collectionId: "paymentEvents" }], limit: 20,
    where: { fieldFilter: { field: { fieldPath: "day" }, op: "LESS_THAN", value: { stringValue: cutoff } } } }).catch(() => []);
  for (const d of old) await g.remove(`paymentEvents/${d._id}`).catch(() => {});
  return old.length;
}

let snapStale = false;                  // an action changed data: the next snapshot read rebuilds it
async function latest(env: Env): Promise<Snapshot> {
  if (snapStale) { snapStale = false; return refresh(env); }
  const d = await google(env).get("adminSnapshot/latest").catch(() => null);
  if (d?.json) {
    const s = JSON.parse(d.json) as Snapshot;
    if (Date.now() - Date.parse(s.built) < 7 * 3600_000) return s;      // the cron runs every 6 hours
  }
  return refresh(env);
}

async function cached<T>(key: string, ttl: number, f: () => Promise<T>): Promise<T> {
  const c = (globalThis as any).caches?.default as Cache | undefined;
  const req = new Request(`https://master.internal/${key}`);
  const hit = c ? await c.match(req) : undefined;
  if (hit) return hit.json() as Promise<T>;
  const v = await f();
  if (c) await c.put(req, new Response(JSON.stringify(v), { headers: { "Cache-Control": `max-age=${ttl}` } }));
  return v;
}

/** Clarity's export allows 10 calls a day, so the last answer is kept in Firestore (adminCache/clarity) for 6 hours. */
async function clarity(env: Env) {
  if (!env.CLARITY_TOKEN) return { errors: ["Clarity isn't connected yet (add the CLARITY_TOKEN secret and redeploy)"] };
  const g = google(env);
  const doc = await g.get("adminCache/clarity").catch(() => null);
  if (doc?.json && Date.now() - Date.parse(doc.built) < CLARITY_TTL_MS) return JSON.parse(doc.json);
  const errors: string[] = [];
  const [overall, byUrl] = await Promise.all([
    clarityFetch(env).catch((e) => { errors.push(String(e.message)); return null; }),
    clarityFetch(env, "&dimension1=URL").catch((e) => { errors.push(String(e.message)); return null; })]);
  if (!overall && doc?.json) return { ...JSON.parse(doc.json), errors: [...errors, "Showing the last saved copy"] };
  const out = { built: new Date().toISOString(), project: "zeyhpmwp0b", ...clarityShape(overall, byUrl), errors };
  if (overall) await g.put("adminCache/clarity", { json: JSON.stringify(out), built: out.built }).catch(() => {});
  return out;
}

async function api(req: Request, env: Env, path: string, url: URL): Promise<Response> {
  if (path === "/api/session") {
    if (req.method === "POST") {
      if (req.headers.get("Origin") !== url.origin) return fail(403, "Bad origin");
      const body: any = await req.json().catch(() => ({}));
      try {
        const s = await signIn(env, String(body.idToken || ""));
        await google(env).put(`adminLog/${Date.now()}-signin`, { at: new Date().toISOString(), email: s.email, what: "signin",
          ip: req.headers.get("CF-Connecting-IP") || "", country: req.headers.get("CF-IPCountry") || "" }).catch(() => {});
        return json({ email: s.email, exp: s.exp }, 200, { "Set-Cookie": setCookie(await seal(env, s)) });
      } catch (e) { return fail(403, (e as Error).message); }
    }
    if (req.method === "DELETE") return json({ ok: true }, 200, { "Set-Cookie": setCookie("", 0) });
  }
  // a phone's service worker collecting its alerts: the subscription's own token, no session (it may have expired)
  if (req.method === "GET" && path === "/api/push/pending") {
    const list = await pending(google(env), url.searchParams.get("id") || "", url.searchParams.get("token") || "");
    return list ? json({ alerts: list }) : fail(403, "Unknown phone");
  }
  const s = await current(env, req);
  if (!s) return fail(401, "Sign in");
  if (path.startsWith("/api/push/")) return push(req, env, path, url, s.email);
  if (path === "/api/session") return json({ email: s.email, exp: s.exp });
  if (req.method === "POST" && path === "/api/refresh") {
    if (req.headers.get("Origin") !== url.origin) return fail(403, "Bad origin");
    return json(await refresh(env));
  }
  if (req.method === "POST" && path === "/api/action") {
    if (req.headers.get("Origin") !== url.origin) return fail(403, "Bad origin");
    try {
      const a = validate((await req.json().catch(() => null)) as Record<string, unknown>);
      if (a.type === "player.fix") {          // the ID must be a Cricsheet player we know (a text search, no parse)
        const r = await register(env);
        if (r.ok && !(await r.text()).includes(`"${a.cricsheet}":`)) return fail(422, "No Cricsheet player has that ID");
      }
      const g = google(env);
      const r = await apply(g, s.email, a, new Date(), mailer(g, env.RESEND_API_KEY));
      snapStale = true;
      return json({ ok: true, ...r });
    } catch (e) {
      if (e instanceof ActionError) return fail(e.status, e.message);
      throw e;
    }
  }
  if (req.method !== "GET") return fail(405, "Method not allowed");
  switch (path) {
    case "/api/snapshot": return json(await latest(env));
    case "/api/user": {
      const uid = url.searchParams.get("uid") || "";
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) return fail(422, "Bad uid");
      const g = google(env), now = new Date();
      const [a, prof, keys, requests, usage, billing, admin, act] = await Promise.all([
        g.user(uid).catch(() => null), g.get(`users/${uid}`), g.list(`users/${uid}/keys`), g.list(`users/${uid}/requests`), g.usage(uid, daysAgo(89, now)),
        g.get(`users/${uid}/billing/pro`).catch(() => null), g.get(`users/${uid}/billing/admin`).catch(() => null),
        g.get(`users/${uid}/activity/recent`).catch(() => null)]);
      if (!a && !prof && !keys.length && !usage.length) return fail(404, "This account was deleted");
      return json(profile(uid, a, prof, keys, requests, usage, now, billing, admin, act));
    }
    case "/api/traffic": return json(await cached("traffic", 600, () => traffic(env)));
    case "/api/health": return json(await cached("health", 300, () => health(env)));
    case "/api/product": return json(await cached("product", 900, () => analytics(env, google(env))));
    case "/api/app": return json(await cached("app", 900, () => appStats(env, google(env))));
    case "/api/log": {
      const rows = await google(env).latest("adminLog", 200);
      return json({ entries: rows.map((r) => ({ id: r._id, at: r.at, email: r.email, what: r.what, uid: r.uid || null, done: r.done || null,
        detail: (() => { try { return JSON.parse(r.detail || "{}"); } catch { return {}; } })(), ip: r.ip || null, country: r.country || null })) });
    }
    case "/api/payments": {                                  // Pro payments: failures and attempts by website or app
      const g = google(env);
      const [days, billing] = await Promise.all([g.list("paymentEvents").catch(() => []), g.group("billing").catch(() => [])]);
      const since = new Date(Date.now() - 60 * 86400_000).toISOString().slice(0, 10);
      const events = days.filter((d) => String(d.day || "") >= since)
        .flatMap((d) => (Array.isArray(d.events) ? d.events : []).map((e: Record<string, unknown>) => ({ uid: d.uid, ...e })));
      const subs = billing.filter((b) => b._id === "pro").map((b) => ({ uid: String(b._path).split("/")[1], status: b.status || null,
        source: b.source || "unknown", billing: b.billing || null, proUntil: b.proUntil || null, updated: b.updated || null,
        trialUsed: b.trialUsed === true, cancelAtEnd: b.cancelAtEnd === true, paidCount: Number(b.paidCount || 0),
        cancelReason: b.cancelReason || null, cancelNote: b.cancelNote || null, cancelledAt: b.cancelledAt || null,
        pausedByUs: b.pausedByUs === true, resumeOn: b.resumeOn || null }));
      return json({ events, subs });
    }
    case "/api/messages": {
      const rows = await google(env).latest("contactMessages", 300);
      return json({ messages: rows.map((r) => ({ id: r._id, at: r.at, name: r.name, email: r.email, topic: r.topic, company: r.company || null,
        message: r.message, status: r.status || "new", read: r.read === true, statusBy: r.statusBy || null, statusAt: r.statusAt || null,
        country: r.country || null, uid: r.uid || null, page: r.page || null })) });
    }
    case "/api/applications": {
      const rows = await google(env).latest("applications", 300);
      return json({ applications: rows.map((r) => ({ id: r._id, at: r.at, job: r.job, jobTitle: r.jobTitle, name: r.name, email: r.email,
        phone: r.phone, city: r.city, gender: r.gender || null, experience: r.experience, notice: r.notice, employer: r.employer || null,
        designation: r.designation || null, qualification: r.qualification, portfolio: r.portfolio, linkedin: r.linkedin || null,
        tools: r.tools || null, heard: r.heard || null, notes: r.notes || null, status: r.status || "new", read: r.read === true,
        statusBy: r.statusBy || null, statusAt: r.statusAt || null, note: r.note || null, country: r.country || null,
        // applications sent before the API stored maps keep the resume details as a string: the chunks are still there
        resume: r.resume ? (typeof r.resume === "object" ? { name: r.resume.name, type: r.resume.type, bytes: r.resume.bytes } : { name: null, type: null, bytes: null })
          : null, stored: r.stored !== false })) });
    }
    case "/api/application-resume": {
      const id = url.searchParams.get("id") || "";
      if (!/^[A-Za-z0-9]{1,40}$/.test(id)) return fail(422, "Bad application");
      const g = google(env);
      const ap = await g.get(`applications/${id}`);
      if (!ap) return fail(404, "No such application");
      const meta = (typeof ap.resume === "object" && ap.resume ? ap.resume : {}) as Record<string, any>;
      const parts = meta.chunks
        ? await Promise.all(Array.from({ length: Math.min(Number(meta.chunks), 12) }, (_, n) => g.get(`applications/${id}/resume/${n}`)))
        : (await g.list(`applications/${id}/resume`)).sort((a, b) => Number(a.n) - Number(b.n));   // older applications: find the chunks
      if (!parts.length) return fail(404, "No resume stored for this application");
      if (parts.some((p) => !p)) return fail(404, "The resume is incomplete");
      const data = parts.map((p) => String(p!.data)).join("");
      const sniffed = data.startsWith("JVBER") ? ["application/pdf", "pdf"] : data.startsWith("0M8R4") ? ["application/msword", "doc"]
        : data.startsWith("UEsDB") ? ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"] : ["application/octet-stream", "bin"];
      meta.type ||= sniffed[0];
      meta.name ||= `${String(ap.name || "resume").trim().replace(/\s+/g, "-")}-resume.${sniffed[1]}`;
      const bin = atob(data);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const type = ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"].includes(meta.type)
        ? meta.type : "application/octet-stream";
      const name = String(meta.name || "resume").replace(/[^\w .()-]+/g, "_");
      return new Response(bytes, { headers: { ...SECURITY, "Content-Type": type, "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="${name}"` } });
    }
    case "/api/meters": return json(await cached("meters", 600, () => meters(env, google(env))));
    case "/api/uptime": return json(await cached("uptime", 240, async () => {
      const g = google(env), now = new Date();
      const days = await Promise.all(Array.from({ length: 7 }, (_, i) => daysAgo(6 - i, now)).map(async (day) =>
        ({ day, checks: ((await g.get(`adminUptime/${day}`).catch(() => null))?.checks as string[]) || [] })));
      return { built: now.toISOString(), ...summarize(days, now) };
    }));
    case "/api/bing": return json(await cached("bing", 3 * 3600, () => bing(env)));
    case "/api/search": return json(await cached("search", 3 * 3600, () => search(env, google(env))));
    case "/api/ux": return json(await clarity(env));
    case "/api/accuracy": return json(await cached("accuracy", 1800, () => accuracy(env)));
    case "/api/players": {                                   // the Players screen: one filter at a time
      const q = url.searchParams;
      const f = { match: q.get("match") || undefined, series: q.get("series") || undefined, status: q.get("status") || undefined,
                  q: q.get("q") || undefined };
      const rows = await playerRows(google(env), f);
      return json({ players: rows.map((r) => ({ ...r, nextLabel: r.nextMatch ? matchLabel(r.nextMatch) : null,
        seen: (r.matches as string[]).slice(-3).reverse().map(matchLabel) })) });
    }
    case "/api/players/history": return json({ history: await playerHistory(google(env), url.searchParams.get("key") || "") });
    case "/api/players/series": {                            // a series' matches, for the match picker
      const p = await seriesPage(env, url.searchParams.get("id") || "").catch(() => null);
      const t = (p?.titles || {}) as Record<string, any>;
      return json({ matches: Object.entries(t).map(([id, m]) => ({ id, title: m.title || matchLabel(id), date: m.date, time: m.start_time }))
        .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)) });
    }
    case "/api/players/register": {
      const r = await register(env);
      return new Response(r.body, { status: r.status, headers: { "Content-Type": "application/json", "Cache-Control": "private, max-age=3600" } });
    }
    case "/api/players/due": return json({ due: await dueSoon(google(env), new Date(), 24) });
    case "/api/series": {                                    // the site's series and the corrections waiting to publish
      const [idx, fixes] = await Promise.all([seriesIndex(env).catch(() => ({ series: [], redirects: {} })), google(env).list("seriesFix")]);
      return json({ ...idx, fixes: fixes.map((f) => ({ id: f._id, name: f.name || null, mergedInto: f.mergedInto || null, by: f.by || null, at: f.at || null })) });
    }
  }
  return fail(404, "Not found");
}

/** The console app's phone alerts (push.ts): the public key, subscribing, preferences and a test alert. */
async function push(req: Request, env: Env, path: string, url: URL, email: string): Promise<Response> {
  const g = google(env);
  if (req.method === "GET" && path === "/api/push/key") return json({ key: (await vapid(g, env.VAPID_PRIVATE_JWK)).pub, prefs: DEFAULT_PREFS });
  if (req.method !== "POST") return fail(405, "Method not allowed");
  if (req.headers.get("Origin") !== url.origin) return fail(403, "Bad origin");
  const body: any = await req.json().catch(() => ({}));
  if (path === "/api/push/subscribe") {
    if (!okEndpoint(body.endpoint)) return fail(422, "That push service isn't supported");
    const r = await subscribe(g, email, String(body.endpoint), parsePrefs(body.prefs));
    await g.put(`adminLog/${Date.now()}-push`, { at: new Date().toISOString(), email, what: "push.subscribe" }).catch(() => {});
    return json(r);
  }
  const sub = await getSub(g, String(body.id || ""));
  if (!sub) return fail(404, "This phone isn't subscribed");
  if (path === "/api/push/prefs") { await g.patch(`adminPushSubs/${sub.id}`, { prefs: JSON.stringify(parsePrefs(body.prefs)) }); return json({ ok: true }); }
  if (path === "/api/push/unsubscribe") { await g.remove(`adminPushSubs/${sub.id}`); return json({ ok: true }); }
  if (path === "/api/push/test") {
    const sent = await deliver(g, await vapid(g, env.VAPID_PRIVATE_JWK), [{ ...sub, prefs: { ...sub.prefs, quiet: false } }],
      [{ cat: "ops", title: "Alerts are on", body: "This is how CricSynthesis Console alerts look on this phone.", url: "#/settings", tag: "test", at: new Date().toISOString() }]);
    return sent ? json({ ok: true }) : fail(502, "The push service didn't accept the alert");
  }
  return fail(404, "Not found");
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (path.startsWith("/api/") || path === "/api") {
      try { return await api(req, env, path, url); }
      catch (e) { console.error(e); return fail(500, String((e as Error).message || e).slice(0, 300)); }
    }
    if (req.method !== "GET" && req.method !== "HEAD") return fail(405, "Method not allowed");
    // Digital Asset Links: proves this site belongs to the console's Android app (console-android/, a Trusted Web
    // Activity), so Chrome opens it full screen with no address bar. TWA_SHA256 = the signing key's fingerprint(s).
    if (path === "/.well-known/assetlinks.json") {
      const prints = (env.TWA_SHA256 || "").split(/[,\s]+/).map((x) => x.trim().toUpperCase()).filter((x) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(x));
      return new Response(JSON.stringify(prints.length ? [{ relation: ["delegate_permission/common.handle_all_urls"],
        target: { namespace: "android_app", package_name: "in.cricsynthesis.console", sha256_cert_fingerprints: prints } }] : []),
        { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" } });
    }
    const r = await env.ASSETS.fetch(req);
    const h = new Headers(r.headers);
    for (const [k, v] of Object.entries(SECURITY)) h.set(k, v);
    if ((h.get("Content-Type") || "").includes("text/html")) h.set("Cache-Control", "no-store");
    return new Response(r.body, { status: r.status, headers: h });
  },
  async scheduled(c: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    if (c.cron === UPTIME_CRON) {
      const now = new Date(c.scheduledTime);
      ctx.waitUntil(check(now).then(async (line) => {
        await google(env).append(`adminUptime/${now.toISOString().slice(0, 10)}`, "checks", [line]);
        // phone alerts (push.ts): uptime from this check, plus the inbox, money and workflows
        const codes = parse("", line)?.res.map((r) => r.code) || [];
        await detect({ g: google(env), vapidJwk: env.VAPID_PRIVATE_JWK, codes, labels: TARGETS.map((t) => t.label), now,
                       gh: env.GH_TOKEN ? (p) => gh(env, p) : undefined, branch: env.GH_BRANCH || "claude/cricsynthesis-platform" })
          .catch((e) => console.error("alerts", e));
      }));
      return;
    }
    ctx.waitUntil(refresh(env).then(() => prunePayments(env, new Date(c.scheduledTime))).then(() => undefined));
  },
} satisfies ExportedHandler<Env>;
