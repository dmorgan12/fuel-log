// Headless scanner + sync test. node tests/scanner-smoke.js [baseUrl]
// Fake camera fed with a Y4M video of an EAN-13 barcode.
import { chromium } from 'playwright-core';
import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.y4m': 'video/x-yuv4mpeg' };
let server, base = process.argv[2];
const y4m = join(root, 'tests/fixtures/ean13.y4m');
await mkdir(join(root, 'tests/fixtures'), { recursive: true });
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-loop', '1', '-i', join(root, 'tests/fixtures/ean13.png'), '-vf', 'scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2:white,format=yuv420p', '-r', '10', '-t', '3', y4m]);
if (!base) {
  server = http.createServer(async (req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/fuel-log/, '');
    if (p.endsWith('/')) p += 'index.html';
    try { const body = await readFile(join(root, normalize(p))); res.writeHead(200, { 'Content-Type': types[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(body); }
    catch { res.writeHead(404); res.end('nf'); }
  }).listen(8766);
  base = 'http://localhost:8766/fuel-log/';
}
const shots = '/tmp/fuel-shots2'; await mkdir(shots, { recursive: true });
const ok = (c, m) => { if (!c) throw new Error('FAIL ' + m); console.log('  ✓', m); };

async function launch(fake) {
  const args = ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];
  if (fake) args.push(`--use-file-for-fake-video-capture=${y4m}`);
  return chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args });
}

try {
  // ---- 1. library decode in the browser + fake camera scanning, with ZXing (no BarcodeDetector) ----
  for (const engine of ['zxing', 'native']) {
    console.log(`Scanner engine: ${engine}`);
    const browser = await launch(true);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['camera'] });
    if (engine === 'zxing') await ctx.addInitScript(() => { try { delete window.BarcodeDetector; } catch {} Object.defineProperty(window, 'BarcodeDetector', { value: undefined }); });
    const page = await ctx.newPage();
    const errors = [], reqs = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => reqs.push(r.url()));
    page.on('console', m => { if (/jsdelivr|cdn/i.test(m.text())) errors.push('cdn mention: ' + m.text()); });
    await page.goto(base);
    await page.waitForSelector('.kcard');
    ok(!reqs.some(u => /vendor\//.test(u)), 'scanner library not loaded at startup (lazy)');
    const dec = await page.evaluate(async (b) => {
      const S = await import(new URL('js/scanner.js', b).href);
      const out = {};
      for (const f of ['ean13', 'upca', 'upce', 'ean8']) {
        const blob = await (await fetch(new URL(`tests/fixtures/${f}.png`, b))).blob();
        const hits = await S.decodeImage(blob);
        out[f] = hits.map(h => `${h.format}:${S.normalizeBarcode(h.text, h.format)}`);
      }
      return out;
    }, base).catch(e => ({ error: e.message }));
    console.log('   browser decode:', JSON.stringify(dec));
    ok(!dec.error && dec.ean13?.[0]?.endsWith('5901234123457') && dec.ean8?.[0]?.endsWith('96385074'), `library loads in the browser and decodes barcodes (${engine} run)`);
    const vendorBefore = reqs.filter(u => /vendor\//.test(u)).length;
    ok(!reqs.some(u => /jsdelivr|unpkg|cdn\./.test(u)), 'no CDN requests');

    // Stub product lookup so the test doesn't depend on Open Food Facts.
    await page.route(/openfoodfacts\.org/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 1, code: '5901234123457', product: { code: '5901234123457', product_name: 'Test Bar', brands: 'Test', serving_size: '1 bar', nutriments: { 'energy-kcal_serving': 210, proteins_serving: 10, carbohydrates_serving: 20, fat_serving: 9 } } }) }));
    await page.click('#tabs [data-tab=add]');
    await page.click('[data-act=scan]');
    await page.waitForSelector('#scanVid');
    await page.waitForFunction(() => /Test Bar|Not found|Lookup failed/.test(document.querySelector('#sheetBody')?.textContent || ''), null, { timeout: 45000 }).catch(() => {});
    const txt = await page.textContent('#sheetBody');
    ok(/Test Bar|Test Product/.test(txt), 'fake camera barcode scanned and looked up: ' + txt.replace(/\s+/g, ' ').slice(0, 60));
    const tracks = await page.evaluate(() => document.querySelector('#scanVid') === null);
    ok(tracks, 'scanner view closed after success');
    if (engine === 'native') ok(reqs.filter(u => /vendor\//.test(u)).length === vendorBefore, 'native engine: camera scanning did not download ZXing');
    await page.screenshot({ path: `${shots}/scan-${engine}.png` });
    ok(errors.length === 0, 'no page errors ' + errors.join('; '));
    await browser.close();
  }

  // ---- 2. permission denied + cancel stops camera ----
  {
    const browser = await launch(false);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
    await ctx.addInitScript(() => {
      const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      window.__deny = false; window.__streams = [];
      navigator.mediaDevices.getUserMedia = async (c) => { if (window.__deny) throw new DOMException('denied', 'NotAllowedError'); const s = await orig(c); window.__streams.push(s); return s; };
    });
    const page = await ctx.newPage();
    await page.goto(base); await page.waitForSelector('.kcard');
    await page.evaluate(() => { window.__deny = true; });
    await page.click('#tabs [data-tab=add]'); await page.click('[data-act=scan]');
    await page.waitForFunction(() => /blocked/.test(document.querySelector('#scanMsg')?.textContent || ''), null, { timeout: 10000 });
    ok(true, 'permission denial shows a helpful message');
    ok(await page.isVisible('#bcIn'), 'manual barcode entry still available');
    await page.evaluate(() => { window.__deny = false; });
    await page.click('#sheetBody [data-act=close]');
    await page.click('[data-act=scan]');
    await page.waitForFunction(() => /Point the camera/.test(document.querySelector('#scanMsg')?.textContent || ''), null, { timeout: 20000 });
    ok((await page.evaluate(() => window.__streams.length)) === 1, 'camera started');
    await page.click('#sheetBody [data-act=close]');
    await page.waitForTimeout(300);
    const live = await page.evaluate(() => window.__streams.flatMap(s => s.getTracks()).filter(t => t.readyState === 'live').length);
    ok(live === 0, 'camera stopped on cancel');
    await browser.close();
  }
  console.log('SCANNER SMOKE PASS');
} catch (e) { console.error(e.message); process.exitCode = 1; }
finally { server?.close(); }
