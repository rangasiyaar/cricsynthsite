// Read-only (run by .github/workflows/trial-reminders.yml): the "your free day ends tonight" reminders of the last N
// days. billingCron (edge/src/billing.ts) records each on users/{uid}/billing/pro as mailTrialEnding = the subscription
// id, and sends it in the 8 hours before the free day ends (trialEnd), so the sending time is within that window.
// Prints a short account id (look the account up on the console's Users page), plan, when the free day ended and the
// subscription's status now. No names or emails. Changes nothing.
import { Google } from "../src/gcp.ts";

const env = process.env;
if (!env.GOOGLE_SA) throw new Error("Needs GOOGLE_SA");
const days = Number(env.DAYS || 3);
const g = new Google(env.GOOGLE_SA);
const now = Date.now(), from = now - days * 86400_000;
const t = (v: unknown) => (v == null ? NaN : typeof v === "number" ? v : Date.parse(String(v)));
const fmt = (ms: number) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 16).replace("T", " ") + " IST";
const rows = (await g.group("billing"))
  .filter((d) => d._id === "pro" && d.mailTrialEnding && d._path.startsWith("users/"))
  .map((d) => ({ uid: d._path.split("/")[1], d, end: t(d.trialEnd) }))
  .filter((r) => Number.isFinite(r.end) && r.end - 8 * 3600_000 <= now && r.end >= from)
  .sort((a, b) => a.end - b.end);
console.log(`Free-day reminders for free days ending ${fmt(from)} to now: ${rows.length}`);
console.log("");
console.log("| # | Account | Plan | Free day ended (reminder sent in the 8 h before) | Status now | Same subscription |");
console.log("|---|---|---|---|---|---|");
rows.forEach((r, i) => {
  console.log(`| ${i + 1} | ${r.uid.slice(0, 6)}… | ${r.d.billing ?? "monthly"} | ${fmt(r.end)} | ${r.d.status ?? "?"} | ${r.d.mailTrialEnding === r.d.subscriptionId ? "yes" : "no, a newer one since"} |`);
});
