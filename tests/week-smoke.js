// Headless test for the week strip, calendar sheet and swipes. node tests/week-smoke.js [baseUrl]
import { chromium } from 'playwright-core';
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
let server, base = process.argv[2];
if (!base) {
  server = http.createServer(async (req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/fuel-log/, '');
    if (p.endsWith('/')) p += 'index.html';
    try { const body = await readFile(join(root, normalize(p))); res.writeHead(200, { 'Content-Type': types[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(body); }
    catch { res.writeHead(404); res.end('nf'); }
  }).listen(8769);
  base = 'http://localhost:8769/fuel-log/';
}
const shots = '/workspace/fuel-log-shots'; await mkdir(shots, { recursive: true });
const tag = process.env.TAG || (process.argv[2] ? 'live' : 'local');
const ok = (c, m) => { if (!c) throw new Error('FAIL ' + m); console.log('  ✓', m); };
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
const cdp = await ctx.newCDPSession(page);
async function swipe(sel, dx, dy = 0) {
  const box = await page.locator(sel).boundingBox();
  const x = box.x + box.width / 2 - dx / 2, y = box.y + Math.min(box.height / 2, 150);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * i / 6, y: y + dy * i / 6 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(250);
}
const sel = () => page.evaluate(() => window.FuelLog.ui.date);
const bubbles = () => page.$$eval('#weekDays .wday', els => els.map(e => e.dataset.date));
try {
  await page.goto(base);
  await page.waitForSelector('#weekDays .wday');
  // seed a couple of days with entries
  await page.evaluate(() => {
    const S = window.FuelLog.state, C = window.FuelLog.core, t = C.dateKey();
    for (const k of [t, C.addDays(t, -2), C.addDays(t, -9)]) { S.days[k] = { entries: [{ id: 'x' + k, meal: 'lunch', name: 'Test food', serving: '1', servings: 1, kcal: 300, protein: 20, carbs: 30, fat: 10 }], water: 0, note: '', exercise: [] }; }
    localStorage.setItem('fuellog:v1', JSON.stringify(S));
  });
  await page.reload(); await page.waitForSelector('#weekDays .wday');
  const today = await page.evaluate(() => window.FuelLog.core.dateKey());
  const C = await import('../js/core.js');
  let b = await bubbles();
  ok(b.length === 7 && C.parseKey(b[0]).getDay() === 0 && b.includes(today), 'strip shows 7 bubbles, Sunday first, includes today');
  ok((await page.$$eval('#weekDays .wday.sel', e => e.map(x => x.dataset.date))).join() === today, 'today selected');
  ok((await page.$$eval('#weekDays .wday.today', e => e.length)) === 1, 'today marked');
  const dots = await page.$$eval('#weekDays .wday.has', e => e.map(x => x.dataset.date));
  ok(dots.includes(today) && dots.includes(C.addDays(today, -2)), 'check circles on days with entries: ' + dots.join(','));
  ok((await page.textContent('#dayTitle')).trim().startsWith('Today'), 'large day title: ' + (await page.textContent('#dayTitle')).trim());
  ok(/^\d+$/.test((await page.textContent('#streakNum')).trim()), 'streak number shown: ' + (await page.textContent('#streakNum')).trim());
  ok(await page.isHidden('#todayJump'), 'Today jump hidden while on today');
  ok(await page.$('#datePicker') === null && await page.$('#dateNav') === null, 'old day selector removed');
  await page.screenshot({ path: `${shots}/week-strip-${tag}.png` });

  // tap a bubble
  const target = b[1] === today ? b[2] : b[1];
  await page.click(`#weekDays .wday[data-date="${target}"]`);
  ok(await sel() === target, 'tap bubble selects that day');
  ok(await page.isVisible('#todayJump'), 'Today jump appears on other days');
  await page.screenshot({ path: `${shots}/week-strip-otherday-${tag}.png` });

  // week arrows move a whole week and keep weekday
  await page.click('#prevWeek');
  ok(await sel() === C.addDays(target, -7), '‹ moves back one week, same weekday');
  await page.click('#nextWeek'); await page.click('#nextWeek');
  ok(await sel() === C.addDays(target, 7), '› moves forward one week');

  // strip swipe
  await swipe('#weekStrip', 120);
  ok(await sel() === target, 'swipe right on strip -> previous week');
  await swipe('#weekStrip', -120);
  ok(await sel() === C.addDays(target, 7), 'swipe left on strip -> next week');
  await swipe('#weekStrip', -20);
  ok(await sel() === C.addDays(target, 7), 'short swipe on strip ignored');

  // diary swipe changes day
  const before = await sel();
  await swipe('#view .kcard', -140);
  ok(await sel() === C.addDays(before, 1), 'swipe left on diary -> next day');
  await swipe('#view .kcard', 140);
  ok(await sel() === before, 'swipe right on diary -> previous day');
  await swipe('#view .kcard', -120, 300);
  ok(await sel() === before, 'vertical swipe on diary ignored');

  // Today jump
  await page.click('#todayJump');
  ok(await sel() === today, 'Today jump returns to today');

  // calendar sheet
  await page.click('#dayTitle');
  await page.waitForSelector('#calGrid .cday');
  ok(/^[A-Z][a-z]+ \d{4}$/.test((await page.textContent('#calTitle')).trim()), 'calendar title: ' + (await page.textContent('#calTitle')).trim());
  const calToday = await page.$$eval('#calGrid .cday.today', e => e.map(x => x.dataset.date));
  ok(calToday.join() === today, 'calendar highlights today');
  ok((await page.$$eval('#calGrid .cday.sel', e => e.map(x => x.dataset.date))).join() === today, 'calendar marks selected day');
  const calDots = await page.$$eval('#calGrid .cday.has', e => e.map(x => x.dataset.date));
  ok(calDots.includes(C.addDays(today, -2)), 'calendar dots for days with entries');
  await page.screenshot({ path: `${shots}/calendar-${tag}.png` });
  await page.click('[data-act=calPrev]');
  const t1 = (await page.textContent('#calTitle')).trim();
  const pick = await page.$$eval('#calGrid .cday', e => e[10].dataset.date);
  await page.click(`#calGrid .cday[data-date="${pick}"]`);
  ok(await sel() === pick && !(await page.evaluate(() => document.querySelector('#sheet').open)), `calendar prev month (${t1}) and pick selects ${pick}`);
  ok((await bubbles()).includes(pick), 'strip follows calendar pick');

  // add food view keeps the selected date
  await page.click('#tabs [data-tab=add]');
  ok(await page.isVisible('#weekBar') && (await bubbles()).includes(pick), 'week strip shown on Add food with same day');
  await page.click('#tabs [data-tab=progress]');
  ok(await page.isHidden('#weekBar') && (await page.textContent('#viewTitle')) === 'Progress', 'Progress shows its title, no strip');

  // dark mode
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.click('#tabs [data-tab=diary]');
  await page.click('#todayJump');
  await page.screenshot({ path: `${shots}/week-strip-dark-${tag}.png` });
  await page.click('#dayTitle'); await page.waitForSelector('#calGrid .cday');
  await page.screenshot({ path: `${shots}/calendar-dark-${tag}.png` });

  ok(errors.length === 0, 'no page errors ' + errors.join('; '));
  console.log('WEEK SMOKE PASS');
} catch (e) { console.error(e.message); console.error(errors.join('\n')); process.exitCode = 1; await page.screenshot({ path: `${shots}/fail.png` }).catch(() => {}); }
finally { await browser.close(); server?.close(); }
