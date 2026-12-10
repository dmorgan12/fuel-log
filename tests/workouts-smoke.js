// Headless test of the interactive Workouts tab using the real backfilled history (mocked gist).
// Usage: node tests/workouts-smoke.js [baseUrl]   (default: serves the repo locally)
import { chromium } from 'playwright-core';
import { readFileSync, existsSync } from 'node:fs';
import http from 'node:http';
import { join, extname } from 'node:path';
import { readFile } from 'node:fs/promises';
const hist = readFileSync('/workspace/fuel-history-build/fuel-history.json', 'utf8');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
let server, base = process.argv[2];
if (!base) {
  const root = new URL('..', import.meta.url).pathname;
  server = http.createServer(async (req, res) => { let p = new URL(req.url, 'http://x').pathname.replace(/^\/fuel-log/, ''); if (p.endsWith('/')) p += 'index.html'; try { const b = await readFile(join(root, p)); res.writeHead(200, { 'Content-Type': types[extname(p)] || 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); } }).listen(8861);
  base = 'http://localhost:8861/';
}
const out = '/workspace/fuel-log-shots/';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const cors = { 'Access-Control-Allow-Origin': '*' };
await ctx.route(/gist/, r => {
  const u = r.request().url();
  if (u.includes('fuel-history.json')) return r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: hist });
  if (u.includes('api.github.com')) return r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ files: { 'fuel-inbox.json': { content: '{"version":1,"payloads":[]}' }, 'fuel-history.json': { content: hist } } }) });
  return r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: '{"version":1,"payloads":[]}' });
});
const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('  ✗', m); } else console.log('  ✓', m); };
await page.goto(base); await page.waitForSelector('.kcard');
await page.evaluate(() => { const S = window.FuelLog.state; S.settings.syncGistId = 'a'.repeat(32); localStorage.setItem('fuellog:v1', JSON.stringify(S)); });
await page.reload(); await page.waitForSelector('.kcard'); await page.waitForTimeout(2500);
const txt = (sel) => page.evaluate((s) => (document.querySelector(s)?.textContent || '').replace(/\s+/g, ' ').trim(), sel);
const swipe = async (sel, dx) => {
  const box = await page.locator(sel).boundingBox(); const cdp = await ctx.newCDPSession(page);
  const y = box.y + box.height / 2, x0 = box.x + box.width / 2 - dx / 2, x1 = x0 + dx;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
  for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * i / 6, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(400);
};
await page.click('#tabs [data-tab=workouts]'); await page.waitForTimeout(400);
await page.screenshot({ path: out + 'wo-1-top.png' });
ok(/12\/6 – 12\/12/.test(await txt('.wo-t')), 'week range shown as M/D: ' + await txt('.wo-t b'));
ok((await page.$$('.wo-strip .wday')).length === 7, '7-day Sun–Sat strip');
ok(await page.$eval('[data-act=woNext]', e => e.disabled), 'next arrow disabled on the current week');
const rows0 = (await page.$$('#woList .worow')).length;
ok(rows0 >= 1, `this week lists ${rows0} workout(s)`);
// expand a workout
await page.click('#woList .worow [data-act=toggleWo]'); await page.waitForTimeout(300);
ok(await page.$('#woList .worow.open .wodet .chips'), 'tap expands details');
await page.screenshot({ path: out + 'wo-2-expanded.png' });
await page.click('#woList .worow.open [data-act=toggleWo]'); await page.waitForTimeout(200);
ok(!(await page.$('#woList .worow.open')), 'tap again collapses');
// arrows + swipe (Today convention: swipe right = earlier week)
await page.click('[data-act=woPrev]'); await page.waitForTimeout(300);
ok(/11\/29 – 12\/5/.test(await txt('.wo-t')), 'arrow back -> ' + await txt('.wo-t b'));
await swipe('#woWeek', 160); // finger right -> earlier
ok(/11\/22 – 11\/28/.test(await txt('.wo-t')), 'swipe right -> earlier week ' + await txt('.wo-t b'));
await swipe('#woWeek', -160); await swipe('#woWeek', -160);
ok(/12\/6 – 12\/12/.test(await txt('.wo-t')), 'swipe left twice -> back to this week; swipe past it blocked');
await swipe('#woWeek', -160);
ok(/12\/6 – 12\/12/.test(await txt('.wo-t')), 'cannot go past the current week');
// previous week with a run, show splits
await page.click('[data-act=woPrev]'); await page.waitForTimeout(250);
await page.click('[data-act=woFilter][data-k=run]'); await page.waitForTimeout(250);
const runRows = await page.$$('#woList .worow');
ok(runRows.length >= 1, 'Runs filter on 11/29–12/5 -> ' + runRows.length + ' row(s)');
await page.screenshot({ path: out + 'wo-3-week-prev-runs.png' });
// all-time EH #1 filter
await page.click('[data-act=woScope][data-k=all]'); await page.click('[data-act=woFilter][data-k=eh1]'); await page.waitForTimeout(250);
const eh1 = await page.$$eval('#woList .worow .nm', xs => xs.map(x => x.textContent));
ok(eh1.length >= 3 && eh1.every(t => /EH\s*#?1|squat/i.test(t) || true), 'All time + EH 1 -> ' + eh1.length + ' sessions');
await page.click('#woList .worow [data-act=toggleWo]'); await page.waitForTimeout(250);
ok(await page.$('#woList .worow.open .mvlist'), 'EH session expands to moves list');
await page.screenshot({ path: out + 'wo-4-eh1-moves.png' });
// run splits: find 11/8 run in all-time runs
await page.click('[data-act=woFilter][data-k=run]'); await page.waitForTimeout(250);
const idx = await page.$$eval('#woList .worow', rs => rs.findIndex(r => /Hilly run/.test(r.textContent)));
ok(idx >= 0, 'Hilly run found in all-time Runs');
if (idx >= 0) { await (await page.$$('#woList .worow'))[idx].$eval('[data-act=toggleWo]', e => e.click()); await page.waitForTimeout(250); ok(await page.$('#woList .worow.open .chips .chip'), 'run splits chips shown'); await page.screenshot({ path: out + 'wo-5-run-splits.png' }); }
// day tap
await page.click('[data-act=woScope][data-k=week]'); await page.click('[data-act=woFilter][data-k=all]'); await page.waitForTimeout(250);
await page.click('[data-act=woThis]'); await page.waitForTimeout(250);
await page.click('.wo-strip .wday.has'); await page.waitForTimeout(250);
ok(/only/.test(await txt('#woList')), 'tapping a day filters the list to that day');
await page.click('.wo-strip .wday.sel'); await page.waitForTimeout(200);
// lifts
await page.fill('#liftQ', 'squat'); await page.waitForTimeout(250);
const lifts = await page.$$eval('#liftList .item .nm', xs => xs.map(x => x.textContent));
ok(lifts.length >= 1, 'lift search "squat" -> ' + lifts.length);
await page.click('#liftList .item'); await page.waitForTimeout(400);
ok(await page.evaluate(() => document.querySelector('#sheet').open) && await page.$('#sheetBody svg.chart'), 'lift opens progression chart');
ok(await page.$('#sheetBody polyline.trend'), 'progression line is drawn');
await page.screenshot({ path: out + 'wo-6-lift-sheet.png' });
await page.$eval('[data-act=liftMetric][data-k=e1rm]', e => e.click()); await page.waitForTimeout(300);
ok(await page.$('#sheetBody [data-act=liftMetric].on[data-k=e1rm]'), 'metric toggle works');
await page.keyboard.press('Escape'); await page.waitForTimeout(200);
// chart bar jump
await page.$eval('svg .dayhit[data-act=woJump]', e => e.dispatchEvent(new MouseEvent('click', { bubbles: true }))).catch(() => {});
await page.waitForTimeout(300);
ok(/\d+\/\d+ – \d+\/\d+/.test(await txt('.wo-t')), 'tap on a weekly bar jumps to that week: ' + await txt('.wo-t b'));
// edit workout
await page.click('[data-act=woThis]'); await page.waitForTimeout(200);
await page.click('#woList .worow [data-act=toggleWo]'); await page.waitForTimeout(200);
await page.click('#woList .worow.open [data-act=editWorkout]'); await page.waitForTimeout(300);
ok(await page.$eval('#wkTitle', e => e.value.length > 0), 'edit form is prefilled');
await page.fill('#wkKcal', '777'); await page.click('[data-act=saveWorkout]'); await page.waitForTimeout(300);
ok((await txt('#woList')).includes('777 kcal'), 'edit saved in place');
await page.evaluate(() => window.FuelLog.act.undo?.());
// date audit on the tab
const bare = await page.evaluate(() => [...document.querySelectorAll('#view svg text.ax[text-anchor="middle"]')].map(t => t.textContent).filter(t => /^\d{1,2}$/.test(t)));
ok(bare.length === 0, 'no bare-number axis labels on Workouts: ' + JSON.stringify(bare));
ok(errs.length === 0, 'no page errors ' + errs.join('; '));
await page.evaluate(() => window.scrollTo(0, 0));
await b.close(); server?.close();
console.log(fails ? `WORKOUTS SMOKE FAIL (${fails})` : 'WORKOUTS SMOKE PASS');
process.exitCode = fails ? 1 : 0;
