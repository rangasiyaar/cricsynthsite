// Read-only Google Analytics 4 pull for an audit (run by .github/workflows/ga-report.yml): the last 28 days and the 28
// before, by day, channel, source / medium, landing page, page, device, country, platform (web / Android app), new v
// returning, and every event (the product events from lib/analytics.ts, key events included), plus the event
// parameters we send where GA4 has them registered. Uses the console's service account (a Viewer on the property).
// Writes ga-report.json: counts only, no user ids or personal data.
import { writeFileSync } from "node:fs";
import { Google } from "../master/src/gcp.ts";

const env = process.env;
if (!env.GOOGLE_SA) throw new Error("Needs GOOGLE_SA");
const P = env.GA_PROPERTY || "564813945";
const g = new Google(env.GOOGLE_SA);
const errors: string[] = [];
const now = [{ startDate: "27daysAgo", endDate: "today" }], before = [{ startDate: "55daysAgo", endDate: "28daysAgo" }];
type Rows = { dims: string[]; mets: number[] }[];
async function rep(name: string, dims: string[], mets: string[], dateRanges = now, limit = 250, extra: object = {}): Promise<Rows | null> {
  try {
    const r = await g.ga(P, "runReport", { dateRanges, dimensions: dims.map((n) => ({ name: n })), metrics: mets.map((n) => ({ name: n })),
      limit, orderBys: [{ metric: { metricName: mets[0] }, desc: true }], ...extra });
    return (r.rows || []).map((x: any) => ({ dims: (x.dimensionValues || []).map((v: any) => v.value), mets: (x.metricValues || []).map((v: any) => Number(v.value)) }));
  } catch (e) { errors.push(`${name}: ${String((e as Error).message).slice(0, 300)}`); return null; }
}
const T = ["activeUsers", "newUsers", "sessions", "engagedSessions", "engagementRate", "averageSessionDuration", "screenPageViews", "eventCount", "keyEvents"];
const S = ["sessions", "activeUsers", "engagementRate", "averageSessionDuration", "keyEvents"];
const out: any = { built: new Date().toISOString(), property: P, metrics: { totals: T, sessions: S } };
out.totals = await rep("totals", [], T);
out.totalsBefore = await rep("totals before", [], T, before);
out.daily = await rep("daily", ["date"], ["activeUsers", "sessions", "screenPageViews", "keyEvents"], [{ startDate: "89daysAgo", endDate: "today" }], 100,
  { orderBys: [{ dimension: { dimensionName: "date" } }] });
out.platform = await rep("platform", ["platform"], S);
out.stream = await rep("stream", ["streamName"], S);
out.channels = await rep("channels", ["sessionDefaultChannelGroup"], S);
out.channelsBefore = await rep("channels before", ["sessionDefaultChannelGroup"], S, before);
out.sources = await rep("sources", ["sessionSourceMedium"], S, now, 60);
out.landing = await rep("landing", ["landingPage"], S, now, 150);
out.landingBefore = await rep("landing before", ["landingPage"], S, before, 150);
out.pages = await rep("pages", ["pagePath"], ["screenPageViews", "activeUsers", "userEngagementDuration", "keyEvents"], now, 200);
out.devices = await rep("devices", ["deviceCategory"], S);
out.os = await rep("os", ["operatingSystem"], S, now, 10);
out.countries = await rep("countries", ["country"], S, now, 20);
out.cities = await rep("cities", ["city"], S, now, 20);
out.newReturning = await rep("new v returning", ["newVsReturning"], S);
out.events = await rep("events", ["eventName"], ["eventCount", "totalUsers"], now, 100);
out.eventsBefore = await rep("events before", ["eventName"], ["eventCount", "totalUsers"], before, 100);
out.keyEvents = await rep("key events", ["eventName"], ["keyEvents"], now, 30);
out.eventsByPage = await rep("events by page", ["eventName", "pagePath"], ["eventCount"], now, 400,
  { dimensionFilter: { filter: { fieldName: "eventName", inListFilter: { values: ["paywall_view", "pro_cta", "sign_up", "login", "begin_checkout", "purchase", "lab_run", "scroll"] } } } });
out.eventsByChannel = await rep("events by channel", ["eventName", "sessionDefaultChannelGroup"], ["eventCount"], now, 300);
// event parameters, where registered as custom dimensions (each tried separately; unregistered ones just error)
out.params = {};
for (const d of ["customEvent:section", "customEvent:source", "customEvent:where", "customEvent:signed_in", "customEvent:plan", "customEvent:tab"]) {
  out.params[d] = await rep(d, ["eventName", d], ["eventCount"], now, 100);
}
try {
  const meta = await (g as any).call(`https://analyticsdata.googleapis.com/v1beta/properties/${P}/metadata`, {}, "https://www.googleapis.com/auth/analytics.readonly");
  out.customDimensions = (meta.dimensions || []).filter((d: any) => d.customDefinition).map((d: any) => d.apiName);
  out.customMetrics = (meta.metrics || []).filter((d: any) => d.customDefinition).map((d: any) => d.apiName);
} catch (e) { errors.push(`metadata: ${String((e as Error).message).slice(0, 200)}`); }
out.errors = errors;
writeFileSync("ga-report.json", JSON.stringify(out, null, 1));
const t = out.totals?.[0]?.mets, b = out.totalsBefore?.[0]?.mets;
console.log(`GA4 ${P}: last 28 days users ${t?.[0] ?? "?"}, sessions ${t?.[2] ?? "?"}, views ${t?.[6] ?? "?"}, key events ${t?.[8] ?? "?"}; 28 days before users ${b?.[0] ?? "?"}, sessions ${b?.[2] ?? "?"}`);
if (errors.length) console.log(`Errors (${errors.length}):\n- ${errors.join("\n- ")}`);
