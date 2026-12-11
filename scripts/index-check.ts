// Read-only URL Inspection for a list of our own URLs (Search Console, the console's service account). Prints each
// URL's index verdict, coverage state, robots.txt state, indexing state, fetch state and last crawl: no traffic
// figures, so it's safe in the public log. Run by .github/workflows/search-report.yml with the `check` input.
import { Google } from "../master/src/gcp.ts";

const env = process.env;
if (!env.GOOGLE_SA) throw new Error("Needs GOOGLE_SA");
const SITE = env.SC_SITE || "sc-domain:cricsynthesis.in";
const urls = (env.URLS || "").split(",").map((u) => u.trim())
  .filter((u) => /^https:\/\/([a-z0-9-]+\.)?cricsynthesis\.in\//.test(u));          // our own domain and its subdomains only
const g = new Google(env.GOOGLE_SA);
for (const u of urls.slice(0, 40)) {
  try {
    const r: any = await (g as any).call("https://searchconsole.googleapis.com/v1/urlInspection/index:inspect",
      { method: "POST", body: JSON.stringify({ inspectionUrl: u, siteUrl: SITE }) }, "https://www.googleapis.com/auth/webmasters.readonly");
    const i = r?.inspectionResult?.indexStatusResult || {};
    console.log(`${u}\n  verdict=${i.verdict} | coverage=${i.coverageState} | robots=${i.robotsTxtState} | indexing=${i.indexingState}`
      + ` | fetch=${i.pageFetchState} | lastCrawl=${i.lastCrawlTime || "-"} | googleCanonical=${i.googleCanonical || "-"}`);
  } catch (e) {
    console.log(`${u}\n  failed: ${String((e as Error).message).slice(0, 200)}`);
  }
}
