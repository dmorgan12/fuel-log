// Headless end-to-end sync test against the real private inbox gist.
// Backs up the inbox, appends a test payload via tools/fuel-add.sh, checks the app adds it once, then restores the inbox.
import { chromium } from 'playwright-core';
import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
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
  }).listen(8768);
  base = 'http://localhost:8768/fuel-log/';
}
const gist = (readFileSyncSafe('/home/box/agent-data/fuel-log-sync.txt') || '').match(/gist_id=([0-9a-f]+)/)?.[1];
function readFileSyncSafe(p) { try { return execFileSync('cat', [p], { encoding: 'utf8' }); } catch { return ''; } }
const gh = (a, input) => execFileSync('gh', a, { input, encoding: 'utf8' });
const backup = JSON.parse(gh(['api', `gists/${gist}`])).files['fuel-inbox.json'].content;
const testId = 'test-' + Date.now();
const ok = (c, m) => { if (!c) throw new Error('FAIL ' + m); console.log('  ✓', m); };
let browser;
try {
  const out = execFileSync(join(root, 'tools/fuel-add.sh'), ['--id', testId, '--date', '2026-12-07', '--meal', 'lunch', '--items',
    JSON.stringify([{ name: 'Sync Test Nuggets', kcal: 200, protein: 38, carbs: 2, fat: 4.5 }, { name: 'Sync Test Sauce', kcal: 50, carbs: 11 }])], { encoding: 'utf8' });
  ok(/Added/.test(out), 'bot script appended a payload: ' + out.trim());

  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '#sync=' + gist);
  await page.waitForSelector('[data-act=confirmSync]');
  ok(/Turn on assistant sync/.test(await page.textContent('#sheetBody')), 'setup link shows confirm');
  ok(!page.url().includes('#sync='), 'setup hash cleared from URL');
  await page.click('[data-act=confirmSync]');
  const S = () => page.evaluate(() => JSON.parse(JSON.stringify(window.FuelLog.state)));
  await page.waitForFunction((id) => (window.FuelLog.state.appliedLinks || []).includes(id), testId, { timeout: 30000 });
  let s = await S();
  const today = '2026-12-07';
  const mine = () => (s.days[today]?.entries || []).filter(e => /Sync Test (Nuggets|Sauce)/.test(e.name));
  ok(mine().length === 2, 'synced entries appeared without tapping a link');
  ok(mine().every(e => e.synced && e.meal === 'lunch'), 'entries badged and in lunch');
  let tt = '';
  for (let i = 0; i < 30 && !/Added from assistant/.test(tt); i++) { await page.waitForTimeout(250); tt = await page.textContent('#toast'); }
  ok(/Added from assistant/.test(tt), 'toast "Added from assistant" (' + tt.trim() + ')');
  await page.reload(); await page.waitForSelector('.kcard');
  await page.waitForTimeout(4000);
  s = await S();
  ok(mine().length === 2, 'reload: not added again');
  // resume
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(4000);
  s = await S();
  ok(mine().length === 2, 'resume: not added again');
  // settings shows sync on; manual sync
  await page.click('#tabs [data-tab=more]'); await page.click('[data-act=more][data-k=settings]');
  ok(/Assistant sync/.test(await page.textContent('#view')) && /On · inbox/.test(await page.textContent('#view')), 'settings shows sync on');
  await page.screenshot({ path: '/tmp/fuel-shots2/sync-settings.png', fullPage: true });
  await page.click('#tabs [data-tab=diary]');
  await page.click('[data-date="2026-12-07"]'); await page.waitForTimeout(300);
  const tam = page.locator('[data-act=toggleAllMeals]');
  if (await tam.count() && /View diary/.test(await tam.textContent())) await tam.click();
  await page.waitForSelector('.est.sync');
  await page.screenshot({ path: '/tmp/fuel-shots2/sync-diary.png', fullPage: true });
  await page.click('#tabs [data-tab=more]'); await page.click('[data-act=more][data-k=settings]');
  // new payload while app open, manual sync
  const id2 = testId + '-b';
  execFileSync(join(root, 'tools/fuel-add.sh'), ['--id', id2, '--date', 'yesterday', '--meal', 'dinner', '--items', JSON.stringify([{ name: 'Sync Test Dinner', kcal: 500, protein: 40 }])]);
  await page.click('[data-act=syncNow]');
  await page.waitForFunction((id) => (window.FuelLog.state.appliedLinks || []).includes(id), id2, { timeout: 20000 }).catch(() => {});
  s = await S();
  const y = await page.evaluate(() => window.FuelLog.core.addDays(window.FuelLog.core.dateKey(), -1));
  const got = (s.days[y]?.entries || []).filter(e => e.name === 'Sync Test Dinner').length;
  console.log(got ? '  ✓ manual Sync pulled a new payload (logged on yesterday)' : '  ! manual Sync did not see the new payload yet (raw gist CDN caches up to 5 min)');
  ok(mine().length === 2, 'still no duplicates');
  ok(errors.length === 0, 'no page errors ' + errors.join('; '));
  console.log('SYNC SMOKE PASS');
} catch (e) { console.error(e.message); process.exitCode = 1; }
finally {
  await browser?.close(); server?.close();
  // restore inbox (remove test payloads)
  gh(['api', '-X', 'PATCH', `gists/${gist}`, '--input', '-'], JSON.stringify({ files: { 'fuel-inbox.json': { content: backup } } }));
  console.log('inbox restored');
}
