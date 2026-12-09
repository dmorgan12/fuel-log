// Headless smoke test: node tests/smoke.js [baseUrl]
// Uses playwright-core with a locally installed Chrome (set CHROME_PATH to override).
import { chromium } from 'playwright-core';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as C from '../js/core.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
let server, base = process.argv[2];
if (!base) {
  server = http.createServer(async (req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/fuel-log/, '');
    if (p.endsWith('/')) p += 'index.html';
    try { const body = await readFile(join(root, normalize(p))); res.writeHead(200, { 'Content-Type': types[extname(p)] || 'application/octet-stream' }); res.end(body); }
    catch { res.writeHead(404); res.end('nf'); }
  }).listen(8765);
  base = 'http://localhost:8765/fuel-log/';
}
const shots = process.env.SHOTS || '/tmp/fuel-shots';
await import('node:fs').then(fs => fs.mkdirSync(shots, { recursive: true }));

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
let step = '';
const ok = (cond, msg) => { if (!cond) throw new Error(`FAIL [${step}] ${msg}`); console.log('  ✓', msg); };
const S = () => page.evaluate(() => JSON.parse(JSON.stringify(window.FuelLog.state)));
async function openSteak() {
  await page.waitForSelector('.toast.show', { state: 'hidden', timeout: 9000 }).catch(() => {});
  if (!(await page.locator('.mealcard .mrow:has-text("Steak")').count())) await page.click('.mealcard:has(h3:text-is("Snacks")) .mc-sum');
  await page.click('.mealcard .mrow:has-text("Steak")');
}
const today = await (async () => { await page.goto(base); return page.evaluate(() => window.FuelLog.core.dateKey()); })();
const yesterday = C.addDays(today, -1);

try {
  step = 'load';
  await page.waitForSelector('.kcard');
  let s = await S();
  ok(Object.keys(s.foods).length >= 12, `seeded ${Object.keys(s.foods).length} foods`);
  ok(s.recipes['lizzies-bread'] && s.recipes['raisin-cookie'], 'seeded recipes');
  ok((await page.textContent('.kcard .kleft')).includes('2,300'), 'calories card shows 2,300 left');
  await page.screenshot({ path: `${shots}/1-diary-empty.png`, fullPage: true }); await page.setViewportSize({ width: 390, height: 844 });

  step = 'add from My Foods';
  await page.click('[data-act=addTo][data-meal=breakfast]');
  await page.click('[data-act=stab][data-k=mine]');
  await page.fill('#q', 'egg');
  await page.waitForSelector('#addList .item');
  ok((await page.locator('#addList .item').count()) === 1, 'local search filters to egg');
  await page.click('#addList .item [data-act=openFood]', { trial: true }).catch(() => {});
  await page.click('#addList .item .nm');
  await page.fill('#fsQty', '3');
  ok((await page.textContent('#fsTot')).includes('216'), 'food sheet live total 3 eggs = 216 kcal');
  await page.selectOption('#fsMeal', 'breakfast');
  await page.click('[data-act=fsSubmit]');
  s = await S();
  ok(s.days[today].entries.length === 1 && s.days[today].entries[0].servings === 3, 'egg x3 logged');
  await page.screenshot({ path: `${shots}/2-add.png`, fullPage: true }); await page.setViewportSize({ width: 390, height: 844 });

  step = 'sugar unit';
  await page.fill('#q', 'sugar');
  await page.click('#addList .item .nm');
  await page.selectOption('#fsUnit', { label: '1 Tbsp (12 g)' });
  await page.fill('#fsQty', '1.75');
  ok((await page.textContent('#fsTot')).includes('84'), '1.75 Tbsp sugar = 84 kcal');
  await page.click('[data-act=fsSubmit]');

  step = 'quick-add link';
  const payload = { date: today, meal: 'lunch', items: [
    { name: 'Grilled Nuggets, 12 ct', brand: 'Chick-fil-A', serving: '12 ct', servings: 1, kcal: 200, protein: 38, carbs: 2, fat: 4.5 },
    { name: 'Grilled Chicken Sandwich, lettuce wrap (filet only)', brand: 'Chick-fil-A', serving: '1 filet', servings: 1, kcal: 110, protein: 21, carbs: 1, fat: 2 },
    { name: 'Honey Mustard Sauce', brand: 'Chick-fil-A', serving: '1 packet', servings: 1, kcal: 50, protein: 0, carbs: 11, fat: 0 }] };
  const link = C.buildQuickAddUrl(base, payload);
  await page.goto(link);
  await page.waitForSelector('[data-act=applyPayload]');
  ok((await page.textContent('#sheetBody')).includes('360'), 'confirm sheet shows 360 kcal total');
  ok(!page.url().includes('#add='), 'hash cleared');
  await page.screenshot({ path: `${shots}/3-confirm.png` });
  await page.click('[data-act=applyPayload]');
  s = await S();
  ok(s.days[today].entries.filter(e => e.meal === 'lunch').length === 3, 'lunch items added');
  await page.goto(link);
  await page.waitForSelector('[data-act=applyPayload]');
  ok((await page.textContent('#sheetBody')).includes('already added'), 'duplicate link warning');
  await page.click('#sheetBody [data-act=close]');
  s = await S();
  ok(s.days[today].entries.length === 5, 'cancel did not add');

  step = 'yesterday link + copy day';
  await page.goto(C.buildQuickAddUrl(base, { date: 'yesterday', meal: 'dinner', items: [{ name: 'Steak', kcal: 600, protein: 60, carbs: 0, fat: 40 }] }));
  await page.click('[data-act=applyPayload]');
  ok((await page.textContent('#dayTitle')).trim().startsWith('Yesterday'), 'navigated to yesterday');
  s = await S();
  ok(s.days[yesterday].entries[0].name === 'Steak', 'logged on yesterday');
  await page.click(`#weekDays .wday[data-date="${today}"]`);
  await page.click('[data-act=mealMenu][data-meal=dinner]');
  await page.click('[data-act=copyMeal]');
  s = await S();
  ok(s.days[today].entries.some(e => e.name === 'Steak' && e.meal === 'dinner'), 'copied dinner from yesterday');

  step = 'edit / move / delete / undo';
  await page.waitForSelector('.toast.show', { state: 'hidden', timeout: 9000 }).catch(() => {});
  if (!(await page.locator('.mealcard .mrow:has-text("Steak")').count())) await page.click('.mealcard:has(h3:text-is("Dinner")) .mc-sum');
  await page.screenshot({path:'/tmp/dbg.png'});
  await page.click('.mealcard .mrow:has-text("Steak")');
  await page.selectOption('#fsMeal', 'snacks');
  await page.fill('#fsQty', '0.5');
  await page.click('[data-act=fsSubmit]');
  s = await S();
  const st = s.days[today].entries.find(e => e.name === 'Steak');
  ok(st.meal === 'snacks' && st.servings === 0.5, 'moved to snacks, 0.5 servings');
  await openSteak();
  await page.fill('#fsDate', yesterday);
  await page.click('[data-act=fsSubmit]');
  s = await S();
  ok(!s.days[today].entries.some(e => e.name === 'Steak') && s.days[yesterday].entries.length === 2, 'moved to yesterday');
  if (!(await page.locator('.mealcard .mrow:has-text("Honey Mustard")').count())) await page.click('.mealcard:has(h3:text-is("Lunch")) .mc-sum');
  await page.click('.mealcard .mrow:has-text("Honey Mustard")');
  await page.click('[data-act=fsDelete]');
  s = await S();
  ok(!s.days[today].entries.some(e => e.name === 'Honey Mustard Sauce'), 'deleted');
  await page.click('#toastAct');
  s = await S();
  ok(s.days[today].entries.some(e => e.name === 'Honey Mustard Sauce'), 'undo restored');

  step = 'quick add';
  await page.click('[data-act=mealMenu][data-meal=snacks]');
  await page.click('#sheetBody [data-act=quickAdd][data-meal=snacks]');
  await page.fill('#qaP', '25'); await page.fill('#qaC', '3'); await page.fill('#qaF', '2');
  await page.click('[data-act=qaSave]');
  s = await S();
  ok(s.days[today].entries.some(e => e.quick && e.kcal === 130), 'quick add computed 130 kcal from macros');

  step = 'water / weight / notes / exercise';
  await page.click('[data-act=water][data-d="1"]'); await page.click('[data-act=water][data-d="1"]');
  await page.fill('#noteIn', 'Shift day'); await page.waitForTimeout(600);
  await page.click('#tabs [data-tab=workouts]');
  await page.fill('#wwLb', '200.5'); await page.click('[data-act=wwSave]');
  await page.click('#tabs [data-tab=diary]');
  await page.click('#tabs [data-tab=workouts]');
  await page.click('[data-act=addWorkout]'); await page.fill('#wkTitle', 'EH intervals'); await page.fill('#wkKcal', '310'); await page.click('[data-act=saveWorkout]');
  await page.click('#tabs [data-tab=diary]');
  s = await S();
  ok(s.days[today].water === 2 && s.days[today].note === 'Shift day' && s.workouts.some(w => w.kcal === 310), 'water, note, exercise saved');
  ok(s.weights.some(w => w.date === today && w.lb === 200.5), 'weight saved');
  ok((await page.textContent('.exnote')).includes('kcal burned') && !(await page.textContent('.exnote')).includes('added to goal'), 'exercise burned shown, not added to goal by default');
  await page.screenshot({ path: `${shots}/4-diary-full.png`, fullPage: true }); await page.setViewportSize({ width: 390, height: 844 });

  step = 'protein helper';
  ok((await page.locator('#proteinPace').count()) === 1, 'protein pace line shown');
  const before = (await S()).days[today].entries.length;
  await page.click('[data-act=sugAdd] >> nth=0');
  s = await S();
  ok(s.days[today].entries.length === before + 1, 'suggestion added');
  const nToday = s.days[today].entries.length;

  step = 'progress';
  await page.click('#tabs [data-tab=progress]');
  await page.waitForSelector('.chart');
  ok((await page.textContent('#view')).includes('200.5'), 'progress shows weight');
  await page.screenshot({ path: `${shots}/5-progress.png` });

  step = 'recipes';
  await page.click('#tabs [data-tab=more]');
  await page.click('[data-act=more][data-k=recipes]');
  await page.click('.item:has-text("Lizzie")');
  ok((await page.textContent('#view')).includes('113'), 'bread per slice 113 kcal');
  await page.fill('#rServ', '12'); await page.locator('#rServ').dispatchEvent('change');
  ok((await page.textContent('#view')).includes('226'), 'per-serving recalculates');
  await page.click('[data-act=ingSearch]');
  await page.fill('#q', 'banana'); await page.click('#addList .item .nm'); await page.click('[data-act=fsSubmit]');
  ok((await page.textContent('#view')).includes('Banana'), 'ingredient added from search');
  await page.screenshot({ path: `${shots}/6-recipe.png`, fullPage: true }); await page.setViewportSize({ width: 390, height: 844 });
  await page.click('[data-act=more][data-k=recipes]'); // back without saving
  s = await S();
  ok(s.recipes['lizzies-bread'].servings === 24, 'unsaved recipe changes discarded');

  step = 'custom food';
  await page.click('[data-act=more][data-k=""]');
  await page.click('[data-act=more][data-k=foods]');
  await page.click('[data-act=newFood]');
  await page.fill('#feN', 'Test shake'); await page.fill('#feP', '30'); await page.fill('#feC', '5'); await page.fill('#feF', '2');
  await page.click('[data-act=saveFood]');
  s = await S();
  ok(Object.values(s.foods).some(f => f.name === 'Test shake' && f.kcal === 158), 'custom food saved with computed kcal');

  step = 'settings + dark mode';
  await page.click('[data-act=more][data-k=""]');
  await page.click('[data-act=more][data-k=settings]');
  await page.fill('#gK', '2200'); await page.selectOption('#sTheme', 'dark'); await page.check('#sEx');
  await page.click('[data-act=saveSettings]');
  s = await S();
  ok(s.settings.goals.kcal === 2200 && s.settings.theme === 'dark' && s.settings.addExercise, 'settings saved');
  await page.click('#tabs [data-tab=diary]');
  ok((await page.textContent('.exnote')).includes('added to goal'), 'exercise added to goal when turned on');
  await page.screenshot({ path: `${shots}/7-dark.png`, fullPage: true }); await page.setViewportSize({ width: 390, height: 844 });

  step = 'backup round trip';
  const backup = await page.evaluate(() => JSON.stringify(window.FuelLog.core.makeBackup(window.FuelLog.state)));
  await page.evaluate(() => { localStorage.clear(); });
  await page.reload(); await page.waitForSelector('.kcard');
  s = await S();
  ok(!s.days[today], 'cleared');
  await page.click('#tabs [data-tab=more]'); await page.click('[data-act=more][data-k=backup]');
  await page.fill('#bkText', backup);
  page.once('dialog', d => d.accept());
  await page.click('[data-act=restore][data-how=replace]');
  s = await S();
  ok(s.days[today].entries.length === nToday && s.settings.goals.kcal === 2200, 'restored from backup');

  step = 'import day paste';
  await page.click('#tabs [data-tab=diary]');
  await page.click('[data-act=diaryMenu]');
  await page.click('#sheetBody [data-act=importDay]');
  await page.fill('#impText', JSON.stringify({ meal: 'snacks', items: [{ name: 'Cookie', kcal: 92, protein: 1, carbs: 14, fat: 3.5, estimate: true }] }));
  await page.click('[data-act=previewImport]');
  await page.click('[data-act=applyPayload]');
  s = await S();
  ok(s.days[today].entries.some(e => e.name === 'Cookie' && e.estimate), 'import day added');
  await page.evaluate(async (l) => navigator.clipboard.writeText(l), link);
  await page.click('[data-act=diaryMenu]');
  await page.click('#sheetBody [data-act=pasteLink]');
  await page.waitForSelector('[data-act=applyPayload]');
  ok((await page.textContent('#sheetBody')).includes('Honey Mustard'), 'paste assistant link previews');
  await page.click('#sheetBody [data-act=close]');

  step = 'offline';
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); await page.waitForSelector('.kcard');
  ok(await page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker controls page');
  await ctx.setOffline(true);
  await page.reload(); await page.waitForSelector('.kcard', { timeout: 8000 });
  ok(true, 'reloads offline');
  await ctx.setOffline(false);

  step = 'online search';
  if (!process.env.SKIP_NET) {
    await page.click('#tabs .fab');
    await page.fill('#q', 'chobani greek yogurt');
    await page.click('#searchForm button');
    await page.waitForFunction(() => !document.querySelector('#addList')?.textContent.includes('Searching'), null, { timeout: 25000 });
    const n = await page.locator('#addList .item').count();
    console.log(n ? `  ✓ Open Food Facts returned ${n}` : '  ! Open Food Facts returned nothing: ' + (await page.textContent('#addList')));
    await page.click('[data-act=stab][data-k=usda]');
    await page.waitForFunction(() => !document.querySelector('#addList')?.textContent.includes('Searching'), null, { timeout: 25000 });
    const u = await page.locator('#addList .item').count();
    console.log(u ? `  ✓ USDA returned ${u}` : '  ! USDA returned nothing: ' + (await page.textContent('#addList')));
    if (u) { await page.click('#addList .item .nm'); const units = await page.locator('#fsUnit option').allTextContents(); console.log('    USDA units:', units.slice(0, 4).join(' | ')); }
  }

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join('; ') : ''));
  console.log('SMOKE PASS');
} catch (e) {
  console.error(e.message); console.error(errors.join('\n'));
  await page.screenshot({ path: `${shots}/fail.png`, fullPage: true }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close(); server?.close();
}
