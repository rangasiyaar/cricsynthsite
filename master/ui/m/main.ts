// CricSynthesis Console as a phone app (master.cricsynthesis.in/m/): an installable web app over the same /api as the
// console, behind the same admin session. Five tabs (Home, Revenue, Accounts, Inbox, Operations) plus Settings, where
// phone alerts are switched on (push.ts on the Worker; public/m/sw.js shows them).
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
  ops: ic('<path d="M3 12h4l3-8 4 16 3-8h4"/>'),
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
                                                  ["#/inbox", "Inbox", "inbox"], ["#/ops", "Operations", "ops"]];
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
const planName = (p: string) => ({ "api-plus": "API Plus", business: "Business", pro: "Pro" } as Row)[p] || String(p).replace(/-/g, " ");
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

let filter = "all", query = "";
async function accounts() {
  const s = await snapshot(), U = (s.users as Row[]).slice().sort((a, b) => at(b.lastSeen) - at(a.lastSeen));
  const F: Record<string, (u: Row) => boolean> = { all: () => true, pro: (u) => u.tier === "pro" && u.paid, apiplus: (u) => u.tier === "api-plus",
    trial: (u) => u.tag === "trial", free: (u) => !u.tier || u.tier === "free" };
  const L: Record<string, string> = { all: "All", pro: "Pro", apiplus: "API Plus", trial: "Free day", free: "Free" };
  const q = query.trim().toLowerCase(), list = U.filter(F[filter]).filter((u) => !q || String(u.email || "").toLowerCase().includes(q) || u.uid.toLowerCase().startsWith(q));
  const active30 = U.filter((u) => at(u.lastSeen) >= Date.now() - 30 * DAY).length;
  app().innerHTML = page("#/accounts", "Accounts", `${n(U.length)} accounts · ${n(active30)} active in 30 days`, `
    <label class="search">${I.search}<input type="search" placeholder="Search email or account ID" value="${esc(query)}" data-q></label>
    <div class="chips">${Object.keys(F).map((k) => `<button data-filter="${k}" class="${k === filter ? "on" : ""}">${L[k]}<i>${n(U.filter(F[k]).length)}</i></button>`).join("")}</div>
    ${card(list.length ? list.slice(0, 60).map((u) => row(av(u.email || u.uid), esc(u.email || u.uid), `${ago(u.lastSeen)}${where(u) ? ` · ${where(u)}` : ""}`, planPill(u), `#/account/${u.uid}`)).join("")
      + (list.length > 60 ? `<p class="empty">Showing 60 of ${n(list.length)}. Search to narrow it down.</p>` : "") : empty("No accounts match."), "list")}`);
  const input = app().querySelector<HTMLInputElement>("[data-q]")!;
  input.addEventListener("input", () => { query = input.value; clearTimeout((input as any)._t); (input as any)._t = setTimeout(() => accounts().then(() => { const i = app().querySelector<HTMLInputElement>("[data-q]")!; i.focus(); i.setSelectionRange(i.value.length, i.value.length); }), 250); });
}

async function account(uid: string) {
  const p = await api(`/api/user?uid=${encodeURIComponent(uid)}`), u = p.user as Row, sub = p.services?.subscription || {};
  const series = ((p.usage?.series || []) as Row[]).slice(-30).map((r) => Number(r.total || 0));
  const bill = p.services?.website?.billing;
  const reqs = ((p.requests || []) as Row[]).filter((r) => r.status === "pending");
  app().innerHTML = page("#/accounts", "", "", `
    <div class="who">${av(u.email || uid)}<div><div class="name">${esc(u.email || uid)}</div><div class="pills">${planPill(u)}${u.disabled ? pill("Disabled", "bad") : ""}</div></div></div>
    ${reqs.map((r) => card(`<div class="h">${pill("Request", "warn")}<small>${ago(r.created)}</small></div><div class="name sm">${esc(planName(r.plan))}</div>
      <div class="d">${r.volume ? `${esc(r.volume)} calls a day` : ""}${r.note ? ` · ${esc(r.note)}` : ""}</div>
      <div class="g2 mt"><button class="btn" data-act="request.approve" data-plan="${esc(r.plan)}">Approve</button><button class="btn ghost" data-act="request.decline" data-plan="${esc(r.plan)}">Decline</button></div>`)).join("")}
    ${card(`<div class="kv"><span>Joined</span><b>${day(u.created)}</b></div><div class="kv"><span>Last seen</span><b>${ago(u.lastSeen)}${p.activity?.appVersion ? ` · app ${esc(p.activity.appVersion)}` : ""}</b></div>
      <div class="kv"><span>Place</span><b>${esc([p.activity?.place?.city, p.activity?.place?.country].filter(Boolean).join(", ") || "–")}</b></div>
      <div class="kv"><span>Plan</span><b>${esc(sub.name || "Free")}${sub.until ? ` · until ${day(sub.until)}` : ""}</b></div>
      ${bill ? `<div class="kv"><span>Pro billing</span><b>${esc(bill.status || "–")}${bill.billing ? ` · ${esc(bill.billing)}` : ""}${bill.cancelAtEnd ? " · cancelling" : ""}</b></div>` : ""}`)}
    ${card(`<div class="h"><span class="k">API calls · 30 days</span><b class="num">${n(p.usage?.calls30)}</b></div>${spark(series)}<div class="d">Daily limit ${n(p.services?.api?.limit)} · today ${n(p.usage?.today)}</div>`)}
    ${card(`<div class="k">Keys</div>${(p.keys || []).length ? (p.keys as Row[]).map((k) => row("", `${esc(k.name)} <code>${esc(k.prefix)}…</code>`, k.lastUsed ? `Used ${ago(k.lastUsed)}` : "Never used",
      k.revoked ? pill("Revoked", "bad") : `<button class="pill bad" data-revoke="${esc(k.slot)}">Revoke</button>`)).join("") : empty("No keys.")}`)}
    <div class="g2"><a class="btn ghost" href="mailto:${esc(u.email || "")}">Email</a><a class="btn ghost" href="/#/user/${encodeURIComponent(uid)}" target="_blank" rel="noopener">Open on web</a></div>
    <p class="foot">Plan changes and deleting an account stay on the web console.</p>`, backTop("Account", "#/accounts"));
  app().querySelectorAll<HTMLButtonElement>("[data-act]").forEach((b) => b.onclick = async () => {
    if (!confirm(`${b.dataset.act === "request.approve" ? "Approve" : "Decline"} this request? The account is emailed.`)) return;
    await act({ type: b.dataset.act, uid, plan: b.dataset.plan }); account(uid);
  });
  app().querySelectorAll<HTMLButtonElement>("[data-revoke]").forEach((b) => b.onclick = async () => {
    if (!confirm("Revoke this key? Apps using it stop working at once.")) return;
    await act({ type: "key.revoke", uid, slot: b.dataset.revoke }); account(uid);
  });
}
async function act(a: Row) {
  try { await post("/api/action", a); snap = null; toast("Done"); } catch (e) { toast((e as Error).message, true); throw e; }
}

async function inbox(tab = "messages") {
  const [s, m, ap] = await Promise.all([snapshot(), api("/api/messages").catch(() => ({ messages: [] })), api("/api/applications").catch(() => ({ applications: [] }))]);
  const reqs = ((s.requests || []) as Row[]).filter((r) => r.status === "pending");
  const msgs = ((m.messages || []) as Row[]), newMsgs = msgs.filter((x) => x.status === "new");
  const apps = ((ap.applications || []) as Row[]), openApps = apps.filter((a) => ["new", "reviewing"].includes(a.status));
  inboxCount = reqs.length + newMsgs.length + openApps.length;
  const tabs: [string, string, number][] = [["requests", "Requests", reqs.length], ["messages", "Messages", newMsgs.length], ["applications", "Jobs", openApps.length]];
  let body = "";
  if (tab === "requests") body = reqs.length ? card(reqs.map((r) => row(av(r.email || "?"), `${esc(planName(r.plan))} request`, `${esc(r.email || "")} · ${r.volume ? `${esc(r.volume)} calls a day · ` : ""}${ago(r.created)}`, pill("Review", "warn"), `#/account/${r.uid}`)).join(""), "list") : card(empty("No upgrade requests waiting."));
  if (tab === "messages") body = msgs.length ? msgs.slice(0, 30).map((x) => card(`<div class="h">${pill(x.status === "new" ? "New" : x.status === "replied" ? "Replied" : "Closed", x.status === "new" ? "warn" : x.status === "replied" ? "good" : "free")}<small>${ago(x.at)}</small></div>
      <div class="name sm">${esc(x.topic || "Message")}</div><div class="d">${esc(x.name || "")}${x.company ? ` · ${esc(x.company)}` : ""} · ${esc(x.email || "")}</div>
      <p class="msg">${esc(String(x.message || "")).slice(0, 600)}</p>
      <div class="g2 mt"><a class="btn" href="mailto:${esc(x.email)}?subject=${encodeURIComponent(`Re: ${x.topic || "your message"}`)}" data-replied="${esc(x.id)}">Reply</a>
        ${x.status === "closed" ? `<button class="btn ghost" data-status="new" data-id="${esc(x.id)}">Reopen</button>` : `<button class="btn ghost" data-status="closed" data-id="${esc(x.id)}">Close</button>`}</div>`)).join("") : card(empty("No messages."));
  if (tab === "applications") body = apps.length ? card(apps.slice(0, 40).map((a) => row(av(a.name || "?"), esc(a.name || "Applicant"), `${esc(a.jobTitle || a.job || "")} · ${esc(a.city || "")} · ${ago(a.at)}`,
      pill(String(a.status).replace(/^\w/, (c) => c.toUpperCase()), a.status === "new" ? "warn" : a.status === "declined" ? "free" : "good"), `/#/applications`)).join(""), "list") + `<p class="foot">Open an application on the web console to read it in full and download the resume.</p>` : card(empty("No applications."));
  app().innerHTML = page("#/inbox", "Inbox", inboxCount ? `${inboxCount} waiting` : "All clear",
    `<div class="seg">${tabs.map(([k, l, c]) => `<a href="#/inbox/${k}" class="${k === tab ? "on" : ""}">${l}${c ? ` ${c}` : ""}</a>`).join("")}</div>${body}`);
  app().querySelectorAll<HTMLElement>("[data-status]").forEach((b) => b.onclick = async () => { await act({ type: "contact.status", id: b.dataset.id, status: b.dataset.status }); inbox(tab); });
  app().querySelectorAll<HTMLElement>("[data-replied]").forEach((b) => b.addEventListener("click", () => { act({ type: "contact.status", id: b.dataset.replied, status: "replied" }).catch(() => {}); }));
}

async function ops() {
  const [h, up, acc, log] = await Promise.all([api("/api/health").catch(() => null), api("/api/uptime").catch(() => null),
                                               api("/api/accuracy").catch(() => null), api("/api/log").catch(() => null)]);
  const runs = ((h?.runs || []) as Row[]).filter((r) => r.last);
  const targets = ((up?.targets || []) as Row[]);
  const okRun = (r: Row) => r.last.status !== "completed" ? ["Running", "info"] : r.last.conclusion === "success" ? ["OK", "good"] : r.last.conclusion === "failure" ? ["Failed", "bad"] : [String(r.last.conclusion || "–"), "free"];
  const o = acc?.overall || {};
  app().innerHTML = page("#/ops", "Operations", "Everything that runs without you", `
    ${targets.length ? card(`<div class="k">Live checks</div>${targets.map((t) => { const ok = t.now ? t.now.up : true; return row(`<span class="st ${ok ? "good" : "bad"}"></span>`, esc(t.label), `${t.uptime24 != null ? `${pct(t.uptime24, 1)} up in 24 h` : "No checks yet"}${t.p50 ? ` · ${n(t.p50)} ms` : ""}`, pill(t.now ? (ok ? "Up" : "Down") : "–", t.now ? (ok ? "good" : "bad") : "free")); }).join("")}`) : ""}
    ${card(`<div class="k">Workflows</div>${runs.length ? runs.map((r) => { const [l, c] = okRun(r); return row(`<span class="st ${c}"></span>`, esc(r.label), `${ago(r.last.at)}${r.failures ? ` · ${r.failures} of the last ${r.of} failed` : ""}`, pill(l, c), r.last.url); }).join("") : empty(h?.errors?.[0] || "No workflow data (the GH_TOKEN secret isn't set).")}`)}
    ${o.matches ? `<div class="g2">${kpi("Favourite won", pct(o.favourite), `${n(o.favouriteOf)} decided matches`)}${kpi("Calls right", pct(o.accuracy), `${n(o.hits)} of ${n(o.checks)} checks`)}</div>` : ""}
    ${card(`<div class="h"><span class="k">Audit log</span><a href="/#/log" target="_blank" rel="noopener">All</a></div>${((log?.entries || []) as Row[]).slice(0, 8).map((e) => row("", esc(e.done || e.what), `${esc(e.email || "")} · ${ago(e.at)}`, "")).join("") || empty("Nothing logged yet.")}`)}`);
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
  app().innerHTML = page("", "Settings", esc(email), `
    ${card(`<div class="k">Phone alerts</div>
      ${!supported ? empty("This browser can't show alerts. On iPhone, add the console to the Home Screen first (Share, Add to Home Screen) and open it from there.")
        : sub ? `<p class="d">On for this phone.</p><div class="g2 mt"><button class="btn ghost" data-test>Send a test</button><button class="btn danger" data-off>Turn off</button></div>`
        : `<p class="d">Get an alert on this phone when money comes in, someone writes in, or something breaks.</p><button class="btn mt" data-on>Turn on alerts</button>`}`)}
    ${card(PREF_LABELS.map(([k, l, d]) => `<label class="sw-row"><span class="t"><b>${l}</b><small>${d}</small></span><input type="checkbox" data-pref="${k}" ${prefs[k] ? "checked" : ""} ${sub ? "" : "disabled"}><i class="sw"></i></label>`).join(""), "list")}
    ${!standalone ? card(`<div class="k">Install</div><p class="d">Add this page to your Home Screen to open it like an app: Chrome menu, Add to Home screen (Android) or Share, Add to Home Screen (iPhone).</p>`) : ""}
    <button class="btn danger" data-signout>Sign out</button>
    <p class="foot">Alerts never show full emails or keys. Sessions last 8 hours, then sign in again; alerts keep arriving.</p>`, backTop("Settings", "#/"));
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
  const [, a = "", b = ""] = (location.hash || "#/").slice(1).split("/");
  window.scrollTo(0, 0);
  try {
    if (a === "revenue") await revenue();
    else if (a === "accounts") await accounts();
    else if (a === "account" && b) await account(b);
    else if (a === "inbox") await inbox(b || "messages");
    else if (a === "ops") await ops();
    else if (a === "settings") await settings(me);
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
  if (t.closest("[data-refresh]")) post("/api/refresh", {}).then(() => { snap = null; home(); toast("Refreshed"); }).catch((x) => toast(x.message, true));
});
async function start() {
  try { const s = await api("/api/session"); me = s.email; } catch { return signInScreen(); }
  window.onhashchange = route;
  route();
}
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/m/sw.js", { scope: "/m/" }).catch(() => {});
start();
