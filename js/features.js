// Fuel Log features (push 2): protein pace, saved meals, favorites, shift days,
// workouts / lifts / runs, weekly reviews (Sunday–Saturday) and chart helpers.
// Pure functions only (no DOM), unit-tested in Node.
import {
  num, round1, uid, dateKey, addDays, daysBetween, isDateKey, sundayOf, parseKey,
  dayStatus, lineTotals, DEFAULT_GOALS, MEALS, mdDate,
} from './core.js';

// ---------- lift name aliases ----------
/** Names that always mean the same lift. Keys are lower-case; the value is the canonical display name. */
export const LIFT_ALIASES = { 'barbell deadlift': 'Barbell conventional deadlift' };
export function canonLiftName(name) {
  const n = String(name ?? '').trim();
  return LIFT_ALIASES[n.toLowerCase()] || n;
}

// ---------- collections ----------
export function ensureCollections(state) {
  state.savedMeals ||= [];
  state.favorites ||= [];
  state.workouts ||= [];
  state.lifts ||= [];
  state.runs ||= [];
  state.deletedSeeds ||= [];
  for (const l of state.lifts) { const c = canonLiftName(l.name); if (c !== l.name) l.name = c; }
  for (const d of Object.values(state.days || {})) if (d && d.shift == null) d.shift = false;
  return state;
}

const goalsOf = (state) => ({ ...DEFAULT_GOALS, ...(state.settings?.goals || {}) });

// ---------- protein pace ----------
/** Expected share of the day's protein eaten by a given hour (6:00 → 0, 21:00 → 1). */
export function dayFraction(now = new Date(), startH = 6, endH = 21) {
  const h = now.getHours() + now.getMinutes() / 60;
  return Math.min(1, Math.max(0, (h - startH) / (endH - startH)));
}
/**
 * Protein still needed to reach the floor and the goal, plus a pace hint.
 * Past days are judged as finished days; future days have no pace.
 */
export function proteinPace(protein, goals, { now = new Date(), when = 'today' } = {}) {
  const g = { ...DEFAULT_GOALS, ...(goals || {}) };
  const p = num(protein);
  const toFloor = Math.max(0, g.proteinFloor - p);
  const toGoal = Math.max(0, g.protein - p);
  let status, hint;
  if (p >= g.protein) { status = 'goal'; hint = 'Protein goal reached'; }
  else if (when === 'past') {
    status = p >= g.proteinFloor ? 'floor' : 'behind';
    hint = p >= g.proteinFloor ? 'Floor met' : `${Math.round(toFloor)} g short of the floor`;
  } else if (when === 'future') { status = 'future'; hint = ''; }
  else {
    const frac = dayFraction(now);
    const expected = g.protein * frac;
    const diff = p - expected;
    if (diff >= -10) { status = 'onpace'; hint = diff >= 10 ? 'Ahead of pace' : 'On pace for the protein goal'; }
    else { status = 'behind'; hint = `Behind pace by about ${Math.round(-diff)} g for this time of day`; }
  }
  return { protein: p, toFloor, toGoal, floor: g.proteinFloor, goal: g.protein, status, hint };
}

// ---------- saved meals ----------
export function savedMealTotals(meal) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const it of meal?.items || []) {
    const lt = lineTotals(it);
    for (const k of Object.keys(t)) t[k] += lt[k];
  }
  return t;
}
/** Snapshot the entries of one meal on a day as a saved meal. */
export function mealFromEntries(entries, name, mealSlot = null) {
  const items = (entries || []).map(e => ({
    name: e.name, brand: e.brand || '', serving: e.serving || '1 serving', servings: num(e.servings, 1),
    kcal: num(e.kcal), protein: num(e.protein), carbs: num(e.carbs), fat: num(e.fat), estimate: !!e.estimate,
  }));
  return { id: uid('sm'), name: String(name || 'Saved meal').slice(0, 60), meal: mealSlot, items };
}
/** Log a saved meal into a day. Returns number of items added. */
export function logSavedMeal(state, savedId, date, mealSlot) {
  const sm = (state.savedMeals || []).find(m => m.id === savedId);
  if (!sm) return 0;
  if (!state.days[date]) state.days[date] = { entries: [], water: 0, note: '', exercise: [] };
  const day = state.days[date];
  const slot = mealSlot || sm.meal || 'snacks';
  for (const it of sm.items) day.entries.push({ id: uid('e'), ...it, meal: slot, source: 'saved-meal' });
  sm.uses = num(sm.uses) + 1;
  sm.lastUsed = date;
  return sm.items.length;
}

// ---------- workouts, lifts, runs ----------
export function normZones(z) {
  const out = [0, 0, 0, 0, 0];
  if (!z) return out;
  if (Array.isArray(z)) { for (let i = 0; i < 5; i++) out[i] = Math.max(0, num(z[i])); return out; }
  if (typeof z === 'object') for (let i = 1; i <= 5; i++) out[i - 1] = Math.max(0, num(z[i] ?? z['z' + i] ?? z['zone' + i]));
  return out;
}
const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);
const str = (x, n = 200) => (x == null ? '' : String(x).trim().slice(0, n));

export function normalizeWorkout(w, date) {
  const kcal = num(w.kcal ?? w.kcalBurned ?? w.calories ?? w.caloriesBurned);
  const zones = normZones(w.zones ?? w.hrZones ?? w.zoneMinutes);
  return {
    id: uid('w'), date: isDateKey(w.date) ? w.date : date,
    title: str(w.title ?? w.name ?? 'Workout', 80) || 'Workout',
    details: str(w.details ?? w.description ?? w.notes, 4000),
    kcal, minutes: num(w.minutes ?? w.duration ?? w.durationMin),
    miles: num(w.miles ?? w.distance), runMinutes: num(w.runMinutes),
    session: str(w.session ?? w.ehSession ?? w.everydayHeroes, 40),
    zones, restingHr: num(w.restingHr ?? w.restingHR), vo2max: num(w.vo2max ?? w.vo2Max),
    done: !!w.done, kind: str(w.kind ?? w.type, 30),
    uncertain: !!w.uncertain, kcalEstimate: str(w.kcalEstimate, 40),
    movements: Array.isArray(w.movements) ? w.movements.map(m => ({
      name: str(m.name, 100), weight: num(m.weight ?? m.weight_lb), load: str(m.load ?? m.load_desc, 60),
      reps: str(m.reps, 20), sets: str(m.sets ?? m.sets_or_rounds, 20), perSide: !!(m.perSide ?? m.per_side), note: str(m.note ?? m.notes, 300),
    })) : [],
  };
}
export function normalizeLift(l, date) {
  return {
    id: uid('l'), date: isDateKey(l.date) ? l.date : date,
    name: canonLiftName(str(l.name ?? l.lift ?? l.exercise, 80)) || 'Lift',
    weight: num(l.weight ?? l.lb ?? l.lbs), reps: num(l.reps), repsText: typeof l.reps === 'string' && !/^\d+(\.\d+)?$/.test(l.reps.trim()) ? str(l.reps, 20) : '',
    sets: Math.max(1, num(l.sets, 1)), setsKnown: l.sets != null,
    perSide: !!l.perSide, load: str(l.load, 60), note: str(l.note, 200),
  };
}
export function normalizeRun(r, date) {
  return {
    id: uid('r'), date: isDateKey(r.date) ? r.date : date,
    miles: num(r.miles ?? r.distance), minutes: num(r.minutes ?? r.duration ?? r.durationMin),
    kcal: num(r.kcal ?? r.calories), zones: normZones(r.zones ?? r.hrZones ?? r.zoneMinutes),
    title: str(r.title, 80),
  };
}
/** Epley estimated one-rep max. */
export function epley(weight, reps) {
  const w = num(weight), r = num(reps);
  if (w <= 0 || r <= 0) return 0;
  return r === 1 ? w : w * (1 + r / 30);
}

// ---------- training items, filters, weekly summary (Workouts tab) ----------
/** Everyday Heroes session number 1-7 for a workout (from `session` or an "EH #n" title), else 0. */
export function ehSessionOf(w) {
  const m = String(w?.session ?? '').match(/\d+/);
  if (m && +m[0] >= 1 && +m[0] <= 7) return +m[0];
  const t = String(w?.title ?? '').match(/\bEH\s*(?:session\s*)?#?\s*([1-7])\b/i);
  return t ? +t[1] : 0;
}
export function isRunWorkout(w) {
  return num(w?.miles) > 0 || num(w?.runMinutes) > 0 || w?.kind === 'run' || /\brun(ning)?\b/i.test(String(w?.title || ''));
}
/** One flat, date-sorted list of everything trained: workouts, runs, diary exercise, and lift-only days. */
export function trainingItems(state) {
  const items = [];
  const liftsBy = new Map();
  for (const l of state.lifts || []) { if (!liftsBy.has(l.date)) liftsBy.set(l.date, []); liftsBy.get(l.date).push(l); }
  const dated = new Set();
  for (const w of state.workouts || []) {
    const eh = ehSessionOf(w);
    const types = [];
    if (eh) types.push('eh' + eh);
    if (isRunWorkout(w)) types.push('run');
    if (liftsBy.has(w.date) || (w.movements || []).some(m => num(m.weight) > 0)) types.push('lift');
    items.push({ key: 'w:' + w.id, kind: 'workout', id: w.id, date: w.date, title: w.title, minutes: num(w.minutes), kcal: num(w.kcal), miles: num(w.miles), runMinutes: num(w.runMinutes), zones: w.zones || [], eh, types, w });
    dated.add(w.date);
  }
  for (const r of state.runs || []) {
    items.push({ key: 'r:' + r.id, kind: 'run', id: r.id, date: r.date, title: r.title || 'Run', minutes: num(r.minutes), kcal: num(r.kcal), miles: num(r.miles), runMinutes: num(r.minutes), zones: r.zones || [], eh: 0, types: ['run'], w: r });
    dated.add(r.date);
  }
  for (const [date, day] of Object.entries(state.days || {})) {
    for (const x of day.exercise || []) items.push({ key: 'x:' + x.id, kind: 'diary', id: x.id, date, title: x.type || 'Exercise', minutes: num(x.minutes), kcal: num(x.kcal), miles: 0, runMinutes: 0, zones: [], eh: 0, types: ['other'], w: x });
  }
  for (const [date, ls] of liftsBy) {
    if (dated.has(date)) continue;
    items.push({ key: 'l:' + date, kind: 'liftday', id: date, date, title: `Lifts · ${ls.length} set${ls.length === 1 ? '' : 's'}`, minutes: 0, kcal: 0, miles: 0, runMinutes: 0, zones: [], eh: 0, types: ['lift'], w: null });
  }
  return items.sort((a, b) => (a.date === b.date ? (a.key < b.key ? -1 : 1) : a.date < b.date ? 1 : -1));
}
/** filter: 'all' | 'eh1'..'eh7' | 'run' | 'lift' */
export function filterItems(items, filter) {
  if (!filter || filter === 'all') return items;
  return items.filter(i => i.types.includes(filter));
}
/** Sunday–Saturday training summary for the Workouts tab. */
export function weekTraining(state, items, sunday) {
  const dates = Array.from({ length: 7 }, (_, i) => addDays(sunday, i));
  const inW = items.filter(i => i.date >= sunday && i.date <= dates[6]);
  const days = dates.map(date => { const xs = inW.filter(i => i.date === date); return { date, count: xs.length, minutes: xs.reduce((a, i) => a + i.minutes, 0), kcal: xs.reduce((a, i) => a + i.kcal, 0) }; });
  const zones = [0, 0, 0, 0, 0];
  for (const i of inW) (i.zones || []).forEach((v, j) => { zones[j] += num(v); });
  const runs = inW.filter(i => i.miles > 0);
  const miles = runs.reduce((a, i) => a + i.miles, 0);
  const runMin = runs.reduce((a, i) => a + (i.runMinutes || i.minutes), 0);
  const liftSets = (state.lifts || []).filter(l => l.date >= sunday && l.date <= dates[6]).reduce((a, l) => a + (l.setsKnown === false ? 1 : Math.max(1, num(l.sets, 1))), 0);
  return {
    sunday, saturday: dates[6], days,
    workouts: inW.filter(i => i.kind !== 'liftday').length,
    activeDays: days.filter(d => d.count > 0).length,
    minutes: inW.reduce((a, i) => a + i.minutes, 0), kcal: inW.reduce((a, i) => a + i.kcal, 0),
    miles, pace: paceText(miles, runMin), zones, liftSets,
    sessions: [...new Set(inW.map(i => i.eh).filter(Boolean))].sort((a, b) => a - b),
    runCount: runs.length,
  };
}
/** Per-date lift sessions for the progression chart: best weight, best est. 1RM, volume. */
export function liftSessions(lifts) {
  const by = new Map();
  for (const l of lifts) {
    if (!by.has(l.date)) by.set(l.date, { date: l.date, weight: 0, e1rm: 0, volume: 0 });
    const r = by.get(l.date);
    const sets = l.setsKnown === false ? 1 : Math.max(1, num(l.sets, 1));
    r.weight = Math.max(r.weight, num(l.weight)); r.e1rm = Math.max(r.e1rm, epley(l.weight, l.reps));
    r.volume += num(l.weight) * num(l.reps) * sets;
  }
  return [...by.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}
/** Pull run split chips ("14:22/13:29/13:27") out of a workout's free-text details. */
export function parseSplits(details) {
  const m = String(details || '').match(/splits?[^\d]{0,12}((?:\d{1,2}:\d{2}\s*\/\s*)+\d{1,2}:\d{2})/i);
  return m ? m[1].split('/').map(x => x.trim()) : [];
}

/** Pace in min/mile as "m:ss"; '' if unknown. */
export function paceText(miles, minutes) {
  if (!(num(miles) > 0) || !(num(minutes) > 0)) return '';
  const p = num(minutes) / num(miles);
  let m = Math.floor(p), s = Math.round((p - m) * 60);
  if (s === 60) { m++; s = 0; }
  return `${m}:${String(s).padStart(2, '0')}`;
}
export function minutesText(min) {
  const m = Math.round(num(min));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

/** Exercise calories for a day: diary exercise + workout kcal + run kcal. */
export function burnedKcal(state, date) {
  const day = state.days?.[date];
  let k = (day?.exercise || []).reduce((a, x) => a + num(x.kcal), 0);
  for (const w of state.workouts || []) if (w.date === date) k += num(w.kcal);
  for (const r of state.runs || []) if (r.date === date) k += num(r.kcal);
  return k;
}
/** Training minutes for a day: diary exercise + workouts + runs. */
export function trainingMinutes(state, date) {
  const day = state.days?.[date];
  let m = (day?.exercise || []).reduce((a, x) => a + num(x.minutes), 0);
  for (const w of state.workouts || []) if (w.date === date) m += num(w.minutes);
  for (const r of state.runs || []) if (r.date === date) m += num(r.minutes);
  return m;
}
export function zonesForDay(state, date) {
  const z = [0, 0, 0, 0, 0];
  for (const w of [...(state.workouts || []), ...(state.runs || [])]) if (w.date === date) (w.zones || []).forEach((v, i) => { z[i] += num(v); });
  return z;
}

/** Lift history grouped by lift name: sessions with best set, e1RM and PRs. */
export function liftHistory(lifts) {
  const by = new Map();
  for (const l of [...(lifts || [])].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const key = canonLiftName(l.name).toLowerCase();
    if (!by.has(key)) by.set(key, { name: canonLiftName(l.name), sets: [] });
    by.get(key).sets.push({ ...l, e1rm: epley(l.weight, l.reps) });
  }
  return [...by.values()].map(g => {
    let bestW = 0, bestE = 0;
    const points = g.sets.map(s => {
      const prWeight = s.weight > bestW && s.weight > 0;
      const prE1rm = s.e1rm > bestE && s.e1rm > 0;
      bestW = Math.max(bestW, s.weight); bestE = Math.max(bestE, s.e1rm);
      return { ...s, prWeight, prE1rm };
    });
    return { name: g.name, sets: points, bestWeight: bestW, bestE1rm: bestE };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

/** Sunday–Saturday weeks ending with the week containing `today`, oldest first. */
export function sundayWeeks(today, n) {
  const s = sundayOf(today);
  return Array.from({ length: n }, (_, i) => addDays(s, -7 * (n - 1 - i)));
}
export function weekRangeLabel(sunday) {
  const f = (k) => mdDate(k);
  return `${f(sunday)} – ${f(addDays(sunday, 6))}`;
}

/** Workouts per Sunday–Saturday week and the streak of consecutive weeks with ≥1 workout. */
export function workoutsPerWeek(state, today, n = 8) {
  const weeks = sundayWeeks(today, n).map(sun => {
    const end = addDays(sun, 6);
    const inW = (x) => x.date >= sun && x.date <= end;
    const count = (state.workouts || []).filter(inW).length + (state.runs || []).filter(inW).length +
      Object.entries(state.days || {}).filter(([d, day]) => d >= sun && d <= end && (day.exercise || []).length).reduce((a, [, day]) => a + day.exercise.length, 0);
    return { sunday: sun, count };
  });
  // streak: current week counts if it has a workout; otherwise start from last week
  let streak = 0;
  for (let i = weeks.length - 1; i >= 0; i--) {
    if (weeks[i].count > 0) streak++;
    else if (i === weeks.length - 1) continue;
    else break;
  }
  return { weeks, streak };
}

// ---------- day logging / streaks with shift days ----------
/** Anything logged on the day: food, water, exercise, note, workout, run, lift, weigh-in. */
export function dayHasAnything(state, date) {
  const d = state.days?.[date];
  if (d && ((d.entries || []).length || num(d.water) > 0 || (d.exercise || []).length || String(d.note || '').trim())) return true;
  if ((state.workouts || []).some(w => w.date === date)) return true;
  if ((state.runs || []).some(r => r.date === date)) return true;
  if ((state.lifts || []).some(l => l.date === date)) return true;
  if ((state.weights || []).some(w => w.date === date)) return true;
  return false;
}
/** A day counts for the logging streak if it has food, or it is an "On shift" day with anything logged. */
export function dayCountsForStreak(state, date) {
  const d = state.days?.[date];
  if (d && (d.entries || []).length) return true;
  return !!(d && d.shift) && dayHasAnything(state, date);
}
export function loggingStreak(state, today = dateKey()) {
  let d = dayCountsForStreak(state, today) ? today : addDays(today, -1);
  let n = 0;
  while (dayCountsForStreak(state, d) && n < 3660) { n++; d = addDays(d, -1); }
  return n;
}

// ---------- weekly review (Sunday–Saturday) ----------
export function weekReview(state, sunday, today = dateKey()) {
  const g = goalsOf(state);
  const dates = Array.from({ length: 7 }, (_, i) => addDays(sunday, i));
  const rows = dates.map(date => {
    const day = state.days?.[date] || { entries: [] };
    const st = dayStatus(day, g);
    const logged = (day.entries || []).length > 0;
    return {
      date, logged, future: date > today,
      kcal: st.total.kcal, protein: st.total.protein, carbs: st.total.carbs, fat: st.total.fat,
      kcalFloorHit: logged && st.total.kcal >= g.kcalFloor,
      proteinFloorHit: logged && st.total.protein >= g.proteinFloor,
      proteinGoalHit: logged && st.total.protein >= g.protein,
      shift: !!day.shift,
    };
  });
  const logged = rows.filter(r => r.logged);
  const avg = (k) => (logged.length ? logged.reduce((a, r) => a + r[k], 0) / logged.length : 0);
  return {
    sunday, saturday: dates[6], rows,
    daysLogged: logged.length,
    avgKcal: avg('kcal'), avgProtein: avg('protein'), avgCarbs: avg('carbs'), avgFat: avg('fat'),
    kcalFloorDays: logged.filter(r => r.kcalFloorHit).length,
    proteinFloorDays: logged.filter(r => r.proteinFloorHit).length,
    proteinGoalDays: logged.filter(r => r.proteinGoalHit).length,
    goals: g,
  };
}

// ---------- ranges and series for charts ----------
export const RANGES = { week: 7, month: 30, '3m': 91, year: 365 };
/** Dates for a range ending today. Week = the Sunday–Saturday week containing today. */
export function rangeDates(range, today = dateKey()) {
  if (range === 'week') { const s = sundayOf(today); return Array.from({ length: 7 }, (_, i) => addDays(s, i)); }
  const n = RANGES[range] || 7;
  return Array.from({ length: n }, (_, i) => addDays(today, -(n - 1 - i)));
}
/** Per-day nutrition series. */
export function nutritionSeries(state, dates) {
  const g = goalsOf(state);
  return dates.map(date => {
    const day = state.days?.[date] || { entries: [] };
    const t = dayStatus(day, g).total;
    const byMeal = {};
    for (const m of MEALS) byMeal[m] = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
    for (const e of day.entries || []) {
      const lt = lineTotals(e);
      const m = MEALS.includes(e.meal) ? e.meal : 'snacks';
      for (const k of Object.keys(lt)) if (k in byMeal[m]) byMeal[m][k] += lt[k];
    }
    return { date, logged: (day.entries || []).length > 0, kcal: t.kcal, protein: t.protein, carbs: t.carbs, fat: t.fat, byMeal, burned: burnedKcal(state, date) };
  });
}
/** Macro split as % of calories from protein/carbs/fat (4/4/9). */
export function macroPercents(t) {
  const p = num(t.protein) * 4, c = num(t.carbs) * 4, f = num(t.fat) * 9;
  const tot = p + c + f;
  if (!tot) return { protein: 0, carbs: 0, fat: 0 };
  return { protein: (p / tot) * 100, carbs: (c / tot) * 100, fat: (f / tot) * 100 };
}
/** Top foods by total calories or protein over a set of dates. */
export function topFoods(state, dates, by = 'kcal', n = 8) {
  const set = new Set(dates);
  const map = new Map();
  for (const [date, day] of Object.entries(state.days || {})) {
    if (!set.has(date)) continue;
    for (const e of day.entries || []) {
      const key = String(e.name || '').trim().toLowerCase();
      if (!key) continue;
      const lt = lineTotals(e);
      const cur = map.get(key) || { name: e.name, count: 0, kcal: 0, protein: 0 };
      cur.count += 1; cur.kcal += lt.kcal; cur.protein += lt.protein;
      map.set(key, cur);
    }
  }
  return [...map.values()].sort((a, b) => b[by] - a[by]).slice(0, n);
}
/** Nutrients by meal across dates (logged days only for averages). */
export function mealBreakdown(series) {
  const out = {};
  for (const m of MEALS) out[m] = { kcal: 0, protein: 0 };
  let total = 0;
  for (const s of series) for (const m of MEALS) { out[m].kcal += s.byMeal[m].kcal; out[m].protein += s.byMeal[m].protein; total += s.byMeal[m].kcal; }
  for (const m of MEALS) out[m].pct = total ? (out[m].kcal / total) * 100 : 0;
  return { byMeal: out, total };
}

/** Daily weight trend: for each weigh-in, trailing 7-day average (rounded to 0.1). */
export function smoothedWeights(weights, window = 7) {
  const ws = [...(weights || [])].filter(w => isDateKey(w.date) && num(w.lb) > 0).sort((a, b) => (a.date < b.date ? -1 : 1));
  return ws.map((w, i) => {
    const inWin = ws.slice(0, i + 1).filter(x => daysBetween(x.date, w.date) < window);
    return { date: w.date, lb: round1(w.lb), avg: Math.round((inWin.reduce((a, x) => a + num(x.lb), 0) / inWin.length) * 10) / 10 };
  });
}

// ---------- payload extras (bot inbox / quick-add links) ----------
/**
 * Extract workout / weight / lift / run objects from a raw payload (object or array of day objects).
 * Returns { workouts, lifts, runs, weights:[{date, lb}] } normalized, dates resolved with resolveDate.
 */
export function extractTraining(input, resolveDate, today = dateKey()) {
  const list = Array.isArray(input) ? input : Array.isArray(input?.days) ? input.days : [input];
  const out = { workouts: [], lifts: [], runs: [], weights: [] };
  for (const g of list) {
    if (!g || typeof g !== 'object') continue;
    const date = resolveDate(g.date, today);
    for (const w of arr(g.workout ?? g.workouts)) if (w && typeof w === 'object') out.workouts.push(normalizeWorkout(w, date));
    for (const l of arr(g.lift ?? g.lifts)) if (l && typeof l === 'object') out.lifts.push(normalizeLift(l, date));
    for (const r of arr(g.run ?? g.runs)) if (r && typeof r === 'object') out.runs.push(normalizeRun(r, date));
    if (g.weight != null) {
      const lb = typeof g.weight === 'object' ? num(g.weight.lb ?? g.weight.weight) : num(g.weight);
      const wd = typeof g.weight === 'object' && g.weight.date ? resolveDate(g.weight.date, today) : date;
      if (lb > 0) out.weights.push({ date: wd, lb: round1(lb) });
    }
    if (g.shift != null) out.shift = { date, on: !!g.shift };
  }
  // top-level training fields when the payload wraps days
  if (!Array.isArray(input) && Array.isArray(input?.days)) {
    const date = resolveDate(input.date, today);
    for (const w of arr(input.workout ?? input.workouts)) if (w && typeof w === 'object') out.workouts.push(normalizeWorkout(w, date));
    for (const l of arr(input.lift ?? input.lifts)) if (l && typeof l === 'object') out.lifts.push(normalizeLift(l, date));
    for (const r of arr(input.run ?? input.runs)) if (r && typeof r === 'object') out.runs.push(normalizeRun(r, date));
    if (input.weight != null && typeof input.weight !== 'object') out.weights.push({ date, lb: round1(input.weight) });
  }
  return out;
}
export function hasTraining(t) { return !!(t && (t.workouts.length || t.lifts.length || t.runs.length || t.weights.length || t.shift)); }


// ---------- inbox corrections: delete / update payload fields ----------
const OP_TYPES = { workout: 'workouts', run: 'runs', lift: 'lifts', exercise: 'exercise', food: 'entries', entry: 'entries', item: 'entries', weight: 'weights' };
const arrOf = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);
/** Read `delete` / `update` (aliases: remove) from an inbox payload. Selectors are flat objects: {type, id?, date?, title|name?, miles?, minutes?, kcal?, weight?, reps?, sets?, meal?}. */
export function extractOps(input, resolveDate, today = dateKey()) {
  const out = { deletes: [], updates: [] };
  const list = Array.isArray(input) ? input : Array.isArray(input?.days) ? [...input.days, input] : [input];
  for (const g of list) {
    if (!g || typeof g !== 'object') continue;
    const dflt = g.date != null ? resolveDate(g.date, today) : null;
    const norm = (sel) => {
      if (!sel || typeof sel !== 'object') return null;
      const type = OP_TYPES[String(sel.type || '').toLowerCase()] ? String(sel.type).toLowerCase() : null;
      if (!type) return null;
      const s = { ...sel, type: type === 'entry' || type === 'item' ? 'food' : type };
      if (s.date != null) s.date = resolveDate(s.date, today); else if (dflt) s.date = dflt;
      if (!s.id && !s.date) return null; // refuse unscoped selectors
      return s;
    };
    for (const d of arrOf(g.delete ?? g.remove)) { const s = norm(d); if (s) out.deletes.push(s); else out.invalid = (out.invalid || 0) + 1; }
    for (const u of arrOf(g.update)) {
      const s = norm(u && typeof u === 'object' ? { type: u.type, ...(u.match || {}) } : null); const set = u?.set;
      if (s && set && typeof set === 'object') out.updates.push({ match: s, set }); else out.invalid = (out.invalid || 0) + 1;
    }
  }
  return out;
}
export function hasOps(o) { return !!(o && (o.deletes.length || o.updates.length)); }

function opRecords(state, sel) {
  const t = sel.type;
  if (t === 'workout') return { arr: state.workouts, kind: 'list' };
  if (t === 'run') return { arr: state.runs, kind: 'list' };
  if (t === 'lift') return { arr: state.lifts, kind: 'list' };
  if (t === 'weight') return { arr: state.weights, kind: 'list' };
  const day = sel.date ? state.days?.[sel.date] : null;
  if (t === 'exercise') return { arr: day ? day.exercise : [], kind: 'day', day, key: 'exercise' };
  return { arr: day ? day.entries : [], kind: 'day', day, key: 'entries' };
}
const near = (a, b) => Math.abs(num(a) - num(b)) < 0.05;
function opMatches(rec, sel) {
  if (sel.id) return rec.id === sel.id;
  if (sel.date && rec.date && rec.date !== sel.date) return false;
  const name = String(rec.title ?? rec.name ?? rec.type ?? '').toLowerCase();
  const want = sel.title ?? sel.name;
  if (want != null && want !== '') {
    const w = sel.type === 'lift' ? canonLiftName(want).toLowerCase() : String(want).toLowerCase();
    const n = sel.type === 'lift' ? canonLiftName(rec.name).toLowerCase() : name;
    if (!(n === w || n.includes(w))) return false;
  }
  if (sel.meal != null && rec.meal !== sel.meal) return false;
  for (const k of ['miles', 'minutes', 'kcal', 'reps', 'sets', 'runMinutes', 'protein', 'carbs', 'fat']) if (sel[k] != null && !near(rec[k], sel[k])) return false;
  if (sel.weight != null && !near(sel.type === 'weight' ? rec.lb : rec.weight, sel.weight)) return false;
  if (sel.lb != null && !near(rec.lb, sel.lb)) return false;
  return true;
}
function opFind(state, sel) {
  const { arr, kind, day, key } = opRecords(state, sel);
  return { hits: arr.filter(r => opMatches(r, sel)), arr, kind, day, key };
}
const MAX_OP_HITS = 25;
/** Apply deletes then updates. Returns { deleted, updated, skipped } (skipped = selectors that matched nothing or too many). */
export function applyOps(state, ops) {
  ensureCollections(state);
  const res = { deleted: 0, updated: 0, skipped: 0 };
  for (const sel of ops.deletes || []) {
    const { hits, kind, day, key } = opFind(state, sel);
    if (!hits.length || hits.length > MAX_OP_HITS) { res.skipped++; continue; }
    const gone = new Set(hits);
    if (kind === 'list') {
      const name = { workout: 'workouts', run: 'runs', lift: 'lifts', weight: 'weights' }[sel.type];
      state[name] = state[name].filter(r => !gone.has(r));
    } else if (day) { day[key] = day[key].filter(r => !gone.has(r)); }
    res.deleted += hits.length;
  }
  for (const { match, set } of ops.updates || []) {
    const { hits } = opFind(state, match);
    if (!hits.length || hits.length > MAX_OP_HITS) { res.skipped++; continue; }
    for (const rec of hits) { applySet(rec, match.type, set); res.updated++; }
  }
  return res;
}
function applySet(rec, type, set) {
  const nums = { workout: ['minutes', 'kcal', 'miles', 'runMinutes', 'restingHr', 'vo2max'], run: ['miles', 'minutes', 'kcal'], lift: ['weight', 'reps', 'sets'], exercise: ['minutes', 'kcal'], food: ['kcal', 'protein', 'carbs', 'fat', 'servings'], weight: ['lb'] }[type] || [];
  const strs = { workout: ['title', 'details', 'session', 'kind', 'kcalEstimate'], run: ['title'], lift: ['name', 'load', 'note'], exercise: ['type'], food: ['name', 'brand', 'serving'], weight: [] }[type] || [];
  for (const k of nums) if (set[k] != null) rec[k] = k === 'lb' ? round1(set[k]) : num(set[k]);
  for (const k of strs) if (set[k] != null) rec[k] = k === 'name' && type === 'lift' ? canonLiftName(str(set[k], 80)) : str(set[k], k === 'details' ? 4000 : 140);
  if (type === 'exercise' && set.name != null && set.type == null) rec.type = str(set.name, 80);
  if (type === 'food' && set.meal != null && MEALS.includes(String(set.meal))) rec.meal = String(set.meal);
  if (type === 'workout') {
    for (const k of ['done', 'uncertain']) if (set[k] != null) rec[k] = !!set[k];
    if (set.zones != null) rec.zones = normZones(set.zones);
    if (set.movements != null) rec.movements = normalizeWorkout({ movements: set.movements }, rec.date).movements;
  }
  if (type === 'run' && set.zones != null) rec.zones = normZones(set.zones);
  if (type === 'lift') { if (set.sets != null) rec.setsKnown = true; if (set.perSide != null) rec.perSide = !!set.perSide; }
  if (set.date != null && isDateKey(set.date) && type !== 'exercise' && type !== 'food' && type !== 'weight') rec.date = set.date;
}

/** Merge training objects into state. Workouts on the same date with the same title are replaced (update). */
export function applyTraining(state, t, setWeight) {
  ensureCollections(state);
  let n = 0;
  for (const w of t.workouts || []) {
    const i = state.workouts.findIndex(x => x.date === w.date && x.title.toLowerCase() === w.title.toLowerCase());
    if (i >= 0) state.workouts[i] = { ...state.workouts[i], ...w, id: state.workouts[i].id, done: w.done || state.workouts[i].done };
    else state.workouts.push(w);
    n++;
  }
  for (const l of t.lifts || []) { state.lifts.push(l); n++; }
  for (const r of t.runs || []) { state.runs.push(r); n++; }
  for (const w of t.weights || []) { setWeight(state, w.date, w.lb); n++; }
  if (t.shift) {
    if (!state.days[t.shift.date]) state.days[t.shift.date] = { entries: [], water: 0, note: '', exercise: [] };
    state.days[t.shift.date].shift = t.shift.on; n++;
  }
  return n;
}

// ---------- bulk history import (e.g. MyFitnessPal export via the private gist) ----------
/**
 * History file shape:
 * { kind: 'fuel-history', id, days: { 'YYYY-MM-DD': { entries: [...], exercise: [...] } },
 *   weights: [{date, lb}], workouts: [...], lifts: [...], runs: [...],
 *   replace: { foodDates: [...], exerciseDates: [...] } }
 * Applied once per id (tracked in appliedLinks). On replace dates the day's food (or exercise)
 * is replaced by the import's, so earlier assistant entries for those dates don't double up.
 */
export function applyHistory(state, h, setWeight) {
  ensureCollections(state);
  if (!h || h.kind !== 'fuel-history' || !h.id) return { applied: false };
  if ((state.appliedLinks || []).includes(h.id)) return { applied: false, skipped: true };
  const res = { applied: true, entries: 0, exercise: 0, weights: 0, workouts: 0, lifts: 0, runs: 0, replacedDays: 0 };
  const rep = h.replace || {};
  const mealKey = (m) => (MEALS.includes(String(m || '').toLowerCase()) ? String(m).toLowerCase() : 'snacks');
  for (const date of rep.foodDates || []) if (state.days[date] && (rep.replaceAll || true)) { state.days[date].entries = []; res.replacedDays++; }
  for (const date of rep.exerciseDates || []) if (state.days[date]) state.days[date].exercise = [];
  // Additive correction hooks (README "Corrections"): clear these dates' records before the import re-adds them.
  const drop = (arr, dates) => (dates && dates.length ? arr.filter(x => !dates.includes(x.date)) : arr);
  state.workouts = drop(state.workouts, rep.workoutDates);
  state.runs = drop(state.runs, rep.runDates);
  state.lifts = drop(state.lifts, rep.liftDates);
  if (rep.weightDates?.length) state.weights = state.weights.filter(w => !rep.weightDates.includes(w.date));
  for (const [date, d] of Object.entries(h.days || {})) {
    if (!isDateKey(date)) continue;
    if (!state.days[date]) state.days[date] = { entries: [], water: 0, note: '', exercise: [] };
    const day = state.days[date];
    for (const e of d.entries || []) {
      day.entries.push({ id: uid('e'), meal: mealKey(e.meal), name: str(e.name, 140) || 'Quick Add', brand: str(e.brand, 80), serving: str(e.serving, 80) || '1 serving',
        servings: 1, kcal: num(e.kcal), protein: num(e.protein), carbs: num(e.carbs), fat: num(e.fat), source: 'history', importId: h.id, ...(e.nameConfidence ? { nameConfidence: e.nameConfidence } : {}) });
      res.entries++;
    }
    for (const x of d.exercise || []) { day.exercise.push({ id: uid('x'), type: str(x.type ?? x.name, 80) || 'Exercise', minutes: num(x.minutes), kcal: num(x.kcal), importId: h.id }); res.exercise++; }
  }
  for (const w of h.weights || []) if (isDateKey(w.date) && num(w.lb) > 0) { setWeight(state, w.date, w.lb); res.weights++; }
  const wkey = (w) => `${w.date}|${String(w.title).toLowerCase()}`;
  const have = new Set(state.workouts.map(wkey));
  for (const w of h.workouts || []) {
    const nw = { ...normalizeWorkout(w, w.date), importId: h.id };
    const i = state.workouts.findIndex(x => wkey(x) === wkey(nw));
    if (i >= 0) { state.workouts[i] = { ...nw, id: state.workouts[i].id, done: nw.done || state.workouts[i].done }; res.workouts++; continue; }
    state.workouts.push(nw); have.add(wkey(nw)); res.workouts++;
  }
  const lkey = (l) => `${l.date}|${String(l.name).toLowerCase()}|${num(l.weight)}|${l.repsText || num(l.reps)}`;
  // Drop preloaded seed lifts that the import also contains (same date, lift and weight).
  const impKeys = new Set((h.lifts || []).map(l => `${l.date}|${String(l.name).toLowerCase()}|${num(l.weight)}`));
  state.lifts = state.lifts.filter(l => !(String(l.id).startsWith('lift-seed') && impKeys.has(`${l.date}|${String(l.name).toLowerCase()}|${num(l.weight)}`)));
  const haveL = new Set(state.lifts.map(lkey));
  for (const l of h.lifts || []) { const nl = { ...normalizeLift(l, l.date), importId: h.id }; if (haveL.has(lkey(nl))) continue; state.lifts.push(nl); haveL.add(lkey(nl)); res.lifts++; }
  for (const r of h.runs || []) { state.runs.push({ ...normalizeRun(r, r.date), importId: h.id }); res.runs++; }
  state.appliedLinks = [...(state.appliedLinks || []), h.id].slice(-3000);
  return res;
}
