import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodeImage, normalizeBarcode, expandUpcE } from '../js/scanner.js';
import * as SYNC from '../js/sync.js';
import * as C from '../js/core.js';

const fx = n => new URL(`./fixtures/${n}`, import.meta.url);

test('zxing-wasm loads from the bundled copy and decodes EAN-13, UPC-A, UPC-E, EAN-8 images', async () => {
  const expect = { 'ean13.png': '5901234123457', 'upca.png': '036000291452', 'upce.png': '012345000065', 'ean8.png': '96385074' };
  for (const [file, want] of Object.entries(expect)) {
    const hits = await decodeImage(await readFile(fx(file)));
    assert.ok(hits.length, `${file}: no decode`);
    const got = normalizeBarcode(hits[0].text, hits[0].format);
    const ok = got === want || got === '0' + want || got.replace(/^0+/, '') === want.replace(/^0+/, '');
    assert.ok(ok, `${file}: got ${hits[0].format}:${hits[0].text} -> ${got}, want ${want}`);
    console.log(`  ${file}: ${hits[0].format} ${hits[0].text} -> ${got}`);
  }
});

test('UPC-E expansion', () => {
  assert.equal(expandUpcE('01234565'), '012345000065');
  assert.equal(expandUpcE('123'), null);
});

test('sync: parse refs, apply once, skip duplicates and missing ids, prune old', () => {
  assert.equal(SYNC.parseGistRef('#sync=ABCDEF0123456789ABCDEF0123456789'), 'abcdef0123456789abcdef0123456789');
  assert.equal(SYNC.parseGistRef('https://gist.github.com/dmorgan12/abcdef0123456789abcdef0123456789'), 'abcdef0123456789abcdef0123456789');
  assert.equal(SYNC.parseGistRef('nope'), null);
  const s = C.emptyState();
  const inbox = JSON.stringify({ version: 1, payloads: [
    { id: 'a1', createdAt: '2026-12-08T10:00:00Z', date: '2026-12-08', meal: 'lunch', items: [{ name: 'Nuggets', kcal: 200, protein: 38 }] },
    { id: 'a1', createdAt: '2026-12-08T10:00:00Z', date: '2026-12-08', meal: 'lunch', items: [{ name: 'Nuggets', kcal: 200, protein: 38 }] },
    { createdAt: '2026-12-08T10:00:00Z', items: [{ name: 'No id', kcal: 1 }] },
  ] });
  const r1 = SYNC.applyInbox(s, SYNC.parseInbox(inbox), { today: '2026-12-08' });
  assert.equal(r1.addedPayloads, 1); assert.equal(r1.skipped, 1); assert.equal(r1.invalid, 1);
  const r2 = SYNC.applyInbox(s, SYNC.parseInbox(inbox), { today: '2026-12-08' });
  assert.equal(r2.addedPayloads, 0);
  assert.equal(s.days['2026-12-08'].entries.length, 1);
  assert.equal(s.days['2026-12-08'].entries[0].synced, true);

  const now = new Date('2026-12-08T12:00:00Z');
  const old = JSON.stringify({ version: 1, payloads: [{ id: 'old', createdAt: '2026-10-01T00:00:00Z', items: [{ name: 'x', kcal: 1 }] }] });
  const merged = JSON.parse(SYNC.appendToInbox(old, { id: 'new', date: 'yesterday', items: [{ name: 'y', kcal: 2 }] }, { now }));
  assert.deepEqual(merged.payloads.map(p => p.id), ['new']);
  assert.throws(() => SYNC.appendToInbox('{}', { items: [] }));
});
