#!/usr/bin/env node
// Append a quick-add payload to Dylan's private Fuel Log assistant inbox (a secret gist).
// The Fuel Log app reads the inbox on open/resume and adds new payloads automatically.
//
// Usage:
//   node tools/fuel-add.mjs --date 2026-12-08 --meal lunch --items '[{"name":"...","kcal":200,"protein":38,"carbs":2,"fat":4.5}]'
//   node tools/fuel-add.mjs --json '{"date":"yesterday","meal":"dinner","items":[...]}'
//   echo '{...}' | node tools/fuel-add.mjs
//   node tools/fuel-add.mjs --list          # show inbox
//   node tools/fuel-add.mjs --dry-run ...   # print what would be sent, don't write
// Training (optional, can be combined with food or sent alone):
//   --exercise '{"name":"Chopping wood","minutes":40,"kcal":405}'   (or an array)  -> Today's Exercise section
//   --workout  '{"title":"EH Session #4","details":"...","minutes":35,"kcal":380,"session":"4","zones":[5,20,8,2,0]}'
//   --run      '{"miles":3.1,"minutes":29,"kcal":330,"zones":[2,18,9,0,0]}'
//   --lift     '{"name":"Barbell front squat","weight":135,"reps":8,"sets":3}'
//   --weight   201.4
// Corrections (applied before anything else in the same payload, so delete + add = replace):
//   --delete '{"type":"run","date":"2026-12-09","miles":2.68,"minutes":30}'     (or an array; or {"type":"run","id":"<record id>"})
//   --update '{"type":"workout","match":{"date":"2026-12-09","title":"Norwegian"},"set":{"miles":2.68,"runMinutes":30}}'
//   types: workout | run | lift | exercise | food | weight. A selector needs an id or a date; matches title/name by contains.
//   --shift    on|off
// Options: --id <unique id> (default: random), --gist <id> (default: from $FUEL_INBOX_FILE or /home/box/agent-data/fuel-log-sync.txt)
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import * as C from '../js/core.js';
import * as SYNC from '../js/sync.js';

const CONFIG = process.env.FUEL_INBOX_FILE || '/home/box/agent-data/fuel-log-sync.txt';
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const flag = (name) => args.includes(`--${name}`);

function gistId() {
  if (opt('gist')) return opt('gist');
  if (process.env.FUEL_INBOX_GIST) return process.env.FUEL_INBOX_GIST;
  if (existsSync(CONFIG)) {
    const m = readFileSync(CONFIG, 'utf8').match(/gist_id\s*=\s*([0-9a-f]{20,40})/i);
    if (m) return m[1];
  }
  throw new Error(`No inbox gist id. Pass --gist or put gist_id=<id> in ${CONFIG}`);
}
function gh(argv, input) {
  return execFileSync('gh', argv, { input, encoding: 'utf8', maxBuffer: 20e6 });
}
function readInbox(id) {
  const j = JSON.parse(gh(['api', `gists/${id}`]));
  const f = j.files?.[SYNC.INBOX_FILE];
  if (!f) return '{}';
  if (f.truncated) return gh(['api', f.raw_url]);
  return f.content;
}
function readStdin() {
  try { return readFileSync(0, 'utf8'); } catch { return ''; }
}

try {
  const id = gistId();
  const current = flag('dry-run') ? '{}' : readInbox(id);
  if (flag('list')) {
    const list = SYNC.parseInbox(current);
    for (const p of list) console.log(`${p.createdAt || '?'}  ${p.id}  ${p.date || 'today'} ${p.meal || ''}  ${(p.items || []).map(i => i.name).join(', ')}`);
    console.log(`${list.length} payload(s) in inbox ${id.slice(-6)}`);
    process.exit(0);
  }
  let payload;
  if (opt('json')) payload = JSON.parse(opt('json'));
  else if (opt('items')) payload = { items: JSON.parse(opt('items')) };
  else if (!process.stdin.isTTY) { const t = readStdin().trim(); if (t) payload = C.parsePayloadText(t); }
  const extra = ['exercise', 'workout', 'run', 'lift', 'delete', 'update'].filter(k => opt(k) != null);
  if (!payload && (extra.length || opt('weight') != null || opt('shift') != null)) payload = {};
  if (!payload) throw new Error('Nothing to add. Give --items, --json, --exercise/--workout/--run/--lift/--weight/--delete/--update, or pipe JSON.');
  const asObj = (k) => { const v = opt(k); try { return JSON.parse(v); } catch { throw new Error(`--${k} must be JSON, e.g. --${k} '{"...":...}'`); } };
  for (const k of extra) { const v = asObj(k); payload[k] = Array.isArray(payload[k]) ? payload[k].concat(Array.isArray(v) ? v : [v]) : payload[k] ? [payload[k], ...(Array.isArray(v) ? v : [v])] : v; }
  if (opt('weight') != null) payload.weight = Number(opt('weight'));
  if (opt('shift') != null) payload.shift = !/^(off|false|0|no)$/i.test(opt('shift'));
  if (opt('date')) payload.date = opt('date');
  if (opt('meal')) payload.meal = opt('meal');
  payload.id = opt('id') || payload.id || `bot-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}-${randomUUID().slice(0, 8)}`;
  // Validate with the app's own rules before sending.
  const norm = C.normalizePayload(payload);
  const next = SYNC.appendToInbox(current, payload);
  const summary = norm.groups.map(g => `${g.date} ${g.meal}: ${[...g.items.map(i => `${i.name} (${Math.round(C.lineTotals(i).kcal)} kcal)`), ...g.exercise.map(x => `exercise ${x.type} ${x.minutes ? x.minutes + ' min ' : ''}${x.kcal ? x.kcal + ' kcal' : ''}`.trim())].join(', ')}`).join(' | ')
    + (() => { const t = norm.training || {}; const bits = [...(t.workouts || []).map(w => `workout "${w.title}"`), ...(t.runs || []).map(r => `run ${r.miles} mi`), ...(t.lifts || []).map(l => `lift ${l.name} ${l.weight}x${l.reps}`), ...(t.weights || []).map(w => `weight ${w.lb} lb`), ...(t.shift ? [`shift ${t.shift.on ? 'on' : 'off'}`] : [])]; return bits.length ? ' | ' + bits.join(', ') : ''; })();
  const opsBits = [...(norm.ops?.deletes || []).map(d => `delete ${d.type}${d.id ? ' id ' + d.id : ' on ' + d.date}`), ...(norm.ops?.updates || []).map(u => `update ${u.match.type} ${u.match.id || u.match.date}`)];
  if (norm.ops?.invalid) throw new Error(`${norm.ops.invalid} delete/update selector(s) are invalid (need type + id or date, and a set object for update).`);
  const summary2 = [summary, ...opsBits].filter(Boolean).join('; ');
  if (flag('dry-run')) { console.log(`DRY RUN would add ${payload.id}: ${summary2}`); process.exit(0); }
  gh(['api', '-X', 'PATCH', `gists/${id}`, '--input', '-'], JSON.stringify({ files: { [SYNC.INBOX_FILE]: { content: next } } }));
  const n = SYNC.parseInbox(next).length;
  console.log(`Added ${payload.id} to inbox: ${summary2}. Inbox now holds ${n} payload(s); entries older than ${SYNC.KEEP_DAYS} days are pruned.`);
} catch (e) {
  console.error('fuel-add error:', e.message);
  process.exit(1);
}
