import { extractTraining, hasTraining, applyTraining, ensureCollections, extractOps, applyOps } from './features.js';
// Fuel Log core logic: pure functions only (no DOM), so they can be unit-tested in Node.

export const MEALS = ['breakfast', 'lunch', 'dinner', 'snacks'];
export const MEAL_LABELS = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snacks: 'Snacks' };
export const MACROS = ['kcal', 'protein', 'carbs', 'fat'];

export const DEFAULT_GOALS = {
  kcal: 2300, protein: 200, carbs: 222, fat: 68,
  kcalFloor: 1800, proteinFloor: 180,
  waterGoal: 8, waterServingOz: 8,
};

// ---------- numbers ----------
export function num(v, fallback = 0) {
  const n = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : Number(v);
  return Number.isFinite(n) ? n : fallback;
}
export function round1(n) { return Math.round(num(n) * 10) / 10; }
export function fmt(n, digits = 0) {
  const v = num(n);
  if (digits === 0) return String(Math.round(v));
  const f = Math.round(v * 10 ** digits) / 10 ** digits;
  return String(f);
}

// ---------- dates (local calendar days, 'YYYY-MM-DD') ----------
export function pad(n) { return String(n).padStart(2, '0'); }
export function dateKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function parseKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0); // noon avoids DST edge cases
}
export function addDays(key, n) {
  const d = parseKey(key);
  d.setDate(d.getDate() + n);
  return dateKey(d);
}
export function isDateKey(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return dateKey(parseKey(s)) === s;
}
export function daysBetween(a, b) {
  return Math.round((parseKey(b) - parseKey(a)) / 86400000);
}
/** Monday (YYYY-MM-DD) of the week containing key. */
export function weekStart(key) {
  const d = parseKey(key);
  const dow = (d.getDay() + 6) % 7; // Mon=0
  return addDays(key, -dow);
}
export function resolveDate(input, today = dateKey()) {
  if (input == null || input === '' || input === 'today') return today;
  if (input === 'yesterday') return addDays(today, -1);
  if (typeof input === 'number' && Number.isInteger(input) && input <= 0 && input > -366) return addDays(today, input);
  if (isDateKey(input)) return input;
  throw new Error(`Bad date: ${input}`);
}
export function friendlyDate(key, today = dateKey()) {
  const diff = daysBetween(today, key);
  if (diff === 0) return 'Today';
  if (diff === -1) return 'Yesterday';
  if (diff === 1) return 'Tomorrow';
  return mdDate(key, today);
}

/** M/D date, e.g. 9/1 or 12/5 (adds /YY only for other years). Used for every displayed date. */
export function mdDate(key, today = dateKey()) {
  const d = parseKey(key);
  const s = `${d.getMonth() + 1}/${d.getDate()}`;
  return d.getFullYear() !== parseKey(today).getFullYear() ? `${s}/${String(d.getFullYear()).slice(-2)}` : s;
}

/** Meal that fits a time of day. */
export function mealForTime(d = new Date()) {
  const h = d.getHours() + d.getMinutes() / 60;
  if (h >= 4 && h < 10.5) return 'breakfast';
  if (h >= 10.5 && h < 15.5) return 'lunch';
  if (h >= 15.5 && h < 21) return 'dinner';
  return 'snacks';
}
export function normalizeMeal(m) {
  if (m == null || m === '') return null;
  const s = String(m).toLowerCase().trim();
  if (s === 'snack' || s === 'snacks') return 'snacks';
  if (MEALS.includes(s)) return s;
  throw new Error(`Bad meal: ${m}`);
}

// ---------- ids ----------
export function uid(prefix = '') {
  const r = Math.random().toString(36).slice(2, 8);
  return prefix + Date.now().toString(36) + r;
}

// ---------- macro math ----------
/** Nutrition for an entry or food line: per-serving values times servings (and an optional unit multiplier). */
export function lineTotals(line) {
  const s = num(line.servings, 1) * num(line.mult, 1);
  return {
    kcal: num(line.kcal) * s,
    protein: num(line.protein) * s,
    carbs: num(line.carbs) * s,
    fat: num(line.fat) * s,
  };
}
export function sumTotals(lines) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const l of lines || []) {
    const x = lineTotals(l);
    for (const k of MACROS) t[k] += x[k];
  }
  return t;
}
export function kcalFromMacros(p, c, f) { return num(p) * 4 + num(c) * 4 + num(f) * 9; }

export function emptyDay() { return { entries: [], water: 0, note: '', exercise: [] }; }

export function dayTotals(day) {
  const entries = day?.entries || [];
  const byMeal = {};
  for (const m of MEALS) byMeal[m] = sumTotals(entries.filter(e => e.meal === m));
  const exerciseKcal = (day?.exercise || []).reduce((a, x) => a + num(x.kcal), 0);
  const exerciseMin = (day?.exercise || []).reduce((a, x) => a + num(x.minutes), 0);
  return { total: sumTotals(entries), byMeal, exerciseKcal, exerciseMin };
}

/** Consumed vs goal, remaining, and floor flags. */
export function dayStatus(day, goals, { addExercise = false } = {}) {
  const g = { ...DEFAULT_GOALS, ...goals };
  const t = dayTotals(day);
  const kcalGoal = g.kcal + (addExercise ? t.exerciseKcal : 0);
  const remaining = {
    kcal: kcalGoal - t.total.kcal,
    protein: g.protein - t.total.protein,
    carbs: g.carbs - t.total.carbs,
    fat: g.fat - t.total.fat,
  };
  const logged = (day?.entries || []).length > 0;
  return {
    ...t,
    goals: { ...g, kcal: kcalGoal },
    remaining,
    logged,
    underKcalFloor: logged && t.total.kcal < g.kcalFloor,
    underProteinFloor: logged && t.total.protein < g.proteinFloor,
    proteinToFloor: Math.max(0, g.proteinFloor - t.total.protein),
    proteinHit: t.total.protein >= g.protein,
  };
}

// ---------- recipes ----------
/** Per-serving nutrition from a recipe's ingredient lines. */
export function recipePerServing(recipe) {
  const total = sumTotals(recipe.ingredients || []);
  const n = Math.max(num(recipe.servings, 1), 0.0001);
  const per = {};
  for (const k of MACROS) per[k] = total[k] / n;
  return { total, per };
}
export function recipeToFood(recipe) {
  const { per } = recipePerServing(recipe);
  return {
    id: 'recipe-' + recipe.id,
    name: recipe.name,
    brand: 'Recipe',
    serving: recipe.servingLabel || '1 serving',
    kcal: round1(per.kcal), protein: round1(per.protein), carbs: round1(per.carbs), fat: round1(per.fat),
    altServings: recipe.altServings || [],
    source: 'recipe',
    recipeId: recipe.id,
    estimate: !!recipe.estimate,
  };
}

// ---------- recent / frequent ----------
export function entryKey(e) {
  return e.foodId ? `id:${e.foodId}` : `n:${(e.name || '').toLowerCase()}|${(e.serving || '').toLowerCase()}`;
}
/** Scan diary for foods used, newest first, with counts. */
export function foodUsage(days, { limitDays = 120, today = dateKey() } = {}) {
  const map = new Map();
  const keys = Object.keys(days || {}).filter(k => daysBetween(k, today) <= limitDays).sort().reverse();
  for (const k of keys) {
    for (const e of days[k].entries || []) {
      if (e.quick) continue;
      const key = entryKey(e);
      const u = map.get(key);
      if (u) { u.count++; } else { map.set(key, { key, count: 1, last: k, entry: e }); }
    }
  }
  return [...map.values()];
}
export function recentFoods(days, n = 25, opts) {
  return foodUsage(days, opts).sort((a, b) => (a.last < b.last ? 1 : a.last > b.last ? -1 : 0)).slice(0, n);
}
export function frequentFoods(days, n = 25, opts) {
  return foodUsage(days, opts).sort((a, b) => b.count - a.count || (a.last < b.last ? 1 : -1)).slice(0, n);
}

/** High-protein suggestions to close a protein gap. candidates: food-like objects with per-serving values. */
export function proteinSuggestions(candidates, gap, n = 5) {
  if (gap <= 0) return [];
  const seen = new Set();
  return candidates
    .filter(f => num(f.protein) >= 8 && num(f.kcal) > 0)
    .filter(f => { const k = (f.name || '').toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
    .map(f => ({ ...f, density: num(f.protein) / num(f.kcal) }))
    .sort((a, b) => b.density - a.density || b.protein - a.protein)
    .slice(0, n);
}

// ---------- weight ----------
export function sortWeights(weights) {
  return [...(weights || [])].filter(w => isDateKey(w.date) && num(w.lb) > 0).sort((a, b) => (a.date < b.date ? -1 : 1));
}
/** 7-day trailing average for each weigh-in date. */
export function weightTrend(weights, window = 7) {
  const ws = sortWeights(weights);
  return ws.map((w, i) => {
    const inWin = ws.slice(0, i + 1).filter(x => daysBetween(x.date, w.date) < window);
    const avg = inWin.reduce((a, x) => a + num(x.lb), 0) / inWin.length;
    return { date: w.date, lb: num(w.lb), avg };
  });
}
export function avgWeightBetween(weights, from, to) {
  const ws = sortWeights(weights).filter(w => w.date >= from && w.date <= to);
  if (!ws.length) return null;
  return ws.reduce((a, w) => a + num(w.lb), 0) / ws.length;
}
/** Change in 7-day average weight: last 7 days vs the 7 days before. */
export function weeklyWeightChange(weights, today = dateKey()) {
  const cur = avgWeightBetween(weights, addDays(today, -6), today);
  const prev = avgWeightBetween(weights, addDays(today, -13), addDays(today, -7));
  if (cur == null || prev == null) return null;
  return cur - prev;
}

// ---------- weekly summary ----------
export function weekSummary(state, monday) {
  const goals = { ...DEFAULT_GOALS, ...(state.settings?.goals || {}) };
  const dates = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const rows = dates.map(d => {
    const day = state.days?.[d];
    const st = dayStatus(day || emptyDay(), goals);
    return { date: d, logged: st.logged, kcal: st.total.kcal, protein: st.total.protein, proteinHit: st.proteinHit,
      proteinFloorHit: st.logged && !st.underProteinFloor, underKcalFloor: st.underKcalFloor, exerciseMin: st.exerciseMin };
  });
  const logged = rows.filter(r => r.logged);
  const avg = k => (logged.length ? logged.reduce((a, r) => a + r[k], 0) / logged.length : 0);
  const sunday = dates[6];
  const wAvg = avgWeightBetween(state.weights, monday, sunday);
  const wPrev = avgWeightBetween(state.weights, addDays(monday, -7), addDays(monday, -1));
  return {
    monday, sunday, rows,
    daysLogged: logged.length,
    avgKcal: avg('kcal'), avgProtein: avg('protein'),
    proteinGoalDays: logged.filter(r => r.proteinHit).length,
    proteinFloorDays: logged.filter(r => r.proteinFloorHit).length,
    underKcalFloorDays: logged.filter(r => r.underKcalFloor).length,
    exerciseMin: rows.reduce((a, r) => a + r.exerciseMin, 0),
    weightAvg: wAvg, weightPrevAvg: wPrev,
    weightChange: wAvg != null && wPrev != null ? wAvg - wPrev : null,
  };
}

// ---------- streaks ----------
/** Count consecutive days ending today (or yesterday if today isn't done yet) where test(day) is true. */
export function streak(days, test, today = dateKey()) {
  let d = test(days?.[today], today) ? today : addDays(today, -1);
  let n = 0;
  while (test(days?.[d], d) && n < 3660) { n++; d = addDays(d, -1); }
  return n;
}
export function streaks(state, today = dateKey()) {
  const goals = { ...DEFAULT_GOALS, ...(state.settings?.goals || {}) };
  const logged = (day) => !!day && (day.entries || []).length > 0;
  return {
    logging: streak(state.days, logged, today),
    proteinFloor: streak(state.days, (day) => logged(day) && dayStatus(day, goals).total.protein >= goals.proteinFloor, today),
    weighIn: streak(Object.fromEntries(sortWeights(state.weights).map(w => [w.date, true])), (v) => !!v, today),
  };
}

// ---------- quick-add links (bot logging) ----------
export function b64urlEncode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64urlDecode(s) {
  let t = String(s).trim().replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  while (t.length % 4) t += '=';
  const bin = atob(t);
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
export function encodeQuickAdd(payload) { return b64urlEncode(JSON.stringify(payload)); }
export function buildQuickAddUrl(base, payload) { return `${base.replace(/#.*$/, '')}#add=${encodeQuickAdd(payload)}`; }

/** Stable short hash (FNV-1a) used to detect a link that was already applied. */
export function hashString(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

/**
 * Validate and normalize a quick-add / import-day payload.
 * Accepts one object {date, meal, items:[...]}, an array of them, or {days:[...]}.
 * Item values (kcal, protein, carbs, fat) are PER SERVING; servings defaults to 1.
 * Returns {groups:[{date, meal, items:[normalized entries]}], id, note?}
 */
function hasTrainingFields(g) {
  return !!(g && (g.workout || g.workouts || g.lift || g.lifts || g.run || g.runs || g.weight != null || g.shift != null || g.delete || g.remove || g.update));
}

export function normalizePayload(input, { today = dateKey(), now = new Date() } = {}) {
  let p = input;
  if (typeof p === 'string') p = parsePayloadText(p);
  const list = Array.isArray(p) ? p : Array.isArray(p?.days) ? p.days : [p];
  if (!list.length) throw new Error('Nothing to add.');
  const groups = [];
  for (const g of list) {
    if (!g || typeof g !== 'object') throw new Error('Each day must be an object.');
    const date = resolveDate(g.date, today);
    const defMeal = normalizeMeal(g.meal) || mealForTime(now);
    const items = Array.isArray(g.items) ? g.items : [];
    if (!items.length && !g.note && g.water == null && !g.exercise && !hasTrainingFields(g)) throw new Error('No items.');
    const out = items.map((it, i) => {
      if (!it || typeof it !== 'object') throw new Error(`Item ${i + 1} is not an object.`);
      const name = String(it.name || '').trim().slice(0, 120);
      if (!name) throw new Error(`Item ${i + 1} has no name.`);
      const protein = num(it.protein ?? it.p), carbs = num(it.carbs ?? it.c), fat = num(it.fat ?? it.f);
      let kcal = it.kcal ?? it.calories ?? it.cal;
      kcal = kcal == null || kcal === '' ? kcalFromMacros(protein, carbs, fat) : num(kcal);
      const servings = num(it.servings ?? it.qty, 1);
      for (const [k, v] of Object.entries({ kcal, protein, carbs, fat, servings })) {
        if (!(v >= 0) || v > 20000) throw new Error(`Item ${i + 1} has a bad ${k}.`);
      }
      if (servings === 0) throw new Error(`Item ${i + 1} has 0 servings.`);
      return {
        meal: normalizeMeal(it.meal) || defMeal,
        name, brand: it.brand ? String(it.brand).slice(0, 80) : '',
        serving: String(it.serving || '1 serving').slice(0, 60),
        servings, kcal, protein, carbs, fat,
        estimate: !!it.estimate,
        source: 'link',
      };
    });
    const exercise = (Array.isArray(g.exercise) ? g.exercise : g.exercise ? [g.exercise] : []).map(x => ({
      type: String(x.type || x.name || 'Exercise').slice(0, 60), minutes: num(x.minutes), kcal: num(x.kcal ?? x.calories),
    }));
    groups.push({ date, meal: defMeal, items: out, note: g.note ? String(g.note).slice(0, 2000) : '',
      water: g.water == null ? null : num(g.water), exercise });
  }
  const id = String(p?.id || hashString(JSON.stringify(input)));
  return { groups, id, training: extractTraining(p, resolveDate, today), ops: extractOps(p, resolveDate, today) };
}

/** Accept raw JSON, a base64url string, or a full link containing #add=... */
export function parsePayloadText(text) {
  const t = String(text).trim();
  if (!t) throw new Error('Paste something first.');
  const m = t.match(/#add=([A-Za-z0-9_\-=]+)/);
  if (m) return JSON.parse(b64urlDecode(m[1]));
  if (t.startsWith('{') || t.startsWith('[')) return JSON.parse(t);
  if (/^[A-Za-z0-9_\-=\s]+$/.test(t)) return JSON.parse(b64urlDecode(t));
  throw new Error('Could not read that. Paste JSON or a Fuel Log link.');
}

// ---------- state ----------
export function emptyState() {
  return {
    version: 1,
    settings: { goals: { ...DEFAULT_GOALS }, addExercise: false, theme: 'dark', exerciseDefaultV2: true },
    days: {}, foods: {}, recipes: {}, weights: [], appliedLinks: [], seedVersion: 0,
    savedMeals: [], favorites: [], workouts: [], lifts: [], runs: [],
  };
}
export function getDay(state, key) {
  if (!state.days[key]) state.days[key] = emptyDay();
  const d = state.days[key];
  d.entries ||= []; d.exercise ||= []; d.water ||= 0; d.note ||= '';
  return d;
}
export function pruneDay(state, key) {
  const d = state.days[key];
  if (d && !d.entries.length && !d.exercise.length && !d.water && !d.note && !d.shift) delete state.days[key];
}

/** Apply a normalized payload to state. Returns number of items added. */
export function applyPayload(state, payload, { synced = false } = {}) {
  let n = 0;
  // Corrections run first, so a payload that deletes and re-adds a record acts as a replace.
  if (payload.ops && (payload.ops.deletes.length || payload.ops.updates.length)) { const r = applyOps(state, payload.ops); n += r.deleted + r.updated; }
  for (const g of payload.groups) {
    const day = getDay(state, g.date);
    for (const it of g.items) { day.entries.push({ id: uid('e'), ...it, ...(synced ? { synced: true, syncId: payload.id } : {}) }); n++; }
    if (g.note) day.note = day.note ? `${day.note}\n${g.note}` : g.note;
    if (g.water != null) day.water = Math.max(0, num(day.water) + g.water);
    for (const x of g.exercise) day.exercise.push({ id: uid('x'), ...x });
    pruneDay(state, g.date);
  }
  if (payload.training) applyTraining(state, payload.training, setWeight);
  if (payload.id) {
    state.appliedLinks = [...(state.appliedLinks || []).filter(x => x !== payload.id), payload.id].slice(-3000);
  }
  return n;
}

export function copyEntries(state, fromKey, toKey, meal = null, toMeal = null) {
  const src = state.days[fromKey]?.entries || [];
  const pick = meal ? src.filter(e => e.meal === meal) : src;
  if (!pick.length) return 0;
  const day = getDay(state, toKey);
  for (const e of pick) day.entries.push({ ...e, id: uid('e'), meal: toMeal || e.meal });
  return pick.length;
}

/** Validate a full backup and return a clean state. Throws on invalid data. */
export function validateBackup(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('Not a Fuel Log backup.');
  if (obj.app && obj.app !== 'fuel-log') throw new Error('This backup is from a different app.');
  const s = obj.state || obj;
  if (!s.days || typeof s.days !== 'object') throw new Error('Backup has no diary data.');
  const st = emptyState();
  st.settings = { ...st.settings, ...(s.settings || {}), goals: { ...DEFAULT_GOALS, ...(s.settings?.goals || {}) } };
  for (const [k, d] of Object.entries(s.days)) {
    if (!isDateKey(k)) continue;
    st.days[k] = { ...emptyDay(), ...d, entries: Array.isArray(d.entries) ? d.entries : [], exercise: Array.isArray(d.exercise) ? d.exercise : [] };
  }
  st.foods = s.foods && typeof s.foods === 'object' ? s.foods : {};
  st.recipes = s.recipes && typeof s.recipes === 'object' ? s.recipes : {};
  st.weights = sortWeights(s.weights || []);
  st.appliedLinks = Array.isArray(s.appliedLinks) ? s.appliedLinks : [];
  st.seedVersion = num(s.seedVersion);
  for (const k of ['savedMeals', 'favorites', 'workouts', 'lifts', 'runs']) st[k] = Array.isArray(s[k]) ? s[k] : [];
  return st;
}
export function makeBackup(state) {
  return { app: 'fuel-log', exportedAt: new Date().toISOString(), state };
}

/** Upsert a weigh-in (one per date). */
export function setWeight(state, date, lb) {
  state.weights = sortWeights([...(state.weights || []).filter(w => w.date !== date), ...(num(lb) > 0 ? [{ date, lb: round1(lb) }] : [])]);
}

// ---------- calendar ----------
/** Month grid for a calendar picker, weeks starting Sunday. Returns array of weeks, each 7 cells: 'YYYY-MM-DD' or null. */
export function monthGrid(year, month /* 0-based */) {
  const first = new Date(year, month, 1, 12);
  const lead = first.getDay(); // Sun=0
  const daysInMonth = new Date(year, month + 1, 0, 12).getDate();
  const cells = Array(lead).fill(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(`${year}-${pad(month + 1)}-${pad(d)}`);
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
/** Shift a (year, month) pair by n months. */
export function shiftMonth(year, month, n) {
  const d = new Date(year, month + n, 1, 12);
  return { year: d.getFullYear(), month: d.getMonth() };
}
export function monthTitle(year, month) {
  return new Date(year, month, 1, 12).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}
/** Decide whether a touch gesture is a horizontal day swipe. Returns -1 (previous day), +1 (next day) or 0. */
export function swipeDirection(dx, dy, { minX = 60, ratio = 1.5 } = {}) {
  if (Math.abs(dx) < minX || Math.abs(dx) < Math.abs(dy) * ratio) return 0;
  return dx < 0 ? 1 : -1; // swipe left -> next day, swipe right -> previous day
}
/** The Sunday on or before key (weeks start Sunday). */
export function sundayOf(key) {
  const d = parseKey(key);
  return addDays(key, -d.getDay());
}
/** The 7 date keys Sunday..Saturday of the week containing key. */
export function weekDays(key) {
  const s = sundayOf(key);
  return Array.from({ length: 7 }, (_, i) => addDays(s, i));
}
/** "December 2026" for the week shown: the month holding most of the 7 days. */
export function weekMonthTitle(days) {
  const counts = new Map();
  for (const k of days) { const m = k.slice(0, 7); counts.set(m, (counts.get(m) || 0) + 1); }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
  const [y, m] = best.split('-').map(Number);
  return monthTitle(y, m - 1);
}
/** True if the day has any food entries. */
export function dayHasEntries(days, key) {
  return !!days?.[key] && (days[key].entries || []).length > 0;
}
