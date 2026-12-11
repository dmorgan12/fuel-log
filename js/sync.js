// Assistant inbox sync: read-only. The phone never writes and holds no token.
// The inbox is a secret GitHub gist with a fuel-inbox.json file:
//   { "version": 1, "payloads": [ { id, createdAt, date, meal, items: [...] }, ... ] }
// (a bare array of payloads is also accepted)
import { normalizePayload, applyPayload, isDateKey, dateKey, getDay, uid } from './core.js';

export const INBOX_FILE = 'fuel-inbox.json';
export const KEEP_DAYS = 30;

export function isGistId(s) { return typeof s === 'string' && /^[0-9a-f]{20,40}$/i.test(s.trim()); }

/** Extract a gist id from a bare id, "#sync=<id>", or a gist URL. */
export function parseGistRef(text) {
  const t = String(text || '').trim();
  const m = t.match(/#sync=([0-9a-f]{20,40})/i) || t.match(/gist\.github\.com\/(?:[^/\s]+\/)?([0-9a-f]{20,40})/i) || t.match(/^([0-9a-f]{20,40})$/i);
  return m ? m[1].toLowerCase() : null;
}
export function buildSetupUrl(base, gistId) { return `${base.replace(/#.*$/, '')}#sync=${gistId}`; }

async function fetchText(url, timeout = 12000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    if (r.status === 404) { const e = new Error('Inbox not found. Check the sync setup.'); e.status = 404; throw e; }
    if (r.status === 403 || r.status === 429) { const e = new Error('GitHub rate limit reached. Try again later.'); e.status = r.status; throw e; }
    if (!r.ok) { const e = new Error(`Could not read inbox (${r.status}).`); e.status = r.status; throw e; }
    return await r.text();
  } finally { clearTimeout(t); }
}

/**
 * Fetch the inbox text. Tries the raw gist URL first (no API rate limit; GitHub's CDN may serve a copy up to 5 min old),
 * then the GitHub API without a token (fresh, but 60 requests/hour per IP).
 * Returns { text, via }.
 */
export async function fetchInbox(gistId, { bust = Date.now() } = {}) {
  if (!isGistId(gistId)) throw new Error('Bad inbox id.');
  const raw = `https://gist.githubusercontent.com/dmorgan12/${gistId}/raw/${INBOX_FILE}?t=${bust}`;
  let rawText = null, rawErr = null;
  try { rawText = await fetchText(raw); } catch (e) { rawErr = e; }
  try {
    const j = JSON.parse(await fetchText(`https://api.github.com/gists/${gistId}`));
    const f = j.files?.[INBOX_FILE];
    if (!f) { if (rawText != null) return { text: rawText, via: 'raw' }; const e = new Error(`The inbox gist has no ${INBOX_FILE}.`); e.status = 404; throw e; }
    if (f.truncated && f.raw_url) return { text: await fetchText(f.raw_url), via: 'api' };
    // If the API knows a newer revision than the cached raw copy, prefer the revision-pinned raw URL (immutable, always fresh).
    const pinned = f.raw_url;
    if (rawText != null && pinned && normalizeJson(rawText) !== normalizeJson(f.content)) {
      try { return { text: await fetchText(pinned), via: 'pinned' }; } catch { /* fall through */ }
    }
    return { text: f.content, via: 'api' };
  } catch (e) {
    if (rawText != null) return { text: rawText, via: 'raw' };
    throw rawErr || e;
  }
}
function normalizeJson(t) { try { return JSON.stringify(JSON.parse(t)); } catch { return String(t).trim(); } }

/** Parse inbox text into a list of raw payloads (newest last). */
export function parseInbox(text) {
  const j = JSON.parse(String(text).replace(/^\uFEFF/, '').trim() || '{}');
  const list = Array.isArray(j) ? j : Array.isArray(j.payloads) ? j.payloads : [];
  return list.filter(p => p && typeof p === 'object');
}

/**
 * Apply inbox payloads that haven't been applied yet.
 * Only payloads with an explicit id are synced (so nothing can be double-added).
 * Returns { addedPayloads, addedItems, skipped, invalid, dates:Set }
 */
export function applyInbox(state, payloads, { today = dateKey() } = {}) {
  const applied = new Set(state.appliedLinks || []);
  const res = { addedPayloads: 0, addedItems: 0, skipped: 0, invalid: 0, dates: [] };
  const sorted = [...payloads].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  for (const p of sorted) {
    if (!p.id || typeof p.id !== 'string') { res.invalid++; continue; }
    if (applied.has(p.id)) { res.skipped++; continue; }
    let norm;
    try { norm = normalizePayload(p, { today }); } catch { res.invalid++; continue; }
    const n = applyPayload(state, norm, { synced: true });
    for (const g of norm.groups) if (isDateKey(g.date) && !res.dates.includes(g.date)) res.dates.push(g.date);
    applied.add(p.id);
    res.addedPayloads++; res.addedItems += n;
  }
  return res;
}

/** Bot-side: append a payload (must have id) and drop payloads older than KEEP_DAYS. */
export function appendToInbox(text, payload, { now = new Date(), keepDays = KEEP_DAYS } = {}) {
  const list = parseInbox(text || '{}');
  if (!payload.id) throw new Error('Synced payloads need a unique id.');
  const cutoff = now.getTime() - keepDays * 86400000;
  const kept = list.filter(p => {
    const t = Date.parse(p.createdAt || '');
    return !Number.isFinite(t) || t >= cutoff;
  }).filter(p => p.id !== payload.id);
  kept.push({ createdAt: now.toISOString(), ...payload });
  return JSON.stringify({ version: 1, payloads: kept }, null, 1);
}

export const HISTORY_FILE = 'fuel-history.json';

/** Fetch the bulk history file from the same private gist. Returns text, or null if the gist has no such file. */
export async function fetchHistory(gistId, { bust = Date.now() } = {}) {
  if (!isGistId(gistId)) return null;
  const raw = `https://gist.githubusercontent.com/dmorgan12/${gistId}/raw/${HISTORY_FILE}?t=${bust}`;
  let rawText = null;
  try { rawText = await fetchText(raw); } catch (e) { if (e.status === 404) return null; }
  try {
    const j = JSON.parse(await fetchText(`https://api.github.com/gists/${gistId}`));
    const f = j.files?.[HISTORY_FILE];
    if (!f) return rawText;
    if (f.truncated && f.raw_url) return await fetchText(f.raw_url);
    if (rawText != null && normalizeJson(rawText) !== normalizeJson(f.content) && f.raw_url) {
      try { return await fetchText(f.raw_url); } catch { /* fall through */ }
    }
    return f.content;
  } catch {
    return rawText;
  }
}

/**
 * History `replace` clears a date's food/exercise, which also drops assistant inbox entries for that date
 * that were sent after the history snapshot (e.g. food logged late in the evening). Call this right after a
 * history import: it re-applies, in createdAt order, the inbox payloads that touch those replaced dates and
 * were created after the snapshot. Snapshot time = history.createdAt (no replay if the history has none).
 * Only food/exercise on the replaced dates (and food/exercise delete/update ops on them) are re-applied, and
 * items from a payload already present on that day are not added twice, so this is idempotent.
 */
export function replayInboxAfterHistory(state, payloads, history, { today = dateKey(), applyOps = null } = {}) {
  const res = { replayed: 0, addedItems: 0 };
  const rep = history?.replace || {};
  const foodDates = new Set(rep.foodDates || []);
  const exDates = new Set(rep.exerciseDates || []);
  if (!foodDates.size && !exDates.size) return res;
  const snap = Date.parse(history?.createdAt || '');
  if (!Number.isFinite(snap)) return res;
  const sorted = [...payloads].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  for (const p of sorted) {
    if (!p.id || typeof p.id !== 'string') continue;
    const t = Date.parse(p.createdAt || '');
    if (!Number.isFinite(t) || t <= snap) continue;
    let norm;
    try { norm = normalizePayload(p, { today }); } catch { continue; }
    let touched = false;
    if (applyOps && norm.ops) {
      // Selectors carry their date as `date` (deletes) or inside `match` (updates, handled by caller).
      const onReplaced = (sel) => (sel.type === 'food' && foodDates.has(sel.date)) || (sel.type === 'exercise' && exDates.has(sel.date));
      const ops = { deletes: (norm.ops.deletes || []).filter(onReplaced), updates: (norm.ops.updates || []).filter(u => onReplaced(u.match || {})) };
      // A bare {type:'food', date} delete means "clear this day's food". Do it directly, because applyOps skips
      // selectors that match more than 25 records and a replaced day can hold more than that.
      const bare = [], rest = [];
      for (const sel of ops.deletes) ((sel.type === 'food' || sel.type === 'exercise') && !sel.id && sel.name == null && sel.title == null && sel.meal == null && sel.kcal == null ? bare : rest).push(sel);
      for (const sel of bare) { const day = state.days?.[sel.date]; if (day) { const key = sel.type === 'food' ? 'entries' : 'exercise'; day[key] = []; } touched = true; }
      if (rest.length || ops.updates.length) { const r = applyOps(state, { deletes: rest, updates: ops.updates }); res.addedItems += r.deleted + r.updated; touched = true; }
    }
    for (const g of norm.groups) {
      if (foodDates.has(g.date) && g.items.length) {
        const day = getDay(state, g.date);
        if (!day.entries.some(e => e.syncId === p.id)) {
          for (const it of g.items) { day.entries.push({ id: uid('e'), ...it, synced: true, syncId: p.id }); res.addedItems++; }
        }
        touched = true;
      }
      if (exDates.has(g.date) && g.exercise.length) {
        const day = getDay(state, g.date);
        if (!day.exercise.some(e => e.syncId === p.id)) {
          for (const x of g.exercise) { day.exercise.push({ id: uid('x'), ...x, syncId: p.id }); res.addedItems++; }
        }
        touched = true;
      }
    }
    if (touched) res.replayed++;
  }
  return res;
}
