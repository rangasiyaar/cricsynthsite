// Frames of film.html: node render.cjs <url> <outdir> [from] [to] [--size WxH]   (frame n is at n/30 s)
const { chromium } = require("playwright");
(async () => {
  const a = process.argv.slice(2), si = a.indexOf("--size");
  const [w, h] = (si >= 0 ? a[si + 1] : "1080x1920").split("x").map(Number);
  const [url, dir, from = "0", to = "1800"] = a.filter((x, i) => si < 0 || (i !== si && i !== si + 1));
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: w, height: h } });
  const errs = []; p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  await p.goto(url); await p.evaluate(() => window.seek(0));
  for (let n = +from; n < +to; n++) {
    await p.evaluate((t) => window.seek(t), n / 30);
    await p.screenshot({ path: `${dir}/f${String(n).padStart(4, "0")}.png` });
  }
  await b.close();
  if (errs.length) { console.error(errs.slice(0, 5).join("\n")); process.exit(1); }
})();
