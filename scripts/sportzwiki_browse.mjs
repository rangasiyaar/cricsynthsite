// Read-only: open a Sportzwiki match page in a real headless Chrome, let its scripts run, and record what it shows
// and every data request it makes. Prints to the job log; screenshots and the rendered HTML go between capture
// markers (rebuild them with scripts/sportzwiki_unpack.py).
//   node scripts/sportzwiki_browse.mjs [match url]    (no url: today's first live match, and the soonest upcoming)
import { chromium } from "playwright";
import { gzipSync } from "node:zlib";

const BASE = "https://livescore.sportzwiki.com";
const dump = (path, buf) => {
  const b = gzipSync(buf).toString("base64");
  console.log(`=== CAPTURE ${path} ${buf.length}`);
  for (let i = 0; i < b.length; i += 4000) console.log(b.slice(i, i + 4000));
  console.log(`=== END ${path}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();

async function pick() {
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const html = await (await ctx.request.get(`${BASE}/fixtures/${today}/`)).text();
  const rows = [...html.matchAll(/class="match-row match-status-(\d)[^"]*" href= ?"(https:\/\/livescore\.sportzwiki\.com\/matches\/[a-z0-9-]+-\d+)/g)]
    .map((m) => ({ status: m[1], href: m[2] }));
  const live = rows.find((r) => r.status === "3"), next = rows.find((r) => r.status === "1");
  console.log("fixture rows:", rows.length, "live:", live?.href, "next upcoming:", next?.href);
  return [live?.href, next?.href].filter(Boolean);
}

async function settled(fn) {                            // a read the page's own navigation can interrupt: try again
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) { if (i >= 4) throw e; await sleep(3000); }
  }
}

async function inspect(url, tag) {
  const calls = [];
  const onResponse = async (r) => {
    const q = r.request();
    if (!["xhr", "fetch"].includes(q.resourceType())) return;
    let body = "";
    try { body = (await r.text()).slice(0, 1500); } catch { body = "(no body)"; }
    calls.push({ method: q.method(), url: q.url(), post: (q.postData() || "").slice(0, 400), status: r.status(), body });
  };
  page.on("response", onResponse);
  await page.goto(url, { waitUntil: "load", timeout: 90000 }).catch((e) => console.log("goto:", e.message));
  await sleep(12000);                                   // let the page's own scripts load the live data
  console.log("ended on", page.url());
  const shown = await settled(() => page.evaluate(() => {
    const t = (s) => document.querySelector(s)?.innerText?.replace(/\s+/g, " ").trim().slice(0, 1500) || null;
    return { header: t(".match-header"), boxscore: t(".match-boxscore"), scorecard: t(".match-scorecard"),
             squads: t(".match-squads"), details: t(".match-details"), toss: t(".toss"),
             widgets: [...document.querySelectorAll("[class*='widget match-']")].map((w) => w.className) };
  }));
  console.log(`\n##### ${tag}: ${url}`);
  console.log(JSON.stringify(shown, null, 1));
  console.log(`--- ${calls.length} data requests`);
  for (const c of calls) console.log(JSON.stringify(c));
  dump(`browse/${tag}.png`, await settled(() => page.screenshot({ fullPage: true })));
  dump(`browse/${tag}.html`, Buffer.from(await settled(() => page.content())));
  page.off("response", onResponse);
}

const arg = process.argv[2];
if (arg && !arg.startsWith(`${BASE}/matches/`)) throw new Error("a Sportzwiki match page, please");
const urls = arg ? [arg] : await pick();
for (const [i, u] of urls.entries()) {
  const kind = arg ? "match" : i === 0 && urls.length === 2 ? "live" : "upcoming";
  await inspect(u.replace(/\/$/, "") + "/", `${kind}-main`);
  await inspect(u.replace(/\/$/, "") + "/squads/", `${kind}-squads`);
}
await browser.close();
