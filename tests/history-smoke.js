// Headless test: the app imports fuel-history.json from the private gist once, and replaces flagged dates.
import { chromium } from 'playwright-core';
import http from 'node:http'; import { readFileSync } from 'node:fs'; import { readFile } from 'node:fs/promises'; import { extname, join } from 'node:path';
const root = new URL('..', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => { let p = new URL(req.url, 'http://x').pathname; if (p.endsWith('/')) p += 'index.html'; try { const b = await readFile(join(root, p)); res.writeHead(200, { 'Content-Type': types[extname(p)] || 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); } }).listen(8851);
const hist = readFileSync('/workspace/fuel-history-build/fuel-history.json', 'utf8');
const GIST = 'a'.repeat(32);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await ctx.route(/gist/, r => {
  const u = r.request().url();
  const cors = { 'access-control-allow-origin': '*' };
  if (u.includes('fuel-history.json')) return r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: hist });
  if (u.includes('api.github.com')) return r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ files: { 'fuel-inbox.json': { content: '{"version":1,"payloads":[]}' }, 'fuel-history.json': { content: hist } } }) });
  return r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: '{"version":1,"payloads":[]}' });
});
const page = await ctx.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.goto('http://localhost:8851/');
await page.waitForSelector('.kcard');
// pretend Dec 8 bot entries are already on the phone, then connect sync
await page.evaluate((g) => {
  const S = window.FuelLog.state, C = window.FuelLog.core;
  C.applyPayload(S, C.normalizePayload({ id: 'bot-x', date: '2026-12-08', meal: 'lunch', items: [{ name: 'bot entry', kcal: 999 }] }), { synced: true });
  S.settings.syncGistId = g; localStorage.setItem('fuellog:v1', JSON.stringify(S));
}, GIST);
await page.reload(); await page.waitForSelector('.kcard');
await page.waitForTimeout(2500);
const r = await page.evaluate(() => {
  const S = window.FuelLog.state;
  const d8 = S.days['2026-12-08'];
  return { applied: S.appliedLinks.includes('mfp-history-2026-12-08'), d8: d8.entries.map(e => e.name + ' ' + e.kcal), weights: S.weights.length, first: S.weights[0], workouts: S.workouts.length, lifts: S.lifts.length, days: Object.keys(S.days).length, ls: localStorage.getItem('fuellog:v1').length };
});
console.log(JSON.stringify(r));
await page.reload(); await page.waitForSelector('.kcard'); await page.waitForTimeout(1500);
const r2 = await page.evaluate(() => { const S = window.FuelLog.state; return { entries: Object.values(S.days).reduce((a, d) => a + d.entries.length, 0), weights: S.weights.length }; });
const out = '/workspace/fuel-log-shots/';
for (const tab of ['progress', 'workouts']) { await page.click(`#tabs [data-tab=${tab}]`); await page.waitForTimeout(400); await page.screenshot({ path: out + `backfill-${tab}.png` }); await page.screenshot({ path: out + `backfill-${tab}-full.png`, fullPage: true }); await page.setViewportSize({ width: 390, height: 844 }); }
await page.click('#tabs [data-tab=diary]');
await page.evaluate(() => { window.FuelLog.ui.date = '2026-10-28'; window.FuelLog.render(); });
await page.waitForTimeout(300); await page.screenshot({ path: out + 'backfill-today-oct28.png' });
console.log('after reload', JSON.stringify(r2), 'errors', errors);
await b.close(); server.close();
