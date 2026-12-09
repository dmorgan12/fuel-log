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
