// CricSynthesis Console as a phone app (master.cricsynthesis.in/m/): an installable web app over the same /api as the
// console, behind the same admin session. Five tabs (Home, Revenue, Accounts, Inbox, More); More holds every other page of
// the web console (users, keys, usage, payments, growth, health, accuracy, audit log) and Settings, where phone alerts are switched on (push.ts on the Worker; public/m/sw.js shows them).
import { initializeApp } from "@firebase/app";
import { browserPopupRedirectResolver, GoogleAuthProvider, inMemoryPersistence, initializeAuth, signInWithPopup, signOut } from "@firebase/auth";
import { ago, day, esc, n, pct } from "../util.ts";
import { PRO } from "../../../app/lib/pro.ts";
import { API_PLUS } from "../../../app/lib/plans.ts";

type Row = Record<string, any>;
const CONFIG = {   // the site's public Firebase web config (app/lib/firebase.ts)
  apiKey: "AIzaSyCS3d9wd0kfNrQ5vZqXx1agjTqwCHKtLcU", authDomain: "cricsynthesis.firebaseapp.com", projectId: "cricsynthesis",
  appId: "1:738796128383:web:805a11670433963e73d74a",
};
const DAY = 86400_000;
const MARK = `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="4" aria-hidden="true"><path d="M4 15L13 24L4 33" stroke-linecap="square"/><path d="M22 15V40M30 15V40M38 15V40M20 11H29M31 11H40"/></svg>`;
const LOCKUP = `<span class="brand">${MARK}<span>Cric<b>Synthesis</b></span></span>`;
const ic = (d: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  home: ic('<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'),
  revenue: ic('<path d="M7 4h10M7 9h10M7 4c6 0 6 9 0 9l8 7"/>'),
  accounts: ic('<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6"/><path d="M16 4a4 4 0 0 1 0 8M19 15c2 1 3 3 3 6"/>'),
  inbox: ic('<path d="M3 13l3-8h12l3 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M3 13h5l1 3h6l1-3h5"/>'),
  more: ic('<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>'),
  bell: ic('<path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10 21h4"/>'),
  back: ic('<path d="M15 5l-7 7 7 7"/>'),
  search: ic('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>'),
};

// ── data ────────────────────────────────────────────────────────────────────────────────────────────────────────────
class SignedOut extends Error {}
async function api(path: string, init?: RequestInit): Promise<any> {
  const r = await fetch(path, { credentials: "same-origin", ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  if (r.status === 401) throw new SignedOut();
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.detail || `Error ${r.status}`);
  return j;
}
const post = (path: string, body: unknown) => api(path, { method: "POST", body: JSON.stringify(body) });
let snap: Promise<Row> | null = null;
const snapshot = (fresh = false) => (snap && !fresh ? snap : (snap = api("/api/snapshot")));
const monthly = (u: Row) => (u.tier === "api-plus" ? API_PLUS.monthly : u.tier === "pro" ? (u.billing === "yearly" ? PRO.yearly / 12 : PRO.monthly) : 0);
const rupee = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const at = (iso: string | null | undefined) => (iso ? Date.parse(iso) : 0);
let range = (() => { try { return Number(localStorage.getItem("cs-m-range")) || 30; } catch { return 30; } })();

// ── layout ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const app = () => document.getElementById("app")!;
const TABS: [string, string, keyof typeof I][] = [["#/", "Home", "home"], ["#/revenue", "Revenue", "revenue"], ["#/accounts", "Accounts", "accounts"],
                                                  ["#/inbox", "Inbox", "inbox"], ["#/more", "More", "more"]];
let inboxCount = 0;
const tabbar = (on: string) => `<nav class="tab">${TABS.map(([h, l, k]) => `<a href="${h}" class="${h === on ? "on" : ""}">${I[k]}<span>${l}</span>${k === "inbox" && inboxCount ? `<em>${inboxCount}</em>` : ""}</a>`).join("")}</nav>`;
const top = () => `<header class="top">${LOCKUP}<a class="ic" href="#/settings" aria-label="Settings and alerts">${I.bell}</a></header>`;
const backTop = (title: string, href: string) => `<header class="top"><a class="ic" href="${href}" aria-label="Back">${I.back}</a><span class="tt">${esc(title)}</span><span class="ic ghost"></span></header>`;
const page = (tab: string, title: string, sub: string, body: string, head = top()) =>
  `${head}<div class="ttl"><h1>${esc(title)}</h1>${sub ? `<p>${sub}</p>` : ""}</div><main class="body">${body}</main>${tabbar(tab)}`;
const card = (inner: string, cls = "") => `<section class="card ${cls}">${inner}</section>`;
const kpi = (k: string, v: string, d = "") => card(`<div class="k">${esc(k)}</div><div class="v">${v}</div>${d ? `<div class="d">${d}</div>` : ""}`);
const pill = (t: string, cls = "") => `<span class="pill ${cls}">${esc(t)}</span>`;
const empty = (t: string) => `<p class="empty">${esc(t)}</p>`;
const delta = (cur: number, prev: number | null, money = false) => {
  if (prev == null) return "";
  const d = cur - prev;
  if (!d) return `<span class="flat">no change</span>`;
  const txt = money ? rupee(Math.abs(d)) : prev >= 10 ? pct(Math.abs(d) / prev) : n(Math.abs(d));
  return `<span class="${d > 0 ? "up" : "dn"}">${d > 0 ? "▲" : "▼"} ${txt}</span>`;
};
function spark(pts: number[], h = 56): string {
  if (pts.length < 2) return "";
  const w = 320, mx = Math.max(...pts, 1), mn = Math.min(...pts);
  const xy = pts.map((p, i) => [i * w / (pts.length - 1), h - 4 - ((p - mn) / (mx - mn || 1)) * (h - 10)]);
  const d = xy.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><path d="${d} L${w} ${h} L0 ${h}Z" class="fill"/><path d="${d}" class="line"/></svg>`;
}
function bars(pts: number[], h = 90): string {
  const w = 320, mx = Math.max(...pts, 1), bw = w / Math.max(pts.length, 1);
  return `<svg class="bars" viewBox="0 0 ${w} ${h}">${pts.map((p, i) => `<rect x="${(i * bw + 1.5).toFixed(1)}" y="${(h - (p / mx) * (h - 4)).toFixed(1)}" width="${Math.max(bw - 3, 1).toFixed(1)}" height="${((p / mx) * (h - 4)).toFixed(1)}" rx="2" class="${i === pts.length - 1 ? "now" : ""}"/>`).join("")}</svg>`;
}
const av = (e: string) => `<span class="av">${esc((e || "?")[0].toUpperCase())}</span>`;
const planPill = (u: Row) => u.tier === "api-plus" ? pill("API Plus") : u.tier === "business" ? pill("Business")
  : u.tier === "pro" ? (u.tag === "trial" ? pill("Pro · free day", "warn") : u.paid ? pill("Pro", "good") : pill("Pro · given")) : pill("Free", "free");
const planName = (p: string) => ({ "api-plus": "API Plus", "api-pro": "API Plus", "api-business": "Business API", business: "Business", pro: "Pro" } as Row)[p] || String(p).replace(/-/g, " ");
const where = (u: Row) => ({ both: "App and web", app: "App", web: "Web" } as Row)[u.activeOn] || (Number(u.calls30) ? "API" : "");

// ── screens ─────────────────────────────────────────────────────────────────────────────────────────────────────────
async function home() {
  const [s, msgs, apps] = await Promise.all([snapshot(true), api("/api/messages").catch(() => null), api("/api/applications").catch(() => null)]);
  const U = s.users as Row[], D = range, now = Date.now(), from = now - D * DAY, fromPrev = now - 2 * D * DAY;
  const ser = (s.series || []) as Row[], cur = ser.slice(-D), prev = ser.length >= 2 * D ? ser.slice(-2 * D, -D) : null;
  const sum = (rows: Row[], k: string) => rows.reduce((t, r) => t + Number(r[k] || 0), 0);
  const paying = U.filter((u) => u.paid), mrr = paying.reduce((t, u) => t + monthly(u), 0);
  const newCur = U.filter((u) => at(u.created) >= from).length, newPrev = U.filter((u) => at(u.created) >= fromPrev && at(u.created) < from).length;
  const active = U.filter((u) => at(u.lastSeen) >= from).length;
  const calls = sum(cur, "calls"), callsPrev = prev ? sum(prev, "calls") : null;
  const trial = Number(s.totals?.plans?.tags?.trial || 0);
  const newMsgs = ((msgs?.messages || []) as Row[]).filter((m) => m.status === "new");
  const openApps = ((apps?.applications || []) as Row[]).filter((a) => ["new", "reviewing"].includes(a.status));
  const reqs = ((s.requests || []) as Row[]).filter((r) => r.status === "pending");
  inboxCount = newMsgs.length + openApps.length + reqs.length;
  const needs: string[] = [
    ...reqs.slice(0, 2).map((r) => row(`<span class="st warn"></span>`, `${esc(planName(r.plan))} request`, `${esc(r.email || "an account")} · ${ago(r.created)}`, pill("Review", "warn"), `#/account/${r.uid}`)),
    ...(newMsgs.length ? [row(`<span class="st info"></span>`, `${newMsgs.length} new ${newMsgs.length === 1 ? "message" : "messages"}`, esc(newMsgs[0].topic || "Contact form"), pill("Open"), "#/inbox")] : []),
    ...(openApps.length ? [row(`<span class="st info"></span>`, `${openApps.length} ${openApps.length === 1 ? "application" : "applications"} to review`, esc(openApps[0].jobTitle || ""), pill("Open"), "#/inbox/applications")] : []),
    ...(Number(s.totals?.nearLimit || 0) ? [row(`<span class="st bad"></span>`, `${s.totals.nearLimit} near today's API limit`, "Accounts close to their daily cap", "", "#/accounts")] : []),
  ];
  const hour = new Date().getHours();
  app().innerHTML = page("#/", hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening",
    `${new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" })} · ${needs.length ? `${needs.length} ${needs.length === 1 ? "thing needs" : "things need"} you` : "nothing waiting"}`, `
    <div class="seg" role="tablist">${[7, 30, 90].map((d) => `<button data-range="${d}" class="${d === D ? "on" : ""}">${d} days</button>`).join("")}</div>
    ${card(`<div class="k">MRR</div><div class="v big">${rupee(mrr)}</div><div class="d">${n(paying.length)} paying${trial ? ` · ${n(trial)} on the free day` : ""}</div>${spark(cur.map((r) => Number(r.signups || 0)))}<div class="d">New accounts per day</div>`)}
    <div class="g2">${kpi("New accounts", n(newCur), delta(newCur, newPrev))}${kpi("Active", n(active), `of ${n(U.length)}`)}
      ${kpi("API calls", calls >= 10000 ? `${(calls / 1000).toFixed(1)}k` : n(calls), delta(calls, callsPrev))}${kpi("Paying", n(paying.length), rupee(mrr) + " a month")}</div>
    ${card(`<div class="h"><span class="k">Needs you</span><a href="#/inbox">Inbox</a></div>${needs.length ? needs.join("") : empty("Nothing waiting. Inbox is clear.")}`)}
    <p class="foot">Data from ${ago(s.built)} · <button class="link" data-refresh>Refresh</button></p>`);
}
const row = (lead: string, title: string, sub: string, right: string, href = "") =>
  `<${href ? `a href="${href}"` : "div"} class="row">${lead}<span class="t"><b>${title}</b>${sub ? `<small>${sub}</small>` : ""}</span>${right ? `<span class="r">${right}</span>` : ""}</${href ? "a" : "div"}>`;

async function revenue() {
  const [s, p] = await Promise.all([snapshot(), api("/api/payments").catch(() => ({ events: [], subs: [] }))]);
  const U = s.users as Row[], paying = U.filter((u) => u.paid), mrr = paying.reduce((t, u) => t + monthly(u), 0);
  const subs = (p.subs || []) as Row[], ev = (p.events || []) as Row[], from30 = new Date(Date.now() - 30 * DAY).toISOString();
  const parts: [string, number, string][] = [
    ["Pro monthly", paying.filter((u) => u.tier === "pro" && u.billing !== "yearly").reduce((t, u) => t + monthly(u), 0), "a"],
    ["Pro yearly", paying.filter((u) => u.tier === "pro" && u.billing === "yearly").reduce((t, u) => t + monthly(u), 0), "b"],
    ["API Plus", paying.filter((u) => u.tier === "api-plus").reduce((t, u) => t + monthly(u), 0), "c"]];
  const tot = parts.reduce((t, x) => t + x[1], 0) || 1;
  const trials = subs.filter((x) => x.trialUsed), converted = trials.filter((x) => Number(x.paidCount) > 0);
  const failed = ev.filter((e) => String(e.at || "") >= from30 && ["failed", "renewal failed", "halted"].includes(e.kind));
  const cancelled = subs.filter((x) => x.cancelAtEnd || x.status === "cancelled");
  const email = new Map(U.map((u) => [u.uid, u.email]));
  const latest = subs.filter((x) => Number(x.paidCount) > 0).sort((a, b) => String(b.updated).localeCompare(String(a.updated))).slice(0, 6);
  // MRR by month of joining, from today's paying accounts (a guide to growth, not booked revenue)
  const months: number[] = [];
  for (let i = 11; i >= 0; i--) {
    const end = new Date(); end.setMonth(end.getMonth() - i + 1, 1); end.setHours(0, 0, 0, 0);
    months.push(paying.filter((u) => at(u.created) < end.getTime()).reduce((t, u) => t + monthly(u), 0));
  }
  app().innerHTML = page("#/revenue", "Revenue", "Monthly recurring, from active subscriptions", `
    ${card(`<div class="k">MRR</div><div class="v big">${rupee(mrr)}</div><div class="d">Yearly plans count as a twelfth a month</div>${bars(months)}<div class="axis"><span>12 months ago</span><span>Now</span></div><div class="d">Today's paying accounts by when they joined</div>`)}
    ${card(`<div class="k">Plan split</div><div class="split">${parts.map(([, v, c]) => `<span class="${c}" style="width:${(v / tot) * 100}%"></span>`).join("")}</div>
      <div class="lg">${parts.map(([l, v, c]) => `<span><i class="${c}"></i>${l} ${pct(v / tot)}</span>`).join("")}</div>`)}
    <div class="g2">${kpi("Free day → paid", trials.length ? pct(converted.length / trials.length) : "–", `${n(converted.length)} of ${n(trials.length)}`)}
      ${kpi("Failed payments", n(failed.length), "last 30 days")}${kpi("Cancelling", n(cancelled.length), "ending or ended")}${kpi("Paying", n(paying.length), `${n(subs.filter((x) => x.status === "trial").length)} on the free day`)}</div>
    ${card(`<div class="h"><span class="k">Latest paid</span></div>${latest.length ? latest.map((x) => row(av(String(email.get(x.uid) || "?")), esc(email.get(x.uid) || "Account"),
      `${x.billing === "yearly" ? "Pro yearly" : "Pro monthly"} · ${ago(x.updated)}`, rupee(x.billing === "yearly" ? PRO.yearly : PRO.monthly), `#/account/${x.uid}`)).join("") : empty("No payments yet.")}`)}`);
}

// ── shared bits for the full console pages ──────────────────────────────────────────────────────────────────────────
const TIER_NAMES: Record<string, string> = { free: "CricSynthesis Free", pro: "CricSynthesis Pro", "api-plus": "API Plus", business: "Business API" };
const TAG_NAMES: Record<string, string> = { paid: "Paid", trial: "Free day", assigned: "Assigned" };
const DEVICE: Record<string, string> = { android: "Android phone", ios: "iPhone", tablet: "Tablet", desktop: "Computer", unknown: "Unknown device" };
const ON: Record<string, string> = { web: "Website", app: "App", both: "Website + app" };
const REGION = (() => { try { return new Intl.DisplayNames(["en"], { type: "region" }); } catch { return null; } })();
const countryName = (c: string | null | undefined) => { if (!c) return ""; if (c === "T1") return "Tor network"; try { return REGION?.of(c) || c; } catch { return c; } };
const placeText = (p: Row | null | undefined, full = false) => !p ? "–" : [p.city, full ? p.region : null, countryName(p.country)].filter(Boolean).join(", ") || "–";
const epName = (ep: string) => (ep.startsWith("mcp_") ? `MCP · ${ep.slice(4)}` : ep.replace(/^post_/, "POST ").replace(/_/g, " / "));
const slotName = (s: string) => (s === "mcp" ? "MCP connector" : s === "all" ? "All keys" : s);
const keyPlan = (p: string) => (p === "pro" ? "Plus" : p ? p[0].toUpperCase() + p.slice(1) : "–");
const sumOf = (rows: Row[] | undefined, k: string, from = 0, to?: number) => (rows || []).slice(from, to).reduce((s, r) => s + Number(r[k] || 0), 0);
const ratio = (a: number, b: number) => (b ? a / b : null);
const dur = (secs: number | null | undefined) => (secs == null ? "–" : secs < 60 ? `${Math.round(secs)} s` : `${Math.floor(secs / 60)} m ${String(Math.round(secs % 60)).padStart(2, "0")} s`);
const bytes = (b: number | null | undefined) => (b == null ? "–" : b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(0)} MB` : `${Math.round(b / 1e3)} KB`);
const path0 = (u: string) => String(u || "").replace(/^https?:\/\/[^/]+/, "") || "/";
const waited = (iso: string | null) => (iso ? Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / DAY)) : 0);
const waitedText = (iso: string | null) => { const d = waited(iso); return d === 0 ? "today" : d === 1 ? "1 day ago" : `${d} days ago`; };
const dlt = (cur: number | null | undefined, prev: number | null | undefined, lowerBetter = false) => {
  if (cur == null || prev == null || !prev) return "";
  const d = (cur - prev) / Math.abs(prev);
  if (Math.abs(d) < 0.005) return `<span class="flat">same</span>`;
  return `<span class="${(d > 0) !== lowerBetter ? "up" : "dn"}">${d > 0 ? "▲" : "▼"} ${pct(Math.abs(d))}</span>`;
};
const sec = (t: string, sub = "") => `<h2 class="sec">${esc(t)}</h2>${sub ? `<p class="note">${esc(sub)}</p>` : ""}`;
const g2 = (...k: string[]) => `<div class="g2">${k.join("")}</div>`;
const warnBox = (errs?: string[]) => (errs?.length ? card(`<div class="k">Some data is missing</div>${errs.map((e) => `<p class="d">${esc(e)}</p>`).join("")}`, "warnc") : "");
type Rank = { name: string; value: number; href?: string };
function ranked(rows: Rank[], fmt: (v: number) => string = (v) => n(v), max = 10) {
  const R = rows.filter((r) => r.value).slice(0, max);
  if (!R.length) return empty("Nothing yet.");
  const mx = Math.max(...R.map((r) => r.value), 1);
  return `<div class="rk">${R.map((r) => `<${r.href ? `a href="${r.href}"` : "div"} class="rk-r"><span class="rk-n">${esc(r.name)}</span><b>${fmt(r.value)}</b><i style="width:${(100 * r.value / mx).toFixed(1)}%"></i></${r.href ? "a" : "div"}>`).join("")}</div>`;
}
const counted = (rows: Row[], f: (r: Row) => string | null | undefined): Rank[] => {
  const m: Record<string, number> = {};
  for (const r of rows) { const k = f(r); if (k) m[k] = (m[k] || 0) + 1; }
  return Object.entries(m).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
};
const nv = (rows: Row[] | undefined, k = "value"): Rank[] => (rows || []).map((r) => ({ name: String(r.name), value: Number(r[k]) }));
const rankCard = (title: string, sub: string, rows: Rank[], fmt?: (v: number) => string, max?: number) =>
  card(`<div class="k">${esc(title)}</div>${sub ? `<p class="d">${esc(sub)}</p>` : ""}${ranked(rows, fmt, max)}`);
function chart(title: string, sub: string, rows: Row[], k: string, x = "day", fmt: (v: string) => string = (v) => day(v)) {
  if (!rows.length) return "";
  const pts = rows.map((r) => Number(r[k] || 0)), total = pts.reduce((a, b) => a + b, 0);
  return card(`<div class="h"><span class="k">${esc(title)}</span><b class="num">${n(total)}</b></div>${bars(pts)}
    <div class="axis"><span>${esc(fmt(rows[0][x]))}</span><span>${esc(fmt(rows.at(-1)![x]))}</span></div>${sub ? `<div class="d">${esc(sub)}</div>` : ""}`);
}
const lineCard = (title: string, sub: string, rows: Row[], k: string, last: string) => !rows.length ? "" :
  card(`<div class="h"><span class="k">${esc(title)}</span><b class="num">${last}</b></div>${spark(rows.map((r) => Number(r[k] || 0)))}
    <div class="axis"><span>${day(rows[0].day)}</span><span>${day(rows.at(-1)!.day)}</span></div>${sub ? `<div class="d">${esc(sub)}</div>` : ""}`);
const listCard = (rows: string[], emptyText: string, limit = 50) =>
  card(rows.length ? rows.slice(0, limit).join("") + (rows.length > limit ? `<p class="empty">Showing ${limit} of ${n(rows.length)}.</p>` : "") : empty(emptyText), "list");
const chipTabs = (base: string, cur: string, list: [string, string][]) => `<div class="chips">${list.map(([k, l]) => `<a href="${base}/${k}" class="${k === cur ? "on" : ""}">${l}</a>`).join("")}</div>`;
const doBtn = (label: string, body: Row, q: string, cls = "ghost", withNote = false) =>
  `<button class="btn sm ${cls}" data-do='${esc(JSON.stringify(body))}' data-q="${esc(q)}"${withNote ? ' data-note="1"' : ""}>${esc(label)}</button>`;
const sub = (back: string, title: string) => backTop(title, back);
async function doAct(body: Row, q: string, withNote: boolean, after: () => unknown = route) {
  let note: string | null = null;
  if (withNote) { note = prompt(`${q}\n\nOptional note (for the log, or the email they get):`, ""); if (note === null) return; }
  else if (q && !confirm(q)) return;
  try { const r = await post("/api/action", { ...body, ...(note ? { note } : {}) }); snap = null; toast(r.done || "Done"); await after(); }
  catch (e) { toast((e as Error).message, true); }
}
const userRow = (uid: string, email: string | null | undefined, subText: string, right = "") => row(av(email || uid), esc(email || uid), subText, right, `#/account/${encodeURIComponent(uid)}`);

// ── More: every console page ──
const MENU: [string, [string, string, string][]][] = [
  ["Customers", [["#/users", "Users", "Sign-ups, where they're active, subscriptions"], ["#/keys", "API keys", "Every key, its plan and today's use"],
    ["#/usage", "Usage", "API and AI connector calls, limits hit"], ["#/requests", "Upgrade requests", "Approve or decline API plans"],
    ["#/payments", "Payments", "Failures, subscriptions, cancellations"]]],
  ["Inbox", [["#/inbox/messages", "Messages", "The contact form"], ["#/inbox/applications", "Applications", "The careers page, with resumes"]]],
  ["Growth", [["#/product", "Product", "Google Analytics: users, funnel, pages"], ["#/ux", "UX", "Microsoft Clarity: rage and dead clicks"],
    ["#/search", "Search", "Google and Bing queries and pages"], ["#/traffic", "Traffic", "Cloudflare: every visitor, Web Vitals"],
    ["#/app", "Android app", "Downloads, installs, versions"]]],
  ["Operations", [["#/health", "Health", "Uptime, free-tier meters, workflows"], ["#/accuracy", "Model accuracy", "How often the forecasts came true"],
    ["#/log", "Audit log", "Every sign-in and change"], ["#/settings", "Settings and alerts", "Phone alerts, sign out"]]],
];
async function more() {
  app().innerHTML = page("#/more", "More", "Every page of the console", MENU.map(([h, items]) => `${sec(h)}${card(items.map(([href, l, d]) =>
    row(`<span class="st"></span>`, esc(l), esc(d), `<span class="chev">›</span>`, href)).join(""), "list")}`).join("")
    + `<p class="foot">Signed in as ${esc(me)}</p>`);
}

// ── users (overview) ──
async function users() {
  const s = await snapshot(), t = s.totals, U = s.users as Row[];
  const by = (f: (u: Row) => boolean) => U.filter(f).length;
  const weeks: Row[] = [];
  for (let i = 7; i >= 0; i--) {
    const end = Date.now() - i * 7 * DAY, start = end - 7 * DAY;
    weeks.push({ day: new Date(start).toISOString().slice(0, 10), v: by((u) => at(u.created) >= start && at(u.created) < end) });
  }
  app().innerHTML = page("#/more", "Users", `${n(U.length)} accounts`, `
    ${g2(kpi("Accounts", n(U.length), `${n(t.verified)} verified email`), kpi("Seen in 7 days", n(t.active?.d7), `${n(t.active?.d30)} in 30 · ${n(t.active?.d1)} today`),
      kpi("With API keys", n(by((u) => u.activeKeys > 0)), `${n(by((u) => u.calls30 > 0))} called in 30 days`), kpi("Paying", n(t.plans?.paid), `${n(t.plans?.tags?.trial || 0)} free day · ${n(t.plans?.tags?.assigned || 0)} assigned`),
      kpi("On the app", n(by((u) => u.activeOn === "app" || u.activeOn === "both")), `${n(by((u) => u.activeOn === "both"))} also on web · 30 days`),
      kpi("On the website", n(by((u) => u.activeOn === "web" || u.activeOn === "both")), `${n(by((u) => u.activeOn === "web"))} website only`),
      kpi("Google sign-in", n(by((u) => (u.providers || []).includes("google.com"))), `${n(by((u) => (u.providers || []).includes("password")))} email and password`),
      kpi("Disabled", n(t.disabled), t.disabled ? "can't sign in" : "none"))}
    ${chart("Sign-ups per week", "New accounts each week, last 8 weeks.", weeks, "v")}
    ${rankCard("Where accounts are active", "Signed-in opens in the last 30 days.", [["web", "Website only"], ["app", "App only"], ["both", "Website and app"]].map(([k, name]) => ({ name, value: by((u) => u.activeOn === k) })).concat([{ name: "Not seen yet", value: by((u) => !u.activeOn) }]))}
    ${rankCard("Subscriptions", "Every account by plan and how they got it.", counted(U, (u) => `${TIER_NAMES[u.tier || "free"]}${u.tag ? ` · ${TAG_NAMES[u.tag] || u.tag}` : ""}`))}
    ${rankCard("Cities", "Each account's latest city. Approximate.", counted(U.filter((u) => u.place), (u) => placeText(u.place)))}
    <a class="btn" href="#/accounts">See all accounts</a>`, sub("#/more", "Users"));
}

// ── accounts (full filters) ──
let filter = "all", query = "", useF = "";
const USE: [string, string][] = [["", "Any activity"], ["keys", "Has API keys"], ["calls", "Made calls (30 days)"], ["mcp", "Used MCP (30 days)"], ["active7", "Seen in 7 days"],
  ["on:app", "Active on the app"], ["on:web", "Website only"], ["on:both", "Website and app"], ["req", "Open request"], ["disabled", "Disabled"], ["noauth", "Not in Firebase Auth"]];
async function accounts() {
  const s = await snapshot(), U = (s.users as Row[]).slice().sort((a, b) => at(b.lastSeen) - at(a.lastSeen));
  const F: Record<string, (u: Row) => boolean> = { all: () => true, pro: (u) => u.tier === "pro" && u.paid, apiplus: (u) => u.tier === "api-plus",
    business: (u) => u.tier === "business", trial: (u) => u.tag === "trial", assigned: (u) => u.tag === "assigned", free: (u) => !u.tier || u.tier === "free" };
  const L: Record<string, string> = { all: "All", pro: "Pro paid", apiplus: "API Plus", business: "Business", trial: "Free day", assigned: "Assigned", free: "Free" };
  const since7 = Date.now() - 7 * DAY;
  const U2: Record<string, (u: Row) => boolean> = { "": () => true, keys: (u) => u.activeKeys > 0, calls: (u) => u.calls30 > 0, mcp: (u) => u.mcpDays > 0,
    active7: (u) => at(u.lastSeen) >= since7, "on:app": (u) => u.activeOn === "app" || u.activeOn === "both", "on:web": (u) => u.activeOn === "web",
    "on:both": (u) => u.activeOn === "both", req: (u) => u.requestsOpen > 0, disabled: (u) => !!u.disabled, noauth: (u) => !u.inAuth };
  const q = query.trim().toLowerCase();
  const list = U.filter(F[filter]).filter(U2[useF] || U2[""]).filter((u) => !q || [u.email, u.name, u.company, u.uid].some((x) => String(x || "").toLowerCase().includes(q)));
  const active30 = U.filter((u) => at(u.lastSeen) >= Date.now() - 30 * DAY).length;
  app().innerHTML = page("#/accounts", "Accounts", `${n(U.length)} accounts · ${n(active30)} active in 30 days`, `
    <label class="search">${I.search}<input type="search" placeholder="Search email, name, company or ID" value="${esc(query)}" data-q></label>
    <div class="chips">${Object.keys(F).map((k) => `<button data-filter="${k}" class="${k === filter ? "on" : ""}">${L[k]}<i>${n(U.filter(F[k]).length)}</i></button>`).join("")}</div>
    <div class="fl"><select data-use aria-label="Activity">${USE.map(([k, l]) => `<option value="${k}"${k === useF ? " selected" : ""}>${l}</option>`).join("")}</select><span>${n(list.length)} shown</span></div>
    ${card(list.length ? list.slice(0, 80).map((u) => row(av(u.email || u.uid), esc(u.email || u.uid), `${ago(u.lastSeen)}${where(u) ? ` · ${where(u)}` : ""}${u.place ? ` · ${esc(placeText(u.place))}` : ""}`, planPill(u), `#/account/${u.uid}`)).join("")
      + (list.length > 80 ? `<p class="empty">Showing 80 of ${n(list.length)}. Search to narrow it down.</p>` : "") : empty("No accounts match."), "list")}`);
  const input = app().querySelector<HTMLInputElement>("[data-q]")!;
  input.addEventListener("input", () => { query = input.value; clearTimeout((input as any)._t); (input as any)._t = setTimeout(() => accounts().then(() => { const i = app().querySelector<HTMLInputElement>("[data-q]")!; i.focus(); i.setSelectionRange(i.value.length, i.value.length); }), 250); });
  app().querySelector<HTMLSelectElement>("[data-use]")!.onchange = (e) => { useF = (e.target as HTMLSelectElement).value; accounts(); };
}

// ── one account: everything the web profile has, and every action ──
async function account(uid: string) {
  const p = await api(`/api/user?uid=${encodeURIComponent(uid)}`), u = p.user as Row, sv = p.services || {}, sb = sv.subscription || {};
  const days90 = (p.usage?.series || []) as Row[];
  const total90 = sumOf(days90, "total"), activeDays = days90.filter((d) => d.total > 0).length;
  const lastCall = [...days90].reverse().find((d) => d.total > 0)?.day as string | undefined;
  const who = u.email || uid;
  const status = u.disabled ? "Disabled" : sb.tag === "paid" ? "Paying customer" : sb.tag === "trial" ? "On the free day" : p.usage?.calls30 ? "Active"
    : (p.keys as Row[] || []).some((k) => !k.revoked) ? "Has a key, not calling" : "Signed up only";
  const reqs = (p.requests || []) as Row[], visits = (p.activity?.visits || []) as Row[];
  const act = p.activity || {};
  app().innerHTML = page("#/accounts", "", "", `
    <div class="who">${p.identity?.photo ? `<img class="av" src="${esc(p.identity.photo)}" alt="" referrerpolicy="no-referrer">` : av(who)}<div><div class="name">${esc(u.name || who)}</div>
      ${u.name ? `<div class="d">${esc(u.email || "")}</div>` : ""}<div class="pills">${planPill(u)}${u.disabled ? pill("Disabled", "bad") : ""}${u.verified ? "" : pill("Not verified", "warn")}${u.inAuth ? "" : pill("Not in Auth", "warn")}</div></div></div>
    ${reqs.filter((r) => r.status === "pending").map((r) => card(`<div class="h">${pill("Request", "warn")}<small>${ago(r.created)}</small></div><div class="name sm">${esc(planName(r.plan))}</div>
      <div class="d">${r.volume ? `${esc(r.volume)} calls a day` : ""}${r.note ? ` · ${esc(r.note)}` : ""}</div>
      <div class="g2 mt">${doBtn("Approve", { type: "request.approve", uid, plan: r.plan }, `Approve ${r.plan} for ${who}? All their live keys move to ${r.plan === "api-business" ? "business" : "pro"}.`, "", true)}
        ${doBtn("Decline", { type: "request.decline", uid, plan: r.plan }, `Decline ${r.plan} for ${who}?`, "danger", true)}</div>`)).join("")}
    ${g2(kpi("Status", esc(status), esc(sb.name || "")), kpi("Calls, 90 days", n(total90), `on ${n(activeDays)} days`),
      kpi("Today", n(p.usage?.today), `${n(p.usage?.calls7)} in 7 · ${n(p.usage?.calls30)} in 30`), kpi("Last call", lastCall ? esc(waitedText(lastCall)) : "never", lastCall ? day(lastCall) : "no calls in 90 days"))}
    ${card(`<div class="k">Subscription</div>
      <div class="kv"><span>Now</span><b>${esc(sb.name || "Free")}${sb.tag ? ` · ${esc(TAG_NAMES[sb.tag] || sb.tag)}` : ""}${sb.until ? ` · until ${day(sb.until)}` : ""}</b></div>
      ${u.inAuth ? `<label class="fld"><span>Plan</span><select data-tier>${Object.entries(TIER_NAMES).map(([v, l]) => `<option value="${v}"${sb.tier === v ? " selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="fld"><span>How</span><select data-tag><option value="assigned"${sb.tag !== "paid" ? " selected" : ""}>Assigned (free, by our team)</option><option value="paid"${sb.tag === "paid" ? " selected" : ""}>Paid outside Razorpay</option></select></label>
      <label class="fld"><span>For</span><select data-days>${[["0", "No end date"], ["7", "7 days"], ["14", "14 days"], ["30", "30 days"], ["90", "90 days"], ["180", "180 days"], ["365", "1 year"], ["custom", "Custom days…"]].map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label>
      <label class="fld" data-custom hidden><span>Days</span><input type="number" min="1" max="3650" inputmode="numeric" data-daysn placeholder="1 to 3650"></label>
      <button class="btn mt" data-settier>Set subscription</button>` : `<p class="d">Not in Firebase Auth, so the plan can't be changed here.</p>`}`)}
    ${card(`<div class="h"><span class="k">API calls · 90 days</span><b class="num">${n(total90)}</b></div>${bars(days90.map((d) => Number(d.total || 0)))}
      <div class="d">Daily limit ${n(sv.api?.limit)} per key · API plan ${esc(keyPlan(sv.api?.plan))}${sv.mcp?.used ? ` · MCP on ${n(sv.mcp.days)} days` : ""}</div>`)}
    ${card(`<div class="k">Keys</div>${(p.keys || []).length ? (p.keys as Row[]).map((k) => `<div class="krow"><div class="t"><b>${esc(k.name)} <code>${esc(k.prefix)}…</code></b>
      <small>${keyPlan(k.plan)} · ${k.lastUsed ? `used ${ago(k.lastUsed)}` : "never used"} · today ${n(k.today)} / ${n(k.limit)} · 30 days ${n(k.calls30)}</small></div>
      ${k.revoked ? pill("Revoked", "bad") : `<div class="kact"><select data-keyplan="${esc(k.slot)}" data-cur="${esc(k.plan)}" data-name="${esc(k.name)}" aria-label="Key plan">${["free", "pro", "business"].map((pl) => `<option value="${pl}"${pl === k.plan ? " selected" : ""}>${keyPlan(pl)}</option>`).join("")}</select>
        ${doBtn("Revoke", { type: "key.revoke", uid, slot: k.slot }, `Revoke "${k.name}" (${k.prefix}…)? Requests with it stop within a minute. This can't be undone.`, "danger")}</div>`}</div>`).join("") : empty("No API keys.")}`)}
    ${card(`<div class="k">Details</div>
      <div class="kv"><span>Account ID</span><b><code>${esc(uid)}</code></b></div>
      <div class="kv"><span>Joined</span><b>${day(u.created)}</b></div><div class="kv"><span>Last sign-in</span><b>${ago(p.identity?.lastLogin)}</b></div>
      <div class="kv"><span>Last seen</span><b>${ago(u.lastSeen)}</b></div><div class="kv"><span>Active on</span><b>${esc(ON[u.activeOn] || "Not seen yet")}</b></div>
      <div class="kv"><span>Website</span><b>${act.lastWeb ? ago(act.lastWeb) : "–"}</b></div>
      <div class="kv"><span>App</span><b>${act.lastApp ? `${ago(act.lastApp)} · ${esc(act.appVersion || "?")} ${esc(act.appOs || "")}` : "–"}</b></div>
      <div class="kv"><span>Location</span><b>${esc(placeText(act.place, true))}</b></div>
      <div class="kv"><span>Website plan</span><b>${esc(sv.website?.plan || "–")}${sv.website?.billing?.status ? ` · ${esc(sv.website.billing.status)}${sv.website.billing.billing ? ` (${esc(sv.website.billing.billing)})` : ""}` : ""}${sv.website?.billing?.cancelAtEnd ? " · cancelling" : ""}</b></div>
      ${p.profile ? `<div class="kv"><span>Company</span><b>${esc(p.profile.company || "–")}</b></div><div class="kv"><span>Use case</span><b>${esc(p.profile.useCase || "–")}</b></div>
      <div class="kv"><span>Emails</span><b>news ${p.profile.notifyProduct ? "on" : "off"} · usage ${p.profile.notifyUsage ? "on" : "off"} · billing ${p.profile.notifyBilling ? "on" : "off"}</b></div>` : ""}`)}
    ${rankCard("What they call · 30 days", "", ((p.usage?.endpoints || []) as Row[]).map((e) => ({ name: epName(e.ep), value: e.calls })))}
    ${((p.usage?.limitDays || []) as Row[]).length ? card(`<div class="k">Days at the daily limit</div>${(p.usage.limitDays as Row[]).slice(0, 10).map((r) => row("", day(r.day), esc(slotName(r.slot)), `${n(r.calls)} / ${n(r.limit)}`)).join("")}`) : ""}
    ${card(`<div class="h"><span class="k">Visits · 3 days</span><b class="num">${n(visits.length)}</b></div>${visits.length ? visits.slice(0, 20).map((v) => row(`<span class="st ${v.where === "app" ? "" : "free"}"></span>`,
      `${esc(ON[v.where] || v.where || "")} · ${esc(DEVICE[v.device] || v.device || "")}`, `${ago(v.at)} · ${esc(v.where === "app" ? `App ${v.version || ""}` : v.browser || "")} ${esc(v.os || "")} · ${esc(placeText(v, true))}`, n(v.pings || 1))).join("") : empty("No visits in the last 3 days.")}`)}
    ${reqs.length ? card(`<div class="k">Upgrade requests</div>${reqs.map((r) => row("", esc(planName(r.plan)), `${esc(r.status)} · ${day(r.created)}${r.volume ? ` · ${esc(r.volume)}` : ""}`, "")).join("")}`) : ""}
    ${card(`<div class="k">Timeline</div>${(p.timeline || []).length ? `<ol class="tl">${(p.timeline as Row[]).slice(0, 40).map((t) => `<li><time>${t.at.length === 10 ? day(t.at) : ago(t.at)}</time>${esc(t.what)}</li>`).join("")}</ol>` : empty("Nothing yet.")}`)}
    ${card(`<div class="k">Account</div><div class="g2 mt"><a class="btn ghost" href="mailto:${esc(u.email || "")}">Email</a>${u.inAuth ? (u.disabled
      ? doBtn("Enable", { type: "user.enable", uid }, `Enable ${who}? They can sign in again.`)
      : doBtn("Disable", { type: "user.disable", uid }, `Disable ${who}? They are signed out and can't sign in; their API keys keep working until revoked.`, "danger")) : ""}</div>
      <button class="btn danger mt" data-delete>Delete account</button>`)}`, backTop("Account", "#/accounts"));
  const $a = <T extends Element = HTMLElement>(s: string) => app().querySelector<T>(s);
  const reload = () => account(uid);
  $a<HTMLSelectElement>("[data-days]")?.addEventListener("change", (e) => { $a("[data-custom]")!.hidden = (e.target as HTMLSelectElement).value !== "custom"; });
  $a("[data-settier]")?.addEventListener("click", () => {
    const tier = $a<HTMLSelectElement>("[data-tier]")!.value, tag = $a<HTMLSelectElement>("[data-tag]")!.value, dsel = $a<HTMLSelectElement>("[data-days]")!.value;
    const days = dsel === "custom" ? Number($a<HTMLInputElement>("[data-daysn]")!.value) : Number(dsel);
    if (tier !== "free" && (!Number.isInteger(days) || days < 0 || days > 3650 || (dsel === "custom" && days < 1))) return toast("Enter a whole number of days from 1 to 3650", true);
    const end = tier === "free" ? "" : days ? ` for ${days} day${days === 1 ? "" : "s"}, then back to Free` : ", no end date";
    const what = tier === "free" ? "CricSynthesis Free (a Razorpay subscription is not cancelled)" : `${TIER_NAMES[tier]} (${tag === "paid" ? "Paid" : "Assigned"})`;
    doAct({ type: "user.tier", uid, tier, tag, days: tier === "free" ? 0 : days }, `Set ${who} to ${what}${end}?`, true, reload);
  });
  app().querySelectorAll<HTMLSelectElement>("[data-keyplan]").forEach((s) => s.onchange = () => {
    const v = s.value, cur = s.dataset.cur!; s.value = cur;
    if (v !== cur) doAct({ type: "key.plan", uid, slot: s.dataset.keyplan, plan: v }, `Set ${s.dataset.name} plan to ${keyPlan(v)}?`, false, reload);
  });
  $a("[data-delete]")!.onclick = () => {
    const typed = prompt(`Delete ${who} for good?\n\nThis removes their profile, API keys, usage, requests and billing records, deletes the sign-in account and emails them. It can't be undone.\n\nType DELETE to continue.`);
    if (typed !== "DELETE") return;
    doAct({ type: "user.delete", uid }, `Last check: delete ${who} now?`, false, () => { location.hash = "#/accounts"; });
  };
}

// ── API keys ──
let keyQ = "", keyF = "active";
async function keys() {
  const s = await snapshot(), K = (s.keys || []) as Row[], live = K.filter((k) => !k.revoked);
  const from7 = new Date(Date.now() - 7 * DAY).toISOString(), owners = new Set(live.map((k) => k.uid)).size;
  const used7 = live.filter((k) => String(k.lastUsed || "") >= from7).length;
  const q = keyQ.toLowerCase().trim();
  const rows = K.filter((k) => (!keyF || (keyF === "revoked") === !!k.revoked) && (!q || [k.email, k.name, k.prefix, k.uid].some((x) => String(x || "").toLowerCase().includes(q))))
    .sort((a, b) => Number(b.calls30 || 0) - Number(a.calls30 || 0));
  app().innerHTML = page("#/more", "API keys", `${n(live.length)} active · ${n(K.length - live.length)} revoked`, `
    ${g2(kpi("Used this week", n(used7), `${pct(ratio(used7, live.length))} of active keys`), kpi("Never used", n(live.filter((k) => !k.lastUsed).length), "no calls yet"),
      kpi("At the limit today", n(live.filter((k) => k.today >= k.limit).length), "candidates for Plus"), kpi("Owners", n(owners), owners ? `${(live.length / owners).toFixed(1)} keys each` : ""))}
    ${rankCard("Active keys by plan", "Free 200 calls a day, Plus 20,000, Business 50,000.", counted(live, (k) => keyPlan(k.plan)))}
    <label class="search">${I.search}<input type="search" placeholder="Search owner, key name or prefix" value="${esc(keyQ)}" data-kq></label>
    <div class="fl"><select data-kf aria-label="Status">${[["active", "Active"], ["revoked", "Revoked"], ["", "All"]].map(([v, l]) => `<option value="${v}"${v === keyF ? " selected" : ""}>${l}</option>`).join("")}</select><span>${n(rows.length)} keys</span></div>
    ${listCard(rows.map((k) => userRow(k.uid, k.email, `${esc(k.name)} · ${esc(k.prefix)}… · ${keyPlan(k.plan)} · ${k.lastUsed ? ago(k.lastUsed) : "never used"}`,
      `${n(k.today)}<small class="lim">/${n(k.limit)}</small>`)), "No keys match.")}`, sub("#/more", "API keys"));
  const i = app().querySelector<HTMLInputElement>("[data-kq]")!;
  i.oninput = () => { keyQ = i.value; clearTimeout((i as any)._t); (i as any)._t = setTimeout(() => keys().then(() => { const j = app().querySelector<HTMLInputElement>("[data-kq]")!; j.focus(); j.setSelectionRange(j.value.length, j.value.length); }), 250); };
  app().querySelector<HTMLSelectElement>("[data-kf]")!.onchange = (e) => { keyF = (e.target as HTMLSelectElement).value; keys(); };
}

// ── usage ──
async function usage() {
  const s = await snapshot(), t = s.totals, ser = (s.series || []) as Row[], U = s.users as Row[];
  const c7 = sumOf(ser, "calls", -7), cPrev = sumOf(ser, "calls", -14, -7);
  const peak = ser.reduce<Row | null>((b, d) => (d.calls > (b?.calls || 0) ? d : b), null);
  const callers = U.filter((u) => u.calls30 > 0).sort((a, b) => b.calls30 - a.calls30);
  const top5 = ratio(callers.slice(0, 5).reduce((x, u) => x + u.calls30, 0), callers.reduce((x, u) => x + u.calls30, 0));
  const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], dow = DOW.map((d) => ({ name: d, value: 0 }));
  for (const r of ser) dow[(new Date(r.day + "T00:00:00Z").getUTCDay() + 6) % 7].value += Number(r.calls || 0);
  app().innerHTML = page("#/more", "Usage", "API keys and the AI connector", `
    ${g2(kpi("Calls today", n(t.calls?.today), "API and connector"), kpi("Calls, 7 days", n(c7), `${dlt(c7, cPrev)} ${n(cPrev)} the week before`),
      kpi("Calls, 30 days", n(t.calls?.d30), `${n(Math.round((t.calls?.d30 || 0) / 30))} a day`), kpi("Busiest day", peak ? n(peak.calls) : "–", peak ? day(peak.day) : "no calls yet"),
      kpi("AI connector share", pct(ratio(t.calls?.mcp30, t.calls?.d30)), `${n(t.calls?.mcp30)} calls in 30 days`), kpi("Accounts calling", n(callers.length), top5 != null ? `top 5 make ${pct(top5)}` : "30 days"))}
    ${chart("Calls per day", "All accounts, last 30 days.", ser, "calls")}
    ${chart("AI connector calls per day", "", ser, "mcp")}
    ${chart("Accounts calling per day", "Different accounts that called each day.", ser, "active")}
    ${rankCard("Calls by weekday", "Last 30 days. Match days drive the peaks.", dow, undefined, 7)}
    ${rankCard("Top endpoints and tools · 30 days", "", ((s.endpoints || []) as Row[]).map((e) => ({ name: epName(e.ep), value: e.calls })), undefined, 20)}
    ${rankCard("By category · 30 days", "", Object.entries((s.cats || {}) as Row).map(([k, v]) => ({ name: k, value: Number(v) })).sort((a, b) => b.value - a.value))}
    ${rankCard("Top accounts · 30 days", "", callers.slice(0, 10).map((u) => ({ name: u.email || u.uid, value: u.calls30, href: `#/account/${u.uid}` })))}
    ${sec("Hit the daily limit", "Accounts that ran out of calls in 30 days. Good leads for Plus.")}
    ${listCard(((s.limitHits || []) as Row[]).slice().sort((a, b) => String(b.day).localeCompare(String(a.day))).map((r) => userRow(r.uid, r.email, `${day(r.day)} · ${esc(slotName(r.slot))}`, `${n(r.calls)}<small class="lim">/${n(r.limit)}</small>`)), "Nobody hit a limit in the last 30 days.", 15)}`, sub("#/more", "Usage"));
}

// ── upgrade requests ──
async function requests(f = "pending") {
  const s = await snapshot(), Q = (s.requests || []) as Row[];
  const st = (x: string) => Q.filter((r) => r.status === x);
  const oldest = st("pending").reduce<string | null>((o, r) => (!o || (r.created && r.created < o) ? r.created : o), null);
  const rows = Q.filter((r) => f === "all" || r.status === f).sort((a, b) => String(b.created).localeCompare(String(a.created)));
  app().innerHTML = page("#/more", "Upgrade requests", `${n(st("pending").length)} waiting${oldest ? ` · oldest ${waitedText(oldest)}` : ""}`, `
    ${g2(kpi("Approved", n(st("approved").length), "all time"), kpi("Declined", n(st("declined").length), "all time"),
      kpi("API Plus asked", n(Q.filter((r) => r.plan === "api-pro").length), `${n(Q.filter((r) => r.plan === "api-business").length)} asked for Business`), kpi("Waiting", n(st("pending").length), oldest ? `oldest ${waitedText(oldest)}` : "nothing waiting"))}
    <p class="note">Approving moves all the account's live keys to the plan within a minute. Payment isn't automatic: approve once they've paid or agreed terms.</p>
    ${chipTabs("#/requests", f, [["pending", "Waiting"], ["approved", "Approved"], ["declined", "Declined"], ["cancelled", "Cancelled"], ["all", "All"]])}
    ${rows.length ? rows.slice(0, 50).map((r) => card(`<div class="h">${pill(r.status, r.status === "pending" ? "warn" : r.status === "approved" ? "good" : r.status === "declined" ? "bad" : "free")}<small>${ago(r.created)}</small></div>
      <a class="name sm" href="#/account/${encodeURIComponent(r.uid)}">${esc(planName(r.plan))} · ${esc(r.email || r.uid)}</a>
      <div class="d">${r.volume ? `${esc(r.volume)} calls a day` : ""}${r.note ? ` · ${esc(r.note)}` : ""}</div>
      ${r.status === "pending" ? `<div class="g2 mt">${doBtn("Approve", { type: "request.approve", uid: r.uid, plan: r.plan }, `Approve ${r.plan} for ${r.email || r.uid}? All their live keys move to ${r.plan === "api-business" ? "business" : "pro"}.`, "", true)}
        ${doBtn("Decline", { type: "request.decline", uid: r.uid, plan: r.plan }, `Decline ${r.plan} for ${r.email || r.uid}?`, "danger", true)}</div>` : ""}`)).join("") : card(empty("No requests here."))}`, sub("#/more", "Requests"));
}

// ── payments ──
const WHERE: Record<string, string> = { web: "Website", app: "App", unknown: "Not recorded" };
const KIND: Record<string, [string, string]> = { failed: ["Payment failed", "bad"], error: ["Checkout error", "warn"], closed: ["Closed without paying", "free"],
  "renewal failed": ["Renewal failed", "bad"], halted: ["Renewals stopped", "bad"] };
const WHY: Record<string, string> = { price: "It costs too much", "not-using": "Don't use it enough", "season-over": "Their cricket is over for now",
  "not-useful": "Forecasts weren't useful", technical: "Something didn't work", other: "Something else" };
const STATUS_NAME: Record<string, string> = { created: "Checkout started", trial: "On the free day", active: "Paying", past_due: "Payment overdue",
  halted: "Halted", cancelled: "Cancelled", paused: "Paused", ended: "Ended" };
const statusName = (r: Row) => (r.status === "paused" ? (r.pausedByUs ? "Paused for a month" : "Autopay paused") : STATUS_NAME[r.status] || r.status || "–");
async function payments(f = "") {
  const [p, s] = await Promise.all([api("/api/payments"), snapshot()]);
  const email = new Map((s.users as Row[]).map((u) => [u.uid, u.email]));
  const from30 = new Date(Date.now() - 30 * DAY).toISOString();
  const E = ((p.events || []) as Row[]).filter((e) => String(e.at || "") >= from30).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const S = (p.subs || []) as Row[];
  const cnt = (fn: (e: Row) => boolean) => E.filter(fn).length;
  const bad = (e: Row) => e.kind === "failed" || e.kind === "renewal failed" || e.kind === "halted";
  const failTotal = cnt(bad), failedBy = (w: string) => cnt((e) => bad(e) && (e.where || "unknown") === w);
  const probs = E.filter((e) => bad(e) || e.kind === "error");
  const days: Row[] = [];
  for (let i = 29; i >= 0; i--) { const d = new Date(Date.now() - i * DAY).toISOString().slice(0, 10); days.push({ day: d, v: probs.filter((e) => String(e.at).slice(0, 10) === d).length }); }
  const show = f ? E.filter((e) => (f === "failures" ? bad(e) : (e.where || "unknown") === f)) : E;
  app().innerHTML = page("#/more", "Payments", "CricSynthesis Pro, last 30 days", `
    ${g2(kpi("Failed payments", n(failTotal), `${n(cnt((e) => e.kind === "failed"))} at checkout · ${n(cnt((e) => e.kind === "renewal failed" || e.kind === "halted"))} renewals`),
      kpi("Paying now", n(S.filter((x) => x.status === "active").length), `${n(S.filter((x) => x.status === "trial").length)} free day · ${n(S.filter((x) => x.status === "past_due").length)} overdue`),
      kpi("Website failures", n(failedBy("web")), `${pct(ratio(failedBy("web"), failTotal))} of failures`), kpi("App failures", n(failedBy("app")), `${pct(ratio(failedBy("app"), failTotal))} of failures`),
      kpi("Checkout errors", n(cnt((e) => e.kind === "error")), "window didn't open or confirm failed"), kpi("Closed without paying", n(cnt((e) => e.kind === "closed")), `${n(cnt((e) => e.kind === "closed" && e.where === "web"))} web · ${n(cnt((e) => e.kind === "closed" && e.where === "app"))} app`))}
    ${chart("Failures and errors per day", "Failed payments, failed renewals and checkout errors.", days, "v")}
    ${rankCard("Why payments failed", "Razorpay's reason. Bank declines and cancelled UPI requests are usually on the customer's side.", counted(probs, (e) => e.description || e.reason || "Not given"))}
    ${rankCard("Where in the payment", "The step, and who Razorpay says caused it.", counted(probs, (e) => [e.step, e.source].filter(Boolean).join(" · ") || "Not given"))}
    ${rankCard("By device", "", counted(probs, (e) => ({ android: "Android", ios: "iPhone or iPad", desktop: "Desktop" } as Row)[e.device] || "Unknown"))}
    ${sec("Every attempt")}
    ${chipTabs("#/payments", f, [["", `All ${E.length}`], ["failures", `Failures ${failTotal}`], ["web", "Website"], ["app", "App"]])}
    ${listCard(show.map((e) => row(`<span class="st ${KIND[e.kind]?.[1] || "free"}"></span>`, `${esc(KIND[e.kind]?.[0] || e.kind)} · ${esc(email.get(e.uid) || "account")}`,
      `${ago(e.at)} · ${esc(WHERE[e.where || "unknown"])}${e.billing ? ` · ${esc(e.billing)}` : ""}${e.description || e.reason ? ` · ${esc(e.description || e.reason)}` : ""}`, "", e.uid ? `#/account/${e.uid}` : "")), "Nothing recorded in the last 30 days.")}
    ${rankCard("Why people cancel", "The exit survey's answer.", counted(S.filter((x) => x.cancelReason), (x) => WHY[x.cancelReason] || x.cancelReason))}
    ${S.filter((x) => x.cancelNote).length ? card(`<div class="k">What they wrote</div>${S.filter((x) => x.cancelNote).slice(0, 8).map((x) => `<p class="msg">“${esc(x.cancelNote)}” <small class="dim">${esc(email.get(x.uid) || "")}</small></p>`).join("")}`) : ""}
    ${sec("Paused for a month")}
    ${listCard(S.filter((x) => x.status === "paused" && x.pausedByUs).map((x) => userRow(x.uid, email.get(x.uid), `Pro until ${day(x.proUntil)} · restarts ${day(x.resumeOn)}`)), "Nobody has paused.")}
    ${sec("Subscriptions")}
    ${listCard(S.slice().sort((a, b) => String(b.updated).localeCompare(String(a.updated))).map((x) => userRow(x.uid, email.get(x.uid),
      `${esc(statusName(x))} · ${esc(WHERE[x.source || "unknown"])}${x.billing ? ` · ${esc(x.billing)}` : ""}${x.proUntil ? ` · until ${day(x.proUntil)}` : ""} · ${ago(x.updated)}`)), "No subscriptions yet.")}`, sub("#/more", "Payments"));
}

// ── inbox: requests, messages, applications ──
const MSG_ST: Record<string, [string, string]> = { new: ["New", "warn"], replied: ["Replied", "good"], closed: ["Closed", "free"] };
const APP_ST: Record<string, [string, string]> = { new: ["New", "warn"], reviewing: ["Reviewing", ""], shortlisted: ["Shortlisted", "good"], declined: ["Declined", "free"], hired: ["Hired", "good"] };
function messageCards(all: Row[], f: string) {
  const show = f === "all" ? all : f === "unread" ? all.filter((m) => !m.read) : all.filter((m) => m.status === (f || "new"));
  const c = (st: string) => all.filter((m) => m.status === st).length, unread = all.filter((m) => !m.read).length;
  const reply = (m: Row) => `mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent(`Re: your message to CricSynthesis (${m.topic})`)}&body=${encodeURIComponent(`Hi ${String(m.name || "").split(/\s+/)[0]},\n\n\n\n---\nYou wrote on ${day(m.at)}:\n${m.message}`)}`;
  return chipTabs("#/inbox/messages", f || "new", [["new", `New ${c("new")}`], ["replied", `Replied ${c("replied")}`], ["closed", `Closed ${c("closed")}`], ["unread", `Unread ${unread}`], ["all", `All ${all.length}`]])
    + (show.length ? show.slice(0, 40).map((m) => card(`<div class="h"><span>${m.read ? "" : pill("Unread")} ${pill(MSG_ST[m.status]?.[0] || m.status, MSG_ST[m.status]?.[1] || "free")}</span><small>${ago(m.at)}</small></div>
      <div class="name sm">${esc(m.topic || "Message")}</div><div class="d">${esc(m.name || "")}${m.company ? ` · ${esc(m.company)}` : ""} · ${esc(m.email || "")}${m.country ? ` · ${esc(m.country)}` : ""}${m.uid ? ` · <a class="link" href="#/account/${encodeURIComponent(m.uid)}">account</a>` : ""}</div>
      <p class="msg">${esc(m.message)}</p>
      <div class="acts"><a class="btn sm" href="${esc(reply(m))}">Reply by email</a>
        ${m.status !== "replied" ? doBtn("Mark replied", { type: "contact.status", id: m.id, status: "replied" }, "") : ""}
        ${m.status !== "closed" ? doBtn("Close", { type: "contact.status", id: m.id, status: "closed" }, `Close the message from ${m.email} (no reply needed)?`) : ""}
        ${m.status !== "new" ? doBtn("Reopen", { type: "contact.status", id: m.id, status: "new" }, "") : ""}
        ${doBtn(m.read ? "Mark unread" : "Mark read", { type: "contact.read", id: m.id, read: !m.read }, "")}
        ${doBtn("Delete", { type: "contact.delete", id: m.id }, `Delete the message from ${m.email} for good? It can't be recovered.`, "danger")}</div>
      ${m.statusBy ? `<p class="d">${esc(MSG_ST[m.status]?.[0] || m.status)} by ${esc(m.statusBy)} ${ago(m.statusAt)}</p>` : ""}`)).join("") : card(empty("Nothing here.")));
}
function applicationCards(all: Row[], f: string) {
  f = f || "open";
  const show = f === "all" ? all : f === "open" ? all.filter((a) => ["new", "reviewing"].includes(a.status)) : all.filter((a) => a.status === f);
  const c = (st: string) => all.filter((a) => a.status === st).length;
  const kb = (b: number) => !b ? "" : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
  const kv = (k: string, v: string | null | undefined, link = false) => v ? `<div class="kv"><span>${k}</span><b>${link ? `<a class="link" href="${esc(v)}" target="_blank" rel="noopener noreferrer">${esc(v.replace(/^https?:\/\//, "").slice(0, 40))}</a>` : esc(v)}</b></div>` : "";
  return chipTabs("#/inbox/applications", f, [["open", `Open ${c("new") + c("reviewing")}`], ["shortlisted", `Shortlisted ${c("shortlisted")}`], ["declined", `Declined ${c("declined")}`], ["hired", `Hired ${c("hired")}`], ["all", `All ${all.length}`]])
    + (show.length ? show.slice(0, 40).map((a) => card(`<div class="h">${pill(APP_ST[a.status]?.[0] || a.status, APP_ST[a.status]?.[1] || "free")}<small>${ago(a.at)}</small></div>
      <div class="name sm">${esc(a.name)}</div><div class="d">${esc(a.jobTitle || "")} · ${esc(a.email || "")}${a.phone ? ` · ${esc(a.phone)}` : ""}</div>
      <div class="mt">${kv("City", a.city)}${kv("Experience", a.experience)}${kv("Notice", a.notice)}${kv("Employer", a.employer)}${kv("Designation", a.designation)}${kv("Qualification", a.qualification)}
        ${kv("Portfolio", a.portfolio, true)}${kv("LinkedIn", a.linkedin, true)}${kv("Tools", a.tools)}${kv("Heard via", a.heard)}${kv("Country", a.country)}</div>
      ${a.notes ? `<p class="msg">${esc(a.notes)}</p>` : ""}${a.note ? `<p class="d">Note sent: ${esc(a.note)}</p>` : ""}
      ${!a.stored ? `<p class="err">The resume didn't finish saving: ask them to email it.</p>` : ""}
      <div class="acts">${a.resume && a.stored ? `<a class="btn sm" href="/api/application-resume?id=${encodeURIComponent(a.id)}">Resume${a.resume.bytes ? ` · ${kb(a.resume.bytes)}` : ""}</a>` : ""}
        <a class="btn sm ghost" href="mailto:${esc(encodeURIComponent(a.email))}?subject=${esc(encodeURIComponent(`Your application: ${a.jobTitle}`))}">Email</a>
        ${a.status === "new" ? doBtn("Reviewing", { type: "application.status", id: a.id, status: "reviewing" }, `Mark ${a.name}'s application as being reviewed?`) : ""}
        ${a.status !== "shortlisted" ? doBtn("Shortlist", { type: "application.status", id: a.id, status: "shortlisted" }, `Shortlist ${a.name}? They get a "next steps" email.`, "ghost", true) : ""}
        ${a.status !== "declined" ? doBtn("Decline", { type: "application.status", id: a.id, status: "declined" }, `Decline ${a.name}? They get a polite "not this time" email.`, "ghost", true) : ""}
        ${a.status === "shortlisted" ? doBtn("Hired", { type: "application.status", id: a.id, status: "hired" }, `Mark ${a.name} as hired (no email)?`) : ""}
        ${doBtn("Delete", { type: "application.delete", id: a.id }, `Delete ${a.name}'s application and resume for good? It can't be recovered.`, "danger")}</div>
      ${a.statusBy ? `<p class="d">${esc(APP_ST[a.status]?.[0] || a.status)} by ${esc(a.statusBy)} ${ago(a.statusAt)}</p>` : ""}`)).join("") : card(empty("Nothing here.")));
}
async function inbox(tab = "messages", f = "") {
  const [s, m, ap] = await Promise.all([snapshot(true), api("/api/messages").catch(() => ({ messages: [] })), api("/api/applications").catch(() => ({ applications: [] }))]);
  const reqs = ((s.requests || []) as Row[]).filter((r) => r.status === "pending");
  const msgs = (m.messages || []) as Row[], newMsgs = msgs.filter((x) => x.status === "new");
  const apps = (ap.applications || []) as Row[], openApps = apps.filter((a) => ["new", "reviewing"].includes(a.status));
  inboxCount = reqs.length + newMsgs.length + openApps.length;
  const tabs: [string, string, number][] = [["requests", "Requests", reqs.length], ["messages", "Messages", newMsgs.length], ["applications", "Jobs", openApps.length]];
  let body = "";
  if (tab === "requests") body = reqs.length ? reqs.map((r) => card(`<div class="h">${pill("Waiting", "warn")}<small>${ago(r.created)}</small></div>
      <a class="name sm" href="#/account/${encodeURIComponent(r.uid)}">${esc(planName(r.plan))} · ${esc(r.email || r.uid)}</a><div class="d">${r.volume ? `${esc(r.volume)} calls a day` : ""}${r.note ? ` · ${esc(r.note)}` : ""}</div>
      <div class="g2 mt">${doBtn("Approve", { type: "request.approve", uid: r.uid, plan: r.plan }, `Approve ${r.plan} for ${r.email || r.uid}?`, "", true)}${doBtn("Decline", { type: "request.decline", uid: r.uid, plan: r.plan }, `Decline ${r.plan} for ${r.email || r.uid}?`, "danger", true)}</div>`)).join("")
      + `<a class="btn ghost" href="#/requests/all">All requests</a>` : card(empty("No upgrade requests waiting.")) + `<a class="btn ghost" href="#/requests/all">All requests</a>`;
  if (tab === "messages") body = messageCards(msgs, f);
  if (tab === "applications") body = applicationCards(apps, f);
  app().innerHTML = page("#/inbox", "Inbox", inboxCount ? `${inboxCount} waiting` : "All clear",
    `<div class="seg">${tabs.map(([k, l, c]) => `<a href="#/inbox/${k}" class="${k === tab ? "on" : ""}">${l}${c ? ` ${c}` : ""}</a>`).join("")}</div>${body}`);
}

// ── Android app ──
async function appPage() {
  const [d, s] = await Promise.all([api("/api/app"), snapshot()]);
  const R = (d.releases || []) as Row[], ga = d.ga as Row | null, U = s.users as Row[];
  const latest = d.app?.version ? String(d.app.version) : R[0]?.version;
  const total = sumOf(R, "downloads"), latestRel = R.find((r) => r.version === latest) || R[0];
  const since = (days: number) => new Date(Date.now() - days * DAY).toISOString();
  const onApp = (days: number) => U.filter((u) => u.lastApp && String(u.lastApp) >= since(days));
  const app30 = onApp(30), onLatest = app30.filter((u) => u.appVersion === latest).length;
  const daily = (ga?.daily || []) as Row[];
  const inst = sumOf(daily, "installs"), rem = sumOf(daily, "removes");
  app().innerHTML = page("#/more", "Android app", `Latest ${esc(latest || "–")}`, `
    ${g2(kpi("APK downloads", n(total), `${n(R.length)} releases`), kpi("Latest version", esc(latest || "–"), latestRel ? `${n(latestRel.downloads)} downloads since ${day(latestRel.at)}` : ""),
      kpi("Active installs, 28 days", ga ? n(ga.d28) : "–", ga ? `${n(ga.d7)} in 7 · ${n(ga.today)} today` : "Analytics not connected"),
      kpi("Installs, 30 days", ga ? n(inst) : "–", ga ? `${n(rem)} uninstalled · net ${inst - rem >= 0 ? "+" : ""}${n(inst - rem)}` : ""),
      kpi("Signed-in on the app", n(app30.length), `${n(onApp(7).length)} in 7 · ${n(onApp(1).length)} today`), kpi("On the latest", pct(ratio(onLatest, app30.length)), `${n(onLatest)} of ${n(app30.length)}`))}
    ${chart("Daily active app users", "Google Analytics, app only.", daily, "users")}
    ${chart("Installs per day", "", daily, "installs")}
    ${chart("Uninstalls per day", "", daily, "removes")}
    ${chart("Downloads by release", "Last 12 releases, oldest first.", R.slice(0, 12).reverse(), "downloads", "version", (v) => v)}
    ${rankCard("App versions", "Signed-in accounts active in 30 days.", counted(app30, (u) => u.appVersion ? `${u.appVersion}${u.appVersion === latest ? " (latest)" : ""}` : "Unknown"))}
    ${rankCard("Android versions", "", counted(app30, (u) => u.appOs || "Unknown"))}
    ${rankCard("Cities", "Approximate.", counted(app30, (u) => (u.place ? placeText(u.place) : null)))}
    ${ga ? rankCard("Phones", "Google Analytics, 28 days.", nv(ga.models)) + card(`<div class="k">Engagement · 28 days</div>
      <div class="kv"><span>Sessions</span><b>${n(ga.sessions28)} (${n(ga.sessions7)} in 7 days)</b></div><div class="kv"><span>Sessions per user</span><b>${ga.d28 ? (ga.sessions28 / ga.d28).toFixed(1) : "–"}</b></div>
      <div class="kv"><span>Average session</span><b>${dur(ga.avgSession)}</b></div><div class="kv"><span>Screens per user</span><b>${Number(ga.screensPerUser || 0).toFixed(1)}</b></div>
      <div class="kv"><span>Stickiness</span><b>${pct(ratio(ga.today, ga.d28))}</b></div>`) : ""}
    ${sec("Accounts using the app")}
    ${listCard(app30.slice().sort((a, b) => String(b.lastApp).localeCompare(String(a.lastApp))).map((u) => userRow(u.uid, u.email, `${ago(u.lastApp)} · ${esc(u.appVersion || "–")} · ${esc(u.appOs || "")} · ${esc(placeText(u.place))}`,
      u.appVersion && u.appVersion !== latest ? pill("Old", "warn") : "")), "No signed-in app opens yet.")}
    ${sec("Releases")}
    ${listCard(R.map((r) => row("", `${esc(r.version)}${r.version === latest ? " · latest" : ""}`, `${day(r.at)} · ${esc(r.tag)}`, n(r.downloads))), "No releases found.", 30)}`, sub("#/more", "App"));
}

// ── product (GA4) ──
const EVENT_NAMES: Record<string, string> = { page_view: "Page views", match_view: "Match opened", match_tab: "Match tab opened", lab_run: "Lab scenario run", sign_up: "Sign-up",
  login: "Sign-in", api_key_created: "API key created", upgrade_request: "Upgrade request", app_download: "App download", session_start: "Session started", first_visit: "First visit",
  user_engagement: "Engaged", scroll: "Scrolled to bottom", click: "Outbound click", file_download: "File download", info_open: "ⓘ explanation opened" };
async function product() {
  const [g, t] = await Promise.all([api("/api/product"), api("/api/traffic").catch(() => null)]);
  const D = (g.daily || []) as Row[], cur = g.week?.cur as Row | null, prev = g.week?.prev as Row | null;
  const visits7 = t?.rum ? sumOf(t.rum.days, "visits", -7) : null;
  const nvr = Object.fromEntries((g.newVsReturning || []).map((r: Row) => [r.name, r.value]));
  const top = (g.funnel?.[0]?.users as number) || 0;
  const wk = (label: string, k: string, fmt: (v: number) => string, lowerBetter = false) => kpi(label, cur?.[k] != null ? fmt(cur[k]) : "–", prev?.[k] != null ? `${dlt(cur?.[k], prev[k], lowerBetter)} ${fmt(prev[k])} the week before` : "");
  app().innerHTML = page("#/more", "Product", `Google Analytics · updated ${ago(g.built)}`, `${warnBox(g.errors)}
    <p class="note">Only visitors who accepted analytics cookies. Last 7 days against the 7 before.</p>
    ${g2(wk("Users", "users", n), wk("New users", "newUsers", n), wk("Sessions", "sessions", n), wk("Engagement rate", "engagementRate", (v) => pct(v)),
      wk("Time per session", "avgSession", dur), kpi("Active right now", n(g.realtime), "last 30 minutes"),
      kpi("Returning users", pct((nvr.returning || 0) / Math.max(1, (nvr.returning || 0) + (nvr.new || 0))), "of users in 30 days"),
      kpi("Consent rate (est.)", pct(visits7 && cur?.users ? Math.min(1, cur.users / visits7) : null), visits7 ? `of ${n(visits7)} visits` : "needs Cloudflare data"))}
    ${chart("Users per day", "", D, "users")}
    ${chart("Engaged sessions per day", "", D, "engaged")}
    ${card(`<div class="k">Funnel · 30 days</div><p class="d">Users who did each step, and the share of the step before.</p>${g.funnel ? `<div class="rk">${(g.funnel as Row[]).map((f, i, all) =>
      `<div class="rk-r"><span class="rk-n">${esc(f.label)}${i ? ` <small class="dim">${pct(all[i - 1].users ? f.users / all[i - 1].users : null)}</small>` : ""}</span><b>${n(f.users)}</b><i style="width:${top ? (100 * f.users / top).toFixed(1) : 0}%"></i></div>`).join("")}</div>` : empty("No funnel data.")}`)}
    ${rankCard("Landing pages · 7 days", "Sessions starting on each page.", ((g.landing || []) as Row[]).map((r) => ({ name: `${r.name} · ${pct(r.engagement)} engaged`, value: r.sessions })))}
    ${rankCard("Time on page · 7 days", "Average engaged time per user.", ((g.pageTime || []) as Row[]).map((r) => ({ name: r.name, value: r.secs })), dur)}
    ${rankCard("Channels · 7 days", "", nv(g.channels))}${rankCard("Sources · 7 days", "", nv(g.sources))}
    ${rankCard("Countries · 7 days", "", nv(g.countries))}${rankCard("Cities · 7 days", "", nv(g.cities))}
    ${rankCard("Devices · 7 days", "", nv(g.devices))}${rankCard("Operating systems · 7 days", "", nv(g.os))}
    ${rankCard("Top pages · 7 days", "", nv(g.pages))}
    ${rankCard("Events · 30 days", "How many times each was tracked.", ((g.events || []) as Row[]).map((r) => ({ name: EVENT_NAMES[r.name] || r.name, value: r.count })), undefined, 20)}
    <a class="btn ghost" href="https://analytics.google.com/analytics/web/#/p${esc(g.property || "")}/reports/intelligenthome" target="_blank" rel="noopener">Open Google Analytics</a>`, sub("#/more", "Product"));
}

// ── UX (Clarity) ──
async function ux() {
  const c = await api("/api/ux"), s = c.summary || {};
  const shareOf = (m: string) => { const r = s[m] || {}; return r.sessionsWithMetricPercentage != null ? Number(r.sessionsWithMetricPercentage) : null; };
  const k = (label: string, m: string, warnAt: number, d: string) => { const v = shareOf(m); return kpi(label, v != null ? `${n(v)}%` : "–", `${v == null ? "" : v >= warnAt ? `<span class="dn">High</span> · ` : `<span class="up">OK</span> · `}${d}`); };
  const list = (rows: Row[] | undefined, fmt?: (v: number) => string) => ((rows || []) as Row[]).map((r) => ({ name: path0(r.url), value: Number(r.value) }));
  app().innerHTML = page("#/more", "UX", `Microsoft Clarity · last 3 days · updated ${ago(c.built)}`, `${warnBox(c.errors)}
    ${g2(kpi("Sessions", n(c.sessions), c.bots != null ? `${n(c.bots)} bots filtered` : ""), kpi("Users", n(c.users), c.sessions && c.users ? `${(c.sessions / c.users).toFixed(1)} sessions each` : ""),
      k("Rage clicks", "RageClickCount", 5, "worry above 5%"), k("Dead clicks", "DeadClickCount", 10, "worry above 10%"),
      k("Quick backs", "QuickbackClick", 15, "worry above 15%"), k("Script errors", "ScriptErrorCount", 3, "worry above 3%"),
      k("Excessive scrolling", "ExcessiveScroll", 10, "hunting for something"), kpi("Pages per session", c.pagesPerSession != null ? n(c.pagesPerSession) : "–", "how far people go"))}
    ${rankCard("Rage clicks by page", "Clicking the same spot again and again.", list(c.rage))}
    ${rankCard("Dead clicks by page", "Clicks on things that don't respond.", list(c.dead))}
    ${rankCard("Quick backs by page", "Opened a page and went straight back.", list(c.quickback))}
    ${rankCard("Script errors by page", "Watch a replay in Clarity to see what broke.", list(c.scriptErrors))}
    ${rankCard("Scroll depth by page", "Below 40% means most never see the bottom half.", list(c.scroll), (v) => `${n(v)}%`)}
    ${rankCard("Most visited pages", "", list(c.traffic))}
    <a class="btn ghost" href="https://clarity.microsoft.com/projects/view/${esc(c.project || "zeyhpmwp0b")}/dashboard" target="_blank" rel="noopener">Open Clarity (heatmaps and recordings)</a>`, sub("#/more", "UX"));
}

// ── search (Google and Bing) ──
async function search() {
  const [s, b] = await Promise.all([api("/api/search"), api("/api/bing").catch((e): Row => ({ errors: [String(e.message)] }))]);
  const l7 = s.last7 || {}, p7 = s.prev7 || {}, Q = (s.queries || []) as Row[], P = (s.pages || []) as Row[];
  const prevQ = new Map(((s.queriesPrev || []) as Row[]).map((r) => [r.key, r]));
  const pos = (v: number | null | undefined) => (v == null ? "–" : v.toFixed(1));
  const qrow = (r: Row) => row("", esc(path0(r.key)), `${n(r.impressions)} impressions · ${pct(r.ctr, 1)} CTR · position ${pos(r.position)}`, n(r.clicks));
  const rising: Row[] = Q.map((r): Row => ({ ...r, d: r.clicks - (prevQ.get(r.key)?.clicks ?? 0) })).filter((r) => prevQ.size && r.d > 0).sort((a, b2) => b2.d - a.d);
  app().innerHTML = page("#/more", "Search", `Google and Bing · updated ${ago(s.built)}`, `${warnBox(s.errors)}
    <p class="note">Last 28 days. Google's data lags 2–3 days.</p>
    ${g2(kpi("Clicks, 7 days", n(l7.clicks), `${dlt(l7.clicks, p7.clicks)} ${n(s.total?.clicks)} in 28 days`), kpi("Impressions, 7 days", n(l7.impressions), `${dlt(l7.impressions, p7.impressions)} ${n(s.total?.impressions)} in 28`),
      kpi("Click-through rate", pct(l7.ctr, 1), dlt(l7.ctr, p7.ctr)), kpi("Average position", pos(l7.position), `${dlt(l7.position, p7.position, true)} 1 is the top`),
      kpi("Queries with clicks", n(Q.filter((r) => r.clicks > 0).length), `of ${n(Q.length)}`), kpi("Pages in results", n(P.length), `${n(P.filter((r) => r.position <= 10).length)} on page one`))}
    ${chart("Clicks per day", "Visits from Google search.", s.daily || [], "clicks")}
    ${chart("Impressions per day", "Rising impressions come before rising clicks.", s.daily || [], "impressions")}
    ${sec("Quick wins", "Shown often but few click: a clearer title and description can lift clicks.")}
    ${listCard(P.filter((r) => r.impressions >= 50 && r.ctr < 0.02 && r.position <= 20).sort((a, b2) => b2.impressions - a.impressions).map(qrow), "None right now.", 10)}
    ${sec("Close to page one", "Positions 8 to 15.")}
    ${listCard(Q.filter((r) => r.position > 7.5 && r.position <= 15 && r.impressions >= 20).sort((a, b2) => b2.impressions - a.impressions).map(qrow), "None right now.", 10)}
    ${prevQ.size ? sec("Rising queries") + listCard(rising.map((r) => row("", esc(r.key), `+${n(r.d)} clicks vs the 28 days before`, n(r.clicks))), "Nothing rising yet.", 10) : ""}
    ${sec("Top queries")}${listCard(Q.slice().sort((a, b2) => b2.clicks - a.clicks).map(qrow), "No search queries yet.", 25)}
    ${sec("Top pages")}${listCard(P.slice().sort((a, b2) => b2.clicks - a.clicks).map(qrow), "No pages yet.", 25)}
    ${rankCard("Countries", "Clicks.", ((s.countries || []) as Row[]).map((r) => ({ name: A3[r.key] || String(r.key).toUpperCase(), value: r.clicks })))}
    ${rankCard("Devices", "Clicks.", ((s.devices || []) as Row[]).map((r) => ({ name: r.key[0] + r.key.slice(1).toLowerCase(), value: r.clicks })))}
    ${(s.sitemaps || []).length ? card(`<div class="k">Sitemaps</div>${(s.sitemaps as Row[]).map((r) => row("", esc(path0(r.path)), `read ${ago(r.lastDownloaded)} · ${n(r.submitted)} URLs`, r.errors ? pill(`${r.errors} errors`, "bad") : r.warnings ? pill(`${r.warnings} warnings`, "warn") : pill("OK", "good"))).join("")}`) : ""}
    ${sec("Bing", "Bing also powers DuckDuckGo and Yahoo.")}${warnBox(b.errors)}
    ${b.daily ? g2(kpi("Bing clicks, 7 days", n(b.last7?.clicks), `${n(b.total?.clicks)} in the period`), kpi("Bing impressions, 7 days", n(b.last7?.impressions), `${n(b.total?.impressions)} in the period`))
      + chart("Bing clicks per day", "", (b.daily || []).slice(-30), "clicks") + sec("Bing queries") + listCard(((b.queries || []) as Row[]).slice().sort((a, b2) => b2.clicks - a.clicks).map(qrow), "No Bing queries yet.", 15) : ""}
    <a class="btn ghost" href="https://search.google.com/search-console/performance/search-analytics?resource_id=${encodeURIComponent(s.site || "")}" target="_blank" rel="noopener">Open Search Console</a>`, sub("#/more", "Search"));
}

const A3: Record<string, string> = { ind: "India", usa: "United States", gbr: "United Kingdom", aus: "Australia", pak: "Pakistan", bgd: "Bangladesh",
  lka: "Sri Lanka", nzl: "New Zealand", zaf: "South Africa", are: "UAE", can: "Canada", sgp: "Singapore", npl: "Nepal", afg: "Afghanistan",
  irl: "Ireland", nld: "Netherlands", deu: "Germany", sau: "Saudi Arabia", qat: "Qatar", omn: "Oman", kwt: "Kuwait", mys: "Malaysia", zwe: "Zimbabwe" };

// ── traffic (Cloudflare) ──
const LIMITS: Record<string, [number, number]> = { lcp: [2500, 4000], inp: [200, 500], cls: [0.1, 0.25], ttfb: [800, 1800], fcp: [1800, 3000] };
const fmtVital = (k: string, v: number | null) => (v == null ? "–" : k === "cls" ? v.toFixed(2) : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);
const vital = (k: string, v: number | null) => { if (v == null) return "–"; const [g, p] = LIMITS[k]; return `${fmtVital(k, v)} ${v <= g ? pill("Good", "good") : v <= p ? pill("Needs work", "warn") : pill("Poor", "bad")}`; };
async function traffic() {
  const t = await api("/api/traffic");
  const rum = t.rum, zone = t.zone as Row[] | null, wk = t.workers as Row[] | null, ag = t.agents, R = (rum?.days || []) as Row[];
  const today = new Date().toISOString().slice(0, 10), from7 = new Date(Date.now() - 7 * DAY).toISOString().slice(0, 10);
  const scripts: Record<string, Row> = {}, perDay: Record<string, number> = {};
  for (const r of wk || []) {
    const s = (scripts[r.script] ||= { today: 0, d7: 0, d30: 0, errors: 0 });
    s.d30 += r.requests; s.errors += r.errors; if (r.day === today) s.today += r.requests; if (r.day >= from7) s.d7 += r.requests;
    perDay[r.day] = (perDay[r.day] || 0) + r.requests;
  }
  const v7 = sumOf(R, "views", -7), vP = sumOf(R, "views", -14, -7), s7 = sumOf(R, "visits", -7), sP = sumOf(R, "visits", -14, -7);
  const req30 = sumOf(zone || [], "requests"), cached30 = sumOf(zone || [], "cached");
  const wToday = Object.values(scripts).reduce((s, x) => s + x.today, 0);
  const vw = (rows: Row[] | undefined) => (rows || []).map((r) => ({ name: r.name, value: r.views }));
  const o = t.vitals?.overall;
  app().innerHTML = page("#/more", "Traffic", "Cloudflare: every visitor, no cookies", `${warnBox(t.errors)}
    ${g2(kpi("Page views, 7 days", rum ? n(v7) : "–", rum ? `${dlt(v7, vP)} ${n(vP)} the week before` : "Web Analytics not connected"), kpi("Visits, 7 days", rum ? n(s7) : "–", rum ? `${dlt(s7, sP)} ${n(sP)} the week before` : ""),
      kpi("Pages per visit", s7 ? (v7 / s7).toFixed(1) : "–", "7 days"), kpi("Unique visitors", n(zone?.at(-2)?.uniques), "yesterday, bots included"),
      kpi("Requests, 30 days", zone ? n(req30) : "–", zone ? `${pct(ratio(cached30, req30))} from cache` : ""), kpi("Data served", zone ? bytes(sumOf(zone, "bytes")) : "–", "30 days"),
      kpi("Threats blocked", zone ? n(sumOf(zone, "threats")) : "–", "30 days"), kpi("Worker requests today", n(wToday), `${pct(wToday / 100000)} of 100,000 free`))}
    ${chart("Page views per day", "Every visitor.", R, "views")}
    ${chart("Visits per day", "", R, "visits")}
    ${rum ? rankCard("Top pages · 7 days", "", vw(rum.pages)) + rankCard("Referrers · 7 days", "Direct visits aren't listed.", vw(rum.referrers)) + rankCard("Countries · 7 days", "", vw(rum.countries)) + rankCard("Devices · 7 days", "", vw(rum.devices)) : ""}
    ${ag ? rankCard("Browsers · 7 days", "", vw(ag.browsers)) + rankCard("Operating systems · 7 days", "", vw(ag.os)) : ""}
    ${t.vitals ? sec("Core Web Vitals", "Real visitors, 7 days, 75th percentile.") + g2(kpi("LCP", o ? vital("lcp", o.lcp) : "–", "loading · good ≤ 2.5 s"), kpi("INP", o ? vital("inp", o.inp) : "–", "responsiveness · ≤ 200 ms"),
      kpi("CLS", o ? vital("cls", o.cls) : "–", "stability · ≤ 0.1"), kpi("TTFB", o ? fmtVital("ttfb", o.ttfb) : "–", o ? `first paint ${fmtVital("fcp", o.fcp)} · ${n(o.samples)} samples` : ""))
      + listCard(((t.vitals.pages || []) as Row[]).slice().sort((a, b) => b.samples - a.samples).map((r) => row("", esc(r.name), `LCP ${fmtVital("lcp", r.lcp)} · INP ${fmtVital("inp", r.inp)} · CLS ${fmtVital("cls", r.cls)}`, n(r.samples))), "No samples yet.", 15) : ""}
    ${zone ? chart("Requests per day", "Pages, data files and the app.", zone, "requests") : ""}
    ${wk ? chart("Worker requests per day", "API, AI connector and this console. 100,000 a day free.", Object.entries(perDay).sort().map(([d, v]) => ({ day: d, v })), "v")
      + card(`<div class="k">Workers</div>${Object.entries(scripts).sort((a, b) => b[1].d30 - a[1].d30).map(([name, v]) => row("", esc(name), `today ${n(v.today)} · 7 days ${n(v.d7)} · errors ${n(v.errors)}${v.d30 ? ` (${pct(v.errors / v.d30, 2)})` : ""}`, n(v.d30))).join("")}`) : ""}`, sub("#/more", "Traffic"));
}

// ── health ──
async function health() {
  const [h, up, m] = await Promise.all([api("/api/health"), api("/api/uptime").catch((e): Row => ({ error: String(e.message) })), api("/api/meters").catch((e): Row => ({ errors: [String(e.message)] }))]);
  const files = h.build?.files as number | undefined;
  const runs = (h.runs || []) as Row[];
  const failing = runs.filter((r) => r.last?.status === "completed" && r.last?.conclusion === "failure");
  const okRun = (r: Row): [string, string] => !r.last ? ["No runs", "free"] : r.last.status !== "completed" ? ["Running", ""] : r.last.conclusion === "success" ? ["Passed", "good"] : r.last.conclusion === "failure" ? ["Failed", "bad"] : [String(r.last.conclusion || "–"), "free"];
  const meters: Row[] = [...(m.meters || []), ...(files != null ? [{ label: "Pages files per deployment", today: files, limit: h.limits?.pagesFiles || 20000, share: files / (h.limits?.pagesFiles || 20000), note: "move data to R2 before 20,000" }] : [])];
  const targets = (up.targets || []) as Row[];
  app().innerHTML = page("#/more", "Health", failing.length ? `${failing.length} failing ${failing.length === 1 ? "workflow" : "workflows"}` : "Every last run passed", `${warnBox(h.errors)}
    ${g2(kpi("Forecasts published", h.data ? ago(h.data.generated) : "–", h.data ? `${n(h.data.upcoming)} upcoming · ${n(h.data.live)} live` : ""),
      kpi("Upcoming without XIs", h.data ? n(h.data.missingXi.length) : "–", "simulated on probable XIs"),
      kpi("Site files", files != null ? n(files) : "–", files != null ? `${pct(files / (h.limits?.pagesFiles || 20000))} of the Pages limit` : ""),
      kpi("Android app", esc(h.app?.version || "–"), h.app ? `build ${esc(h.app.build ?? h.app.versionCode ?? "–")}` : ""))}
    ${up.error ? warnBox([`Uptime: ${up.error}`]) : targets.length ? card(`<div class="h"><span class="k">Uptime</span><small>every 5 min · last ${ago(up.last)}</small></div>${targets.map((t) => `<div class="ut">
      <div class="h"><b>${esc(t.label)}</b>${t.now ? (t.now.up ? pill("Up", "good") : pill(t.now.code ? `Down (${t.now.code === 299 ? "wrong content" : t.now.code})` : "Down", "bad")) : pill("–", "free")}</div>
      <div class="strip">${((t.strip || []) as number[]).map((x) => `<i class="${x ? "ok" : "bad"}"></i>`).join("")}</div>
      <div class="d">${pct(t.uptime24, 2)} 24 h · ${pct(t.uptime7, 2)} 7 d · ${t.p50 == null ? "–" : `${t.p50} ms`} median${(t.incidents || []).length ? ` · last outage ${ago(t.incidents[0].from)} for ${t.incidents[0].checks * 5} min` : ""}</div></div>`).join("")}`) : card(empty("The first uptime checks run within 5 minutes of a deploy."))}
    ${card(`<div class="k">Free-tier meters · today</div><p class="d">Amber at half, red at 80%: act before red.</p>${warnBox(m.errors)}${meters.map((r) => `<div class="mt-r">
      <div class="h"><b>${esc(r.label)}</b><span>${r.today == null ? "–" : n(r.today)} / ${n(r.limit)} ${r.share == null ? "" : pill(pct(r.share), r.share >= 0.8 ? "bad" : r.share >= 0.5 ? "warn" : "good")}</span></div>
      <div class="meter"><i style="width:${Math.min(100, 100 * (r.share || 0)).toFixed(1)}%" class="${(r.share || 0) >= 0.8 ? "bad" : (r.share || 0) >= 0.5 ? "warn" : ""}"></i></div>
      ${r.note || r.peak14 != null ? `<div class="d">${esc(r.note || "")}${r.peak14 != null ? ` · busiest of 14 days ${n(r.peak14)}` : ""}</div>` : ""}</div>`).join("")}`)}
    ${card(`<div class="k">Workflows</div>${runs.length ? runs.map((r) => { const [l, c] = okRun(r); return row(`<span class="st ${c}"></span>`, esc(r.label), `${r.last ? ago(r.last.at) : esc(r.error || "")}${r.failures ? ` · ${r.failures} of the last ${r.of} failed` : ""}${r.lastSuccess ? ` · last success ${ago(r.lastSuccess)}` : ""}`, pill(l, c), r.last?.url || ""); }).join("") : empty("GitHub isn't connected.")}`)}
    ${sec("Upcoming matches without XIs")}${listCard(((h.data?.missingXi || []) as Row[]).map((r) => row("", esc(r.title), `${day(r.date)} ${esc(r.start || "")}`, "")), "Every upcoming match has its XIs.")}
    ${sec("App releases")}${listCard(((h.releases || []) as Row[]).map((r) => row("", esc(r.name || r.tag), day(r.at), n(r.apk))), "No releases found.", 10)}`, sub("#/more", "Health"));
}

// ── accuracy ──
async function accuracy() {
  const a = await api("/api/accuracy"), o = a.overall || {};
  const solid = ((a.competitions || []) as Row[]).filter((c) => c.matches >= 3 && c.accuracy != null).sort((x, y) => y.accuracy - x.accuracy);
  const best = solid[0], worst = solid.length > 1 ? solid.at(-1) : null;
  const months = ((a.months || []) as Row[]).filter((m) => m.accuracy != null), thisM = months.at(-1), lastM = months.at(-2);
  const accRow = (r: Row) => row("", esc(r.key), `${n(r.matches)} matches · favourite won ${pct(r.favourite)} · Brier ${r.brier == null ? "–" : r.brier.toFixed(3)}`, pct(r.accuracy));
  app().innerHTML = page("#/more", "Model accuracy", `Scored after each match · updated ${ago(a.generated)}`, `
    ${g2(kpi("Came true", pct(o.accuracy), `${n(o.hits)} of ${n(o.checks)} checks · ${n(o.matches)} matches`), kpi("Favourite won", pct(o.favourite), `${n(o.favouriteOf)} matches`),
      kpi("Brier score", o.brier == null ? "–" : o.brier.toFixed(3), "0 perfect, 0.25 coin flip"), kpi("Fantasy XI", pct(o.fantasy), "of the ultimate team's points"),
      kpi("This month", thisM ? pct(thisM.accuracy) : "–", thisM && lastM ? `${dlt(thisM.accuracy, lastM.accuracy)} ${pct(lastM.accuracy)} last month` : ""),
      kpi("Strongest", best ? pct(best.accuracy) : "–", best ? `${esc(best.key)} · ${n(best.matches)}` : "needs 3+ matches"),
      kpi("Weakest", worst ? pct(worst.accuracy) : "–", worst ? `${esc(worst.key)} · ${n(worst.matches)}` : "needs 3+ matches"), kpi("Matches", n(o.matches), "scored"))}
    ${chart("Came true by month", "", months.map((m) => ({ key: m.key, v: Math.round(m.accuracy * 1000) / 10 })), "v", "key", (v) => v)}
    ${sec("By format")}${listCard(((a.formats || []) as Row[]).slice().sort((x, y) => y.matches - x.matches).map(accRow), "No data.")}
    ${sec("By competition", "Trust rows with 10 or more matches.")}${listCard(((a.competitions || []) as Row[]).slice().sort((x, y) => y.matches - x.matches).map(accRow), "No data.", 30)}
    ${rankCard("By match-centre tab", "Share of checks that came true.", ((a.tabs || []) as Row[]).map((t) => ({ name: `${t.tab} · ${n(t.checks)}`, value: t.accuracy })), (v) => pct(v))}
    ${sec("Latest matches")}${listCard(((a.recent || []) as Row[]).slice().sort((x, y) => String(y.date).localeCompare(String(x.date))).map((r) => row("", esc(r.title || r.id), `${day(r.date)} · ${esc(r.result || "")}`, pct(r.accuracy))), "No matches yet.", 10)}`, sub("#/more", "Accuracy"));
}

// ── audit log ──
const ACT_NAMES: Record<string, string> = { signin: "Signed in", "request.approve": "Approved request", "request.decline": "Declined request", "key.revoke": "Revoked key",
  "key.plan": "Changed key plan", "user.disable": "Disabled account", "user.enable": "Enabled account", "user.website-plan": "Changed website plan", "user.tier": "Set subscription",
  "user.delete": "Deleted account", "contact.status": "Updated message", "contact.read": "Marked message read / unread", "contact.delete": "Deleted message",
  "application.status": "Updated application", "application.delete": "Deleted application" };
let logF = "";
async function log() {
  const l = await api("/api/log"), E = (l.entries || []) as Row[];
  const admins = [...new Set(E.map((e) => e.email).filter(Boolean))];
  const kinds = counted(E, (e) => e.what);
  const rows = E.filter((e) => !logF || e.what === logF).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  app().innerHTML = page("#/more", "Audit log", "Every sign-in and change from the console", `
    ${g2(kpi("Entries", n(E.length), "the last 200"), kpi("Admins", n(admins.length), esc(admins.join(", ") || "–")))}
    ${rankCard("By action", "Entries can't be edited or removed.", kinds.map((k) => ({ name: ACT_NAMES[k.name] || k.name, value: k.value })))}
    <div class="fl"><select data-logf aria-label="Action"><option value="">All actions</option>${kinds.map((k) => `<option value="${esc(k.name)}"${k.name === logF ? " selected" : ""}>${esc(ACT_NAMES[k.name] || k.name)}</option>`).join("")}</select><span>${n(rows.length)} entries</span></div>
    ${listCard(rows.map((e) => row("", esc(ACT_NAMES[e.what] || e.what), `${esc(e.email || "")} · ${ago(e.at)}${e.done ? ` · ${esc(e.done)}` : e.country ? ` · ${esc(e.country)}` : ""}`, "", e.uid ? `#/account/${encodeURIComponent(e.uid)}` : "")), "Nothing matches.", 100)}`, sub("#/more", "Audit log"));
  app().querySelector<HTMLSelectElement>("[data-logf]")!.onchange = (e) => { logF = (e.target as HTMLSelectElement).value; log(); };
}

// ── settings and alerts ─────────────────────────────────────────────────────────────────────────────────────────────
type Prefs = { ops: boolean; money: boolean; inbox: boolean; digest: boolean; quiet: boolean };
const PREF_LABELS: [keyof Prefs, string, string][] = [
  ["money", "Money", "New subscriptions, free days, failed payments, cancellations"],
  ["inbox", "Inbox", "Upgrade requests, messages and job applications"],
  ["ops", "Operations", "Site, data, API or MCP down; failed workflows"],
  ["digest", "Morning summary", "Yesterday in one line, at 9 am"],
  ["quiet", "Quiet hours", "11 pm to 7 am: only operations alerts get through"],
];
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string | null) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } } };
const b64ToBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

async function settings(email: string) {
  const sub = (() => { try { return JSON.parse(store.get("cs-m-push") || "null"); } catch { return null; } })() as { id: string; prefs: Prefs } | null;
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone;
  const prefs: Prefs = sub?.prefs || { ops: true, money: true, inbox: true, digest: true, quiet: true };
  app().innerHTML = page("#/more", "Settings", esc(email), `
    ${card(`<div class="k">Phone alerts</div>
      ${!supported ? empty("This browser can't show alerts. On iPhone, add the console to the Home Screen first (Share, Add to Home Screen) and open it from there.")
        : sub ? `<p class="d">On for this phone.</p><div class="g2 mt"><button class="btn ghost" data-test>Send a test</button><button class="btn danger" data-off>Turn off</button></div>`
        : `<p class="d">Get an alert on this phone when money comes in, someone writes in, or something breaks.</p><button class="btn mt" data-on>Turn on alerts</button>`}`)}
    ${card(PREF_LABELS.map(([k, l, d]) => `<label class="sw-row"><span class="t"><b>${l}</b><small>${d}</small></span><input type="checkbox" data-pref="${k}" ${prefs[k] ? "checked" : ""} ${sub ? "" : "disabled"}><i class="sw"></i></label>`).join(""), "list")}
    ${!standalone ? card(`<div class="k">Install</div><p class="d">Add this page to your Home Screen to open it like an app: Chrome menu, Add to Home screen (Android) or Share, Add to Home Screen (iPhone).</p>`) : ""}
    <button class="btn danger" data-signout>Sign out</button>
    <p class="foot">Alerts never show full emails or keys. Sessions last 8 hours, then sign in again; alerts keep arriving.</p>`, backTop("Settings", "#/more"));
  const save = (p: Prefs) => store.set("cs-m-push", JSON.stringify({ ...sub, prefs: p }));
  app().querySelector<HTMLElement>("[data-on]")?.addEventListener("click", async () => {
    try {
      if ((await Notification.requestPermission()) !== "granted") return toast("Alerts are blocked for this site in the phone's settings.", true);
      const { key } = await api("/api/push/key");
      const reg = await navigator.serviceWorker.ready;
      const ps = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
      const r = await post("/api/push/subscribe", { endpoint: ps.endpoint, prefs });
      const cache = await caches.open("cs-push");       // the service worker reads its id and token from here
      await cache.put("/m/push-auth", new Response(JSON.stringify({ id: r.id, token: r.token })));
      store.set("cs-m-push", JSON.stringify({ id: r.id, prefs }));
      toast("Alerts are on"); settings(email);
    } catch (e) { toast((e as Error).message || "Couldn't turn alerts on", true); }
  });
  app().querySelector<HTMLElement>("[data-test]")?.addEventListener("click", () => post("/api/push/test", { id: sub!.id }).then(() => toast("Sent. It should arrive in a few seconds.")).catch((e) => toast(e.message, true)));
  app().querySelector<HTMLElement>("[data-off]")?.addEventListener("click", async () => {
    await post("/api/push/unsubscribe", { id: sub!.id }).catch(() => {});
    await (await navigator.serviceWorker.ready).pushManager.getSubscription().then((s) => s?.unsubscribe()).catch(() => {});
    await caches.delete("cs-push"); store.set("cs-m-push", null); toast("Alerts are off"); settings(email);
  });
  app().querySelectorAll<HTMLInputElement>("[data-pref]").forEach((i) => i.onchange = async () => {
    const p = { ...prefs, [i.dataset.pref!]: i.checked } as Prefs;
    await post("/api/push/prefs", { id: sub!.id, prefs: p }).then(() => { save(p); toast("Saved"); }).catch((e) => toast(e.message, true));
  });
  app().querySelector<HTMLElement>("[data-signout]")!.onclick = async () => { await api("/api/session", { method: "DELETE" }).catch(() => {}); location.hash = "#/"; start(); };
}

// ── sign in, routing ────────────────────────────────────────────────────────────────────────────────────────────────
function signInScreen(msg = "") {
  app().innerHTML = `<div class="signin">${LOCKUP}<div class="sub">ADMIN CONSOLE</div>
    <p>Revenue, accounts, the inbox and the data pipeline, on your phone.</p>
    <button class="btn google" data-go><svg viewBox="0 0 24 24" width="18" height="18"><path fill="#4285F4" d="M22 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.6a4.8 4.8 0 0 1-2.1 3.1v2.6h3.4c2-1.8 3.1-4.5 3.1-7.5z"/><path fill="#34A853" d="M12 22c2.8 0 5.2-.9 6.9-2.5l-3.4-2.6c-.9.6-2.1 1-3.5 1-2.7 0-5-1.8-5.8-4.3H2.7v2.7A10 10 0 0 0 12 22z"/><path fill="#FBBC05" d="M6.2 13.6a6 6 0 0 1 0-3.8V7.1H2.7a10 10 0 0 0 0 9.2z"/><path fill="#EA4335" d="M12 6c1.5 0 2.9.5 4 1.5l3-3A10 10 0 0 0 2.7 7.1l3.5 2.7C7 7.8 9.3 6 12 6z"/></svg>Continue with Google</button>
    ${msg ? `<p class="err">${esc(msg)}</p>` : ""}<p class="note">Admin accounts only. Every sign-in is recorded in the audit log.</p></div>`;
  app().querySelector<HTMLElement>("[data-go]")!.onclick = async () => {
    try {
      const auth = initializeAuth(initializeApp(CONFIG, "m"), { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });
      const cred = await signInWithPopup(auth, new GoogleAuthProvider().setCustomParameters({ prompt: "select_account" }));
      const idToken = await cred.user.getIdToken();
      await signOut(auth).catch(() => {});
      await post("/api/session", { idToken });
      start();
    } catch (e) { signInScreen((e as Error).message.replace(/^Firebase: /, "")); }
  };
}

let me = "";
async function route() {
  const [, a = "", b = "", c = ""] = (location.hash || "#/").slice(1).split("/");
  window.scrollTo(0, 0);
  try {
    const R: Record<string, () => Promise<unknown>> = { revenue, accounts, more, users, keys, usage, app: appPage, product, ux, search, traffic, health, accuracy, log,
      ops: health, account: () => (b ? account(decodeURIComponent(b)) : accounts()), inbox: () => inbox(b || "messages", c), requests: () => requests(b || "pending"),
      payments: () => payments(b), settings: () => settings(me) };
    if (R[a]) await R[a]();
    else await home();
  } catch (e) {
    if (e instanceof SignedOut) return signInScreen();
    app().innerHTML = page("", "Couldn't load", "", card(`<p class="err">${esc((e as Error).message)}</p><button class="btn mt" onclick="location.reload()">Try again</button>`));
  }
}
function toast(t: string, bad = false) {
  const el = document.createElement("div");
  el.className = `toast${bad ? " bad" : ""}`; el.textContent = t;
  document.body.appendChild(el); setTimeout(() => el.remove(), 3200);
}
document.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const r = t.closest<HTMLElement>("[data-range]");
  if (r) { range = Number(r.dataset.range); store.set("cs-m-range", String(range)); home(); }
  const f = t.closest<HTMLElement>("[data-filter]");
  if (f) { filter = f.dataset.filter!; accounts(); }
  const d = t.closest<HTMLElement>("[data-do]");
  if (d) { e.preventDefault(); e.stopPropagation(); doAct(JSON.parse(d.dataset.do!), d.dataset.q || "", d.dataset.note === "1"); return; }
  if (t.closest("[data-refresh]")) post("/api/refresh", {}).then(() => { snap = null; home(); toast("Refreshed"); }).catch((x) => toast(x.message, true));
});
async function start() {
  try { const s = await api("/api/session"); me = s.email; } catch { return signInScreen(); }
  window.onhashchange = route;
  route();
}
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/m/sw.js", { scope: "/m/" }).catch(() => {});
start();
