import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/core.js';
import * as F from '../js/features.js';

test('protein pace: to floor / to goal and time-of-day hint', () => {
  const noon = new Date(2026, 11, 8, 13, 30); // halfway through 6:00–21:00 → expected 100 g
  const p = F.proteinPace(60, {}, { now: noon });
  assert.equal(p.toFloor, 120); assert.equal(p.toGoal, 140);
  assert.equal(p.status, 'behind');
  const ok = F.proteinPace(95, {}, { now: noon });
  assert.equal(ok.status, 'onpace');
  assert.equal(F.proteinPace(205, {}, { now: noon }).status, 'goal');
});

test('logging streak: shift day counts only if anything logged', () => {
  const s = C.emptyState();
  const t = '2026-12-08';
  const food = (d) => { C.getDay(s, d).entries.push({ id: d, meal: 'lunch', name: 'x', servings: 1, kcal: 1 }); };
  food('2026-12-05'); food('2026-12-07'); food(t);
  C.getDay(s, '2026-12-06').shift = true; // shift but nothing logged → breaks
  assert.equal(F.loggingStreak(s, t), 2);
  C.getDay(s, '2026-12-06').water = 2; // shift + water → counts
  assert.equal(F.loggingStreak(s, t), 4);
});

test('saved meals: snapshot and one-tap log', () => {
  const s = C.emptyState();
  const sm = F.mealFromEntries([{ name: 'Eggs', servings: 4, kcal: 71.5, protein: 6, carbs: 0.5, fat: 4.75 }], 'Usual breakfast', 'breakfast');
  s.savedMeals.push(sm);
  assert.equal(Math.round(F.savedMealTotals(sm).kcal), 286);
  assert.equal(F.logSavedMeal(s, sm.id, '2026-12-08'), 1);
  assert.equal(s.days['2026-12-08'].entries[0].meal, 'breakfast');
});

test('training payload: workout, weight, lift, run via inbox normalization', () => {
  const s = C.emptyState();
  const n = C.normalizePayload({ id: 't1', date: '2026-12-07', workout: { title: 'EH Session #1', details: 'Squat/pull', kcal: 300, zones: { 1: 5, 2: 20 } },
    weight: 216.24, lifts: [{ name: 'Barbell front squat', weight: 135, reps: 8 }], run: { miles: 3, minutes: 28.5 } });
  C.applyPayload(s, n);
  assert.equal(s.workouts.length, 1);
  assert.deepEqual(s.workouts[0].zones, [5, 20, 0, 0, 0]);
  assert.equal(s.weights[0].lb, 216.2);
  assert.equal(s.lifts.length, 1);
  assert.equal(s.runs.length, 1);
  assert.equal(F.paceText(3, 28.5), '9:30');
  assert.equal(Math.round(F.epley(135, 8)), 171);
  // same workout re-sent with same id is skipped by inbox; different id same title/date updates
  const n2 = C.normalizePayload({ id: 't2', date: '2026-12-07', workout: { title: 'EH Session #1', done: true } });
  C.applyPayload(s, n2);
  assert.equal(s.workouts.length, 1);
  assert.equal(s.workouts[0].done, true);
});

test('exercise object with name from inbox lands in diary exercise', () => {
  const s = C.emptyState();
  const n = C.normalizePayload({ id: 'e1', date: '2026-12-08', exercise: { name: 'Chopping wood', minutes: 40, kcal: 405 } });
  C.applyPayload(s, n);
  assert.deepEqual(s.days['2026-12-08'].exercise.map(x => [x.type, x.minutes, x.kcal]), [['Chopping wood', 40, 405]]);
});

test('backup keeps new collections', () => {
  const s = C.emptyState();
  s.savedMeals.push({ id: 'a', name: 'A', items: [] });
  s.workouts.push({ id: 'w', date: '2026-12-01', title: 'W' });
  const b = C.validateBackup(JSON.parse(JSON.stringify(C.makeBackup(s))));
  assert.equal(b.savedMeals.length, 1);
  assert.equal(b.workouts.length, 1);
});

test('Sunday–Saturday weekly review', () => {
  const s = C.emptyState();
  C.getDay(s, '2026-12-06').entries.push({ meal: 'lunch', name: 'a', servings: 1, kcal: 2000, protein: 190 }); // Sunday
  C.getDay(s, '2026-12-07').entries.push({ meal: 'lunch', name: 'b', servings: 1, kcal: 1700, protein: 150 });
  const r = F.weekReview(s, '2026-12-06', '2026-12-08');
  assert.equal(r.saturday, '2026-12-12');
  assert.equal(r.daysLogged, 2);
  assert.equal(r.avgKcal, 1850);
  assert.equal(r.kcalFloorDays, 1);
  assert.equal(r.proteinFloorDays, 1);
});

test('history import: replaces flagged dates, applies once, drops duplicate seed lifts', () => {
  const s = C.emptyState();
  C.applyPayload(s, C.normalizePayload({ id: 'bot-1', date: '2026-12-08', meal: 'lunch', items: [{ name: 'bot nuggets', kcal: 200 }] }), { synced: true });
  s.lifts.push({ id: 'lift-seed-front-squat', date: '2026-12-07', name: 'Barbell front squat', weight: 135, reps: 8, sets: 1 });
  const h = { kind: 'fuel-history', id: 'h1',
    days: { '2026-12-08': { entries: [{ meal: 'lunch', name: 'MFP nuggets', kcal: 200, protein: 38 }] }, '2026-09-02': { entries: [{ meal: 'Breakfast', name: 'Honey', kcal: 70 }] } },
    weights: [{ date: '2026-08-17', lb: 200 }],
    lifts: [{ date: '2026-12-07', name: 'Barbell front squat', weight: 135, reps: 8, sets: 4 }],
    replace: { foodDates: ['2026-12-08'] } };
  const r = F.applyHistory(s, h, C.setWeight);
  assert.equal(r.applied, true);
  assert.deepEqual(s.days['2026-12-08'].entries.map(e => e.name), ['MFP nuggets']);
  assert.equal(s.days['2026-09-02'].entries[0].meal, 'breakfast');
  assert.equal(s.weights[0].lb, 200);
  assert.equal(s.lifts.length, 1);
  assert.equal(s.lifts[0].sets, 4);
  assert.equal(F.applyHistory(s, h, C.setWeight).skipped, true);
});

test('training items, filters and Sunday week summary', () => {
  const st = F.ensureCollections({ days: { '2026-12-07': { entries: [], exercise: [{ id: 'x1', type: 'Walk', minutes: 20, kcal: 90 }] } }, workouts: [], runs: [], lifts: [] });
  st.workouts.push(F.normalizeWorkout({ title: 'Station EH #1 Squat/Pull', session: '1', minutes: 24, kcal: 461, zones: [0, 0, 6, 14, 0] }, '2026-12-07'));
  st.workouts.push(F.normalizeWorkout({ title: 'Outdoor tempo run (EH #4)', minutes: 25, kcal: 300, miles: 2.8, runMinutes: 25 }, '2026-12-02'));
  st.lifts.push(F.normalizeLift({ name: 'Back squat', weight: 185, reps: 5, sets: 3 }, '2026-12-03'));
  const items = F.trainingItems(st);
  assert.equal(items.length, 4); // 2 workouts + diary walk + lift-only day
  assert.deepEqual(items[0].date, '2026-12-07');
  assert.equal(F.ehSessionOf({ title: 'Outdoor tempo run (EH #4)' }), 4);
  assert.equal(F.filterItems(items, 'eh1').length, 1);
  assert.equal(F.filterItems(items, 'eh4').length, 1);
  assert.equal(F.filterItems(items, 'run').length, 1);
  assert.equal(F.filterItems(items, 'lift').length, 1);
  const wk = F.weekTraining(st, items, '2026-12-06');
  assert.equal(wk.saturday, '2026-12-12');
  assert.equal(wk.workouts, 2); assert.equal(wk.minutes, 24 + 20); assert.equal(wk.kcal, 461 + 90);
  assert.equal(wk.liftSets, 0);
  const wk0 = F.weekTraining(st, items, '2026-11-29');
  assert.equal(wk0.workouts, 1); assert.equal(wk0.miles, 2.8); assert.equal(wk0.liftSets, 3); assert.deepEqual(wk0.sessions, [4]);
  assert.deepEqual(wk.sessions, [1]);
});
test('lift sessions, run splits', () => {
  const ls = [F.normalizeLift({ name: 'Squat', weight: 135, reps: 8, sets: 4 }, '2026-12-01'), F.normalizeLift({ name: 'Squat', weight: 145, reps: 5, sets: 1 }, '2026-12-01'), F.normalizeLift({ name: 'Squat', weight: 150, reps: 5 }, '2026-12-05')];
  const s = F.liftSessions(ls);
  assert.equal(s.length, 2); assert.equal(s[0].weight, 145); assert.equal(s[0].volume, 135 * 8 * 4 + 145 * 5);
  assert.deepEqual(F.parseSplits('673 ft climbing; negative splits 14:22/13:29/13:27/11:57; HR by mile 152/164'), ['14:22', '13:29', '13:27', '11:57']);
  assert.deepEqual(F.parseSplits('no splits here'), []);
});
test('history replace keys remove then re-add workouts, lifts and weights', () => {
  const st = F.ensureCollections({ days: {}, weights: [{ date: '2026-12-08', lb: 999 }], appliedLinks: [] });
  st.workouts.push(F.normalizeWorkout({ title: 'Wrong', kcal: 1 }, '2026-12-07'));
  st.lifts.push(F.normalizeLift({ name: 'Squat', weight: 1, reps: 1 }, '2026-12-07'));
  const setW = (s, d, lb) => { s.weights = [...s.weights.filter(w => w.date !== d), { date: d, lb }]; };
  const r = F.applyHistory(st, { kind: 'fuel-history', id: 'fix-1', replace: { workoutDates: ['2026-12-07'], liftDates: ['2026-12-07'], weightDates: ['2026-12-08'] },
    workouts: [{ date: '2026-12-07', title: 'Right', kcal: 400 }], lifts: [{ date: '2026-12-07', name: 'Squat', weight: 135, reps: 8 }] }, setW);
  assert.ok(r.applied);
  assert.deepEqual(st.workouts.map(w => w.title), ['Right']);
  assert.deepEqual(st.lifts.map(l => l.weight), [135]);
  assert.equal(st.weights.length, 0);
  // same date+title without replace updates in place, keeping id and done
  const id = st.workouts[0].id; st.workouts[0].done = true;
  F.applyHistory(st, { kind: 'fuel-history', id: 'fix-2', workouts: [{ date: '2026-12-07', title: 'Right', kcal: 450 }] }, setW);
  assert.equal(st.workouts.length, 1); assert.equal(st.workouts[0].kcal, 450); assert.equal(st.workouts[0].id, id); assert.equal(st.workouts[0].done, true);
});

test('inbox delete/update ops: selectors, merge-only update, safety, replace order', () => {
  const st = C.emptyState(); F.ensureCollections(st);
  const base = { date: '2026-12-09' };
  C.applyPayload(st, C.normalizePayload({ ...base, id: 'a', workout: { title: 'Norwegian 4x4', minutes: 0, details: 'keep me' }, run: { miles: 2.68, minutes: 30 } }));
  C.applyPayload(st, C.normalizePayload({ ...base, id: 'a2', run: { miles: 5, minutes: 50 }, lift: { name: 'Barbell deadlift', weight: 225, reps: 5, sets: 5 } }));
  assert.equal(st.runs.length, 2);
  assert.equal(st.lifts[0].name, 'Barbell conventional deadlift'); // alias
  // ops-only payload is valid; update merges only `set`; delete is selector-scoped
  const p = C.normalizePayload({ ...base, id: 'fix', delete: { type: 'run', miles: 2.68, minutes: 30 }, update: { type: 'workout', match: { title: 'norwegian' }, set: { miles: 2.68, runMinutes: 30 } } });
  assert.equal(p.ops.deletes.length, 1);
  assert.ok(C.applyPayload(st, p) >= 2);
  assert.deepEqual(st.runs.map(r => r.miles), [5]);
  const w = st.workouts[0];
  assert.equal(w.miles, 2.68); assert.equal(w.runMinutes, 30); assert.equal(w.details, 'keep me'); assert.equal(w.title, 'Norwegian 4x4');
  // no match / unscoped / too broad are skipped, never destructive
  assert.deepEqual(F.applyOps(st, F.extractOps({ date: '2026-12-09', delete: { type: 'run', miles: 99 } }, C.resolveDate)), { deleted: 0, updated: 0, skipped: 1 });
  const bad = F.extractOps({ delete: { type: 'run' }, update: { type: 'run', set: {} } }, C.resolveDate);
  assert.equal(bad.deletes.length, 0); assert.equal(bad.invalid, 2);
  assert.equal(st.runs.length, 1);
  // delete + add in one payload = replace (delete runs first)
  C.applyPayload(st, C.normalizePayload({ ...base, id: 'rep', delete: { type: 'run', minutes: 50 }, run: { miles: 5, minutes: 45 } }));
  assert.deepEqual(st.runs.map(r => r.minutes), [45]);
  // lift name selector honours the alias
  F.applyOps(st, F.extractOps({ date: '2026-12-09', delete: { type: 'lift', name: 'barbell deadlift' } }, C.resolveDate));
  assert.equal(st.lifts.length, 0);
});
