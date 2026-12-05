// Read-only Search Console pull for an SEO audit (run by .github/workflows/search-report.yml; kept out of master/ so it never redeploys the console): 90 days of performance by
// day, query, page, query + page, country, device and search appearance (each also for the 90 days before, to show
// what moved), the sitemaps, and an index check (URL Inspection) of the home page, the hubs, the top pages and a sample
// of each page type from the sitemap. Uses the console's service account (a Restricted user on the property). Writes
// search-report.json; search queries carry no personal data.
import { writeFileSync } from "node:fs";
import { Google } from "../master/src/gcp.ts";

const env = process.env;
if (!env.GOOGLE_SA) throw new Error("Needs GOOGLE_SA");
const SITE = env.SC_SITE || "sc-domain:cricsynthesis.in", HOME = "https://cricsynthesis.in";
const g = new Google(env.GOOGLE_SA);
const day = (n: number) => new Date(Date.now() - n * 86400_000).toISOString().slice(0, 10);
const errors: string[] = [];
const safe = async <T>(name: string, f: () => Promise<T>): Promise<T | null> => {
  try { return await f(); } catch (e) { errors.push(`${name}: ${String((e as Error).message).slice(0, 300)}`); return null; } };
const q = async (dimensions: string[], rowLimit: number, from: number, to: number, extra: object = {}) =>
  ((await safe(`${dimensions.join("+")} ${from}-${to}`, () => g.sc(SITE, "/searchAnalytics/query",
    { startDate: day(from), endDate: day(to), dimensions, rowLimit, dataState: "all", ...extra })))?.rows || [])
    .map((r: any) => ({ keys: r.keys, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position }));

const now = { from: 92, to: 0 }, before = { from: 183, to: 93 };
const out: any = { built: new Date().toISOString(), site: SITE, window: { now: [day(now.from), day(now.to)], before: [day(before.from), day(before.to)] } };
out.daily = await q(["date"], 400, 400, 0);
for (const [k, dims, n] of [["queries", ["query"], 2000], ["pages", ["page"], 2000], ["queryPage", ["query", "page"], 5000],
  ["countries", ["country"], 50], ["devices", ["device"], 5], ["appearance", ["searchAppearance"], 20]] as const) {
  out[k] = await q([...dims], n, now.from, now.to);
  out[`${k}Before`] = await q([...dims], n, before.from, before.to);
}
out.last7Pages = await q(["page"], 1000, 7, 0);
out.sitemaps = (await safe("sitemaps", () => g.sc(SITE, "/sitemaps")))?.sitemap || [];

// index check: hubs, the top pages, and a sample of each page type from the sitemap
const urls = new Set<string>([`${HOME}/`, `${HOME}/matches/`, `${HOME}/previews/`, `${HOME}/fantasy/`, `${HOME}/blog/`, `${HOME}/pricing/`, `${HOME}/docs/`]);
for (const r of out.pages.slice(0, 15)) urls.add(r.keys[0]);
const locs: string[] = [];
const grab = async (u: string, depth = 0): Promise<void> => {
  const t = await safe(`sitemap ${u}`, async () => (await fetch(u)).text()); if (!t) return;
  const found = [...t.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
  if (/<sitemapindex/.test(t) && depth < 2) { for (const s of found) await grab(s, depth + 1); } else locs.push(...found);
};
await grab(`${HOME}/sitemap.xml`);
out.sitemapUrls = locs.length;
const type = (u: string) => new URL(u).pathname.split("/")[1] || "home";
const byType: Record<string, string[]> = {};
for (const u of locs) (byType[type(u)] ||= []).push(u);
out.sitemapByType = Object.fromEntries(Object.entries(byType).map(([k, v]) => [k, v.length]));
for (const v of Object.values(byType)) for (const u of v.slice(-4)) urls.add(u);   // newest-looking few of each type
out.inspect = [];
for (const u of [...urls].slice(0, 80)) {
  const r: any = await safe(`inspect ${u}`, () => (g as any).call("https://searchconsole.googleapis.com/v1/urlInspection/index:inspect",
    { method: "POST", body: JSON.stringify({ inspectionUrl: u, siteUrl: SITE }) }, "https://www.googleapis.com/auth/webmasters.readonly"));
  const i = r?.inspectionResult?.indexStatusResult, rich = r?.inspectionResult?.richResultsResult, mob = r?.inspectionResult?.mobileUsabilityResult;
  if (i) out.inspect.push({ url: u, verdict: i.verdict, coverage: i.coverageState, robots: i.robotsTxtState, indexing: i.indexingState,
    fetch: i.pageFetchState, lastCrawl: i.lastCrawlTime || null, googleCanonical: i.googleCanonical || null, userCanonical: i.userCanonical || null,
    crawledAs: i.crawledAs || null, sitemaps: i.sitemap || [], referring: (i.referringUrls || []).length,
    rich: rich ? { verdict: rich.verdict, items: (rich.detectedItems || []).map((d: any) => ({ type: d.richResultType,
      issues: (d.items || []).flatMap((x: any) => (x.issues || []).map((s: any) => `${s.severity}: ${s.issueMessage}`)) })) } : null,
    mobile: mob?.verdict || null });
}
out.errors = errors;
writeFileSync("search-report.json", JSON.stringify(out, null, 1));
const sum = (rows: any[]) => rows.reduce((a, r) => ({ c: a.c + r.clicks, i: a.i + r.impressions }), { c: 0, i: 0 });
const a = sum(out.queries), b = sum(out.queriesBefore);
console.log(`Site ${SITE}: last 90 days ${a.c} clicks / ${a.i} impressions (top queries); 90 days before ${b.c} / ${b.i}`);
console.log(`Days of data: ${out.daily.length}; pages ${out.pages.length}; queries ${out.queries.length}; sitemap URLs ${locs.length}; inspected ${out.inspect.length}`);
if (errors.length) console.log(`Errors:\n- ${errors.join("\n- ")}`);
