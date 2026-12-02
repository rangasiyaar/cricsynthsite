// Records the real MatchSynth Lab (demo build, demo match) as a screencast: frames + timestamps → frames.txt
const { chromium } = require('playwright'); const fs = require('fs');
const DD = __dirname + '/data/', OUT = __dirname + (process.env.OUT || '/lab/');
const ID = process.env.ID || 'jag-v-nag-t20-jaipur-2026-12-05', A = process.env.TA || 'Jaipur Jaguars', Bn = process.env.TB || 'Nagpur Nawabs';
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 412, height: 733 }, deviceScaleFactor: 2.6214, isMobile: true, hasTouch: true });
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  await ctx.route('**/data/matches/' + ID.split('-t20')[0] + '-*', (r) => r.fulfill({ path: DD + r.request().url().split('/').pop().split('?')[0], headers: { 'content-type': 'application/json' } }));
  const p = await ctx.newPage();
  // a visible touch: soft circle where the finger lands
  await p.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = `
      .lab-why > div { animation: wm-in .9s cubic-bezier(.2,.8,.2,1) both } .lab-why > div:nth-child(2) { animation-delay: .35s } .lab-why > div:nth-child(3) { animation-delay: .7s }
      .lab-why-bar i { display:block; transform-origin: left center; animation: wm-bar 1.4s cubic-bezier(.2,.8,.2,1) both } .lab-why > div:nth-child(2) .lab-why-bar i { animation-delay: .35s } .lab-why > div:nth-child(3) .lab-why-bar i { animation-delay: .7s }
      @keyframes wm-in { from { opacity: 0; transform: translateY(14px) } } @keyframes wm-bar { from { transform: scaleX(0) } }`; document.head.appendChild(st); });
  });
  await p.addInitScript(() => {
    addEventListener('pointerdown', (e) => {
      const host = (e.target.closest && e.target.closest('.lab-preset, button, a, [role=button]')) || document.body;
      const r = host.getBoundingClientRect(); if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
      const d = document.createElement('div');
      d.style.cssText = `position:absolute;left:${e.clientX - r.left - 22}px;top:${e.clientY - r.top - 22}px;width:44px;height:44px;border-radius:50%;background:rgba(40,40,40,.28);z-index:99999;pointer-events:none;transition:transform .35s ease-out,opacity .35s ease-out`;
      host.appendChild(d); requestAnimationFrame(() => { d.style.transform = 'scale(1.6)'; d.style.opacity = '0'; }); setTimeout(() => d.remove(), 420);
    }, true);
  });
  await p.goto('http://localhost:3124/m/lab/?id=' + ID, { waitUntil: 'load' });
  await p.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch {} }); await p.reload({ waitUntil: 'load' });
  await p.waitForSelector('text=Match parameters'); await sleep(2500);
  const cdp = await ctx.newCDPSession(p);
  const frames = []; let n = 0, done = false, paused = false, busy = false; const marks = [];
  const loop = (async () => { while (!done) { if (paused) { busy = false; await sleep(30); continue; } busy = true; const name = `f${String(n++).padStart(5, '0')}.jpg`; const t = Date.now() / 1000; try { await p.screenshot({ path: OUT + name, type: 'jpeg', quality: 93 }); frames.push([name, t]); } catch {} } })();
  const mark = (m) => marks.push([m, Date.now() / 1000]);
  const settle = async (m) => { await p.evaluate(() => scrollTo({ top: 0, behavior: 'smooth' })); await p.waitForFunction(() => !document.body.innerText.includes('Working it out'), null, { timeout: 90000 }).catch(() => {}); await sleep(200); mark(m); await sleep(1600); };
  const tap = async (sel) => { const el = p.locator(sel).first(); await el.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'smooth' })); await sleep(800); const bx = await el.boundingBox(); await p.touchscreen.tap(bx.x + bx.width * 0.85, bx.y + bx.height / 2); };
  const tapAt = async (sel) => { const el = p.locator(sel).first(); await el.scrollIntoViewIfNeeded(); await sleep(150); const bx = await el.boundingBox(); await p.touchscreen.tap(bx.x + bx.width / 2, bx.y + bx.height / 2); };
  await sleep(600); mark('menu');
  await tapAt('text=Match parameters'); await sleep(900); mark('params');
  await tapAt('.lab-preset-groups button:has-text("Weather")'); await sleep(350);
  await tap('.lab-preset:has-text("Heavy dew")'); mark('tap1'); await sleep(250); await settle('res1');
  await tapAt('.lab-preset-groups button:has-text("Toss")'); await sleep(350);
  await tap('.lab-preset:has-text("' + A + ' chase with dew")'); mark('tap2'); await sleep(250); await settle('res2');
  await tapAt('.lab-preset-groups button:has-text("Bowling")'); await sleep(350);
  await tap('.lab-preset:has-text("' + Bn + ' without their lead bowler")'); mark('tap3'); await sleep(250); await settle('res3');
  await p.evaluate(() => scrollTo({ top: 0, behavior: 'smooth' })); await sleep(700);
  paused = true; while (busy) await sleep(20);
  await p.goto('http://localhost:3124/m/lab/?id=' + ID + '&s=fantasy', { waitUntil: 'load' }).catch(() => {}); paused = false;
  mark('fantasy0'); await p.waitForFunction(() => /captain|Mega|Small/i.test(document.body.innerText), null, { timeout: 90000 }).catch(() => {}); mark('fantasy'); await sleep(2500);
  const card = p.locator('figure[aria-label^="Fantasy XI"]').first(); await card.scrollIntoViewIfNeeded().catch(() => {}); await sleep(300);
  paused = true; while (busy) await sleep(20); await card.screenshot({ path: OUT + 'team.png' }).catch((e) => console.log('card', e.message)); paused = false;
  await p.evaluate(() => scrollBy({ top: 420, behavior: 'smooth' })); await sleep(2500); mark('end');
  done = true; await loop;
  fs.writeFileSync(OUT + 'frames.json', JSON.stringify({ frames, marks }));
  console.log('frames', frames.length, 'marks', marks.map(([m, t]) => m + ':' + (t - frames[0][1]).toFixed(2)).join(' '));
  await b.close();
})();
