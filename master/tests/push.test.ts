// Phone alerts (src/push.ts): what turns into an alert, quiet hours, masking, VAPID signing, and the pending-alerts gate.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Doc } from "../src/gcp.ts";
import worker from "../src/index.ts";
import { billSig, DEFAULT_PREFS, deliver, digestText, fromApplications, fromBilling, fromMessages, fromRequests, fromRuns, fromUptime,
         mask, okEndpoint, parsePrefs, quietNow, vapidHeader, wants, type Alert } from "../src/push.ts";

const now = new Date("2026-12-08T09:00:00Z");      // 2:30 pm in India
const night = new Date("2026-12-08T19:00:00Z");    // 12:30 am in India
const doc = (path: string, f: Record<string, unknown>): Doc => ({ _path: path, _id: path.split("/").pop()!, ...f });

test("emails are masked on the lock screen", () => {
  assert.equal(mask("rahul.sharma@gmail.com"), "r•••@gmail.com");
  assert.equal(mask(""), "an account");
  assert.equal(mask(null), "an account");
});

test("quiet hours hold everything but operations, and switches are respected", () => {
  const a = (cat: Alert["cat"]): Alert => ({ cat, title: "t", body: "b", url: "#/", tag: "x", at: "" });
  assert.equal(quietNow(night), true);
  assert.equal(quietNow(now), false);
  assert.equal(wants(DEFAULT_PREFS, a("money"), night), false);
  assert.equal(wants(DEFAULT_PREFS, a("ops"), night), true);
  assert.equal(wants({ ...DEFAULT_PREFS, quiet: false }, a("money"), night), true);
  assert.equal(wants({ ...DEFAULT_PREFS, inbox: false }, a("inbox"), now), false);
  assert.deepEqual(parsePrefs('{"money":false,"evil":1}'), { ...DEFAULT_PREFS, money: false });
  assert.deepEqual(parsePrefs("not json"), DEFAULT_PREFS);
});

test("only known push services are accepted", () => {
  assert.ok(okEndpoint("https://fcm.googleapis.com/fcm/send/abc"));
  assert.ok(okEndpoint("https://web.push.apple.com/QGx"));
  assert.ok(!okEndpoint("https://evil.example.com/push"));
  assert.ok(!okEndpoint("http://fcm.googleapis.com/x"));
});

test("new messages, API requests and applications after the watermark", () => {
  const rows = [{ _id: "m1", at: "2026-12-08T08:00:00Z", topic: "Support", message: "Can't see Pro tabs" },
                { _id: "m2", at: "2026-12-08T08:30:00Z", topic: "API Plus", company: "Media Co", message: "40k calls a day" },
                { _id: "m0", at: "2026-12-07T08:00:00Z", topic: "Old", message: "x" }];
  const a = fromMessages(rows, "2026-12-08T00:00:00Z", now);
  assert.deepEqual(a.map((x) => x.title), ["New message", "API request"]);
  assert.match(a[1].body, /^Media Co/);
  assert.equal(fromApplications([{ _id: "a1", at: "2026-12-08T08:00:00Z", jobTitle: "Data analyst" }], "2026-12-08T00:00:00Z", now)[0].body, "Data analyst");
});

test("upgrade requests alert once while pending", () => {
  const docs = [doc("users/u1/requests/api-plus", { status: "pending", volume: "40,000" })];
  const r1 = fromRequests(docs, {}, { u1: "boss@media.in" }, now);
  assert.equal(r1.alerts.length, 1);
  assert.equal(r1.alerts[0].title, "API Plus request");
  assert.match(r1.alerts[0].body, /b•••@media\.in · 40,000 calls a day/);
  assert.equal(fromRequests(docs, r1.seen, {}, now).alerts.length, 0);
});

test("Pro subscriptions: free day, paid, failed, cancelled; the first read only learns", () => {
  const pro = (f: Record<string, unknown>) => doc("users/u1/billing/pro", f);
  const emails = { u1: "anita@gmail.com" };
  assert.equal(fromBilling([pro({ status: "trial" })], {}, emails, now).alerts.length, 0);                       // first read
  const seen = { u0: "active|3|false", u1: "none|0|false" };
  const t = fromBilling([pro({ status: "trial", billing: "monthly" })], seen, emails, now);
  assert.equal(t.alerts[0].title, "Free day started");
  const paid = fromBilling([pro({ status: "active", paidCount: 1, billing: "yearly" })], { ...seen, u1: billSig({ status: "trial", paidCount: 0 }) }, emails, now);
  assert.equal(paid.alerts[0].title, "Free day → paid");
  assert.match(paid.alerts[0].body, /a•••@gmail\.com · Pro yearly · ₹3,769/);
  assert.equal(paid.counts.revenue, 3769);
  const failed = fromBilling([pro({ status: "past_due", paidCount: 2 })], { ...seen, u1: "active|2|false" }, emails, now);
  assert.equal(failed.alerts[0].title, "Payment failed");
  const cancel = fromBilling([pro({ status: "active", paidCount: 2, cancelAtEnd: true, cancelReason: "Too pricey" })], { ...seen, u1: "active|2|false" }, emails, now);
  assert.equal(cancel.alerts[0].title, "Pro cancelled");
  assert.match(cancel.alerts[0].body, /Too pricey/);
  assert.equal(fromBilling([pro({ status: "active", paidCount: 2 })], { ...seen, u1: "active|2|false" }, emails, now).alerts.length, 0);   // unchanged
});

test("uptime: down after two failed checks, back on the first good one", () => {
  const L = ["Website", "API"];
  let s = fromUptime([200, 0], L, {}, now);
  assert.equal(s.alerts.length, 0);
  s = fromUptime([200, 503], L, s.down, now);
  assert.deepEqual(s.alerts.map((a) => a.title), ["API is down"]);
  assert.match(s.alerts[0].body, /HTTP 503/);
  s = fromUptime([200, 503], L, s.down, now);
  assert.equal(s.alerts.length, 0);                                   // alerted once
  s = fromUptime([200, 200], L, s.down, now);
  assert.deepEqual(s.alerts.map((a) => a.title), ["API is back"]);
});

test("workflows: a failed run alerts, then the first success after it", () => {
  const run = (id: string, conclusion: string | null) => [{ label: "Nightly publish", id, conclusion, url: "https://github.com/x" }];
  let r = fromRuns(run("1", "success"), {}, now);
  assert.equal(r.alerts.length, 0);                                   // first look learns
  r = fromRuns(run("2", null), r.seen, now);
  assert.equal(r.alerts.length, 0);                                   // still running
  r = fromRuns(run("2", "failure"), r.seen, now);
  assert.equal(r.alerts[0].title, "Nightly publish failed");
  r = fromRuns(run("2", "failure"), r.seen, now);
  assert.equal(r.alerts.length, 0);
  r = fromRuns(run("3", "success"), r.seen, now);
  assert.equal(r.alerts[0].title, "Nightly publish recovered");
});

test("the morning summary reads like a sentence", () => {
  assert.equal(digestText({ newPaid: 2, revenue: 698 }, 41, 3, true), "41 new accounts · 2 new Pro · ₹698 collected · 3 waiting in the inbox · all systems OK");
  assert.equal(digestText({}, 5, 0, false), "5 new accounts · inbox clear · check Operations");
});

test("VAPID header: ES256 JWT for the push service's origin, verifiable with the public key", async () => {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey) as ArrayBuffer);
  const pub = Buffer.from(raw).toString("base64url");
  const h = await vapidHeader({ key: pair.privateKey, pub }, "https://fcm.googleapis.com/fcm/send/abc", now.getTime());
  const [, t, k] = h.match(/^vapid t=([^,]+), k=(.+)$/)!;
  assert.equal(k, pub);
  const [head, body, sig] = t.split(".");
  const claims = JSON.parse(Buffer.from(body, "base64url").toString());
  assert.equal(claims.aud, "https://fcm.googleapis.com");
  assert.ok(claims.exp > now.getTime() / 1000);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pair.publicKey, Buffer.from(sig, "base64url"), new TextEncoder().encode(`${head}.${body}`)));
});

test("deliver queues only wanted alerts, wakes the phone and drops gone subscriptions", async () => {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  const v = { key: pair.privateKey, pub: "x" };
  const writes: Record<string, unknown>[] = [], removed: string[] = [], posts: string[] = [];
  const g: any = { patch: async (p: string, d: Record<string, unknown>) => { writes.push({ p, ...d }); }, remove: async (p: string) => { removed.push(p); } };
  const subs = [{ id: "a", endpoint: "https://fcm.googleapis.com/a", tokenHash: "", email: "", prefs: DEFAULT_PREFS, queue: [] },
                { id: "b", endpoint: "https://fcm.googleapis.com/b", tokenHash: "", email: "", prefs: { ...DEFAULT_PREFS, money: false }, queue: [] },
                { id: "c", endpoint: "https://fcm.googleapis.com/c", tokenHash: "", email: "", prefs: DEFAULT_PREFS, queue: [] }];
  const fetcher: any = async (url: string) => { posts.push(url); return new Response(null, { status: url.endsWith("/c") ? 410 : 201 }); };
  const sent = await deliver(g, v, subs, [{ cat: "money", title: "New Pro subscription", body: "", url: "#/", tag: "t", at: "" }], now, fetcher);
  assert.equal(sent, 1);
  assert.deepEqual(posts, ["https://fcm.googleapis.com/a", "https://fcm.googleapis.com/c"]);   // b turned money off
  assert.deepEqual(removed, ["adminPushSubs/c"]);
  assert.equal(JSON.parse(String(writes[0].queue)).length, 1);
});

test("push endpoints: pending needs a known phone; the rest need the session", async () => {
  const env: any = { ADMIN_EMAILS: "boss@example.com", SESSION_SECRET: "s", GOOGLE_SA: JSON.stringify({ project_id: "p", client_email: "x", private_key: "y" }),
                     ASSETS: { fetch: async () => new Response("") } };
  assert.equal((await worker.fetch(new Request("https://master.test/api/push/pending?id=nope&token=t"), env)).status, 403);
  for (const p of ["/api/push/key", "/api/push/subscribe", "/api/push/test"])
    assert.equal((await worker.fetch(new Request(`https://master.test${p}`, { method: p.endsWith("key") ? "GET" : "POST" }), env)).status, 401, p);
});

test("assetlinks.json names the console app and only well-formed fingerprints", async () => {
  const fp = Array.from({ length: 32 }, (_, i) => (i * 7 % 256).toString(16).padStart(2, "0").toUpperCase()).join(":");
  const env: any = { TWA_SHA256: `${fp}, not-a-print`, ASSETS: { fetch: async () => new Response("") } };
  const r = await worker.fetch(new Request("https://master.test/.well-known/assetlinks.json"), env);
  assert.equal(r.status, 200);
  const j = await r.json() as any[];
  assert.equal(j[0].target.package_name, "in.cricsynthesis.console");
  assert.deepEqual(j[0].target.sha256_cert_fingerprints, [fp]);
  const none = await worker.fetch(new Request("https://master.test/.well-known/assetlinks.json"), { ...env, TWA_SHA256: "" });
  assert.deepEqual(await none.json(), []);
});
