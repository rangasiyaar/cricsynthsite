// The fantasy card alone, at device resolution, with the app's bottom bar hidden (demo build, scenario from saved levers)
const { chromium } = require('playwright');
const DD = __dirname + '/data/'; const ID = process.env.ID, OUTF = process.env.OUTF;
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 412, height: 2000 }, deviceScaleFactor: 2.6214, isMobile: true, hasTouch: true });
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  await ctx.route('**/data/matches/' + ID.split('-t20')[0] + '-*', (r) => r.fulfill({ path: DD + r.request().url().split('/').pop().split('?')[0], headers: { 'content-type': 'application/json' } }));
  const p = await ctx.newPage();
  await p.goto('http://localhost:3124/m/lab/?id=' + ID, { waitUntil: 'load' }); await p.waitForTimeout(2000);
  // same scenario as the recording
  await p.click('text=Match parameters'); await p.waitForTimeout(800);
  for (const [g, x] of [['Pitch', 'Flat deck'], ['Weather', 'Heavy dew'], ['Toss', process.env.TA + ' chase with dew'], ['Batting', process.env.TA + ': openers fire'], ['Bowling', process.env.TB + ' without their lead bowler'], ['Match scripts', 'Chase ahead of the rate']]) {
    await p.click(`.lab-preset-groups button:has-text("${g}")`); await p.waitForTimeout(200); await p.click(`.lab-preset:has-text("${x}") >> nth=0`); await p.waitForTimeout(300);
  }
  await p.waitForFunction(() => !document.body.innerText.includes('Working it out'), null, { timeout: 240000 });
  await p.goto('http://localhost:3124/m/lab/?id=' + ID + '&s=fantasy', { waitUntil: 'load' });
  await p.waitForSelector('figure[aria-label^="Fantasy XI"]', { timeout: 90000 }); await p.waitForTimeout(1500);
  await p.addStyleTag({ content: 'nav, .a-tabbar, [class*="tabbar"] { display: none !important }' });
  await p.locator('figure[aria-label^="Fantasy XI"]').first().screenshot({ path: OUTF });
  await b.close();
})();
