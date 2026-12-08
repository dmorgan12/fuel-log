import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/core.js';
import { SEED_FOODS, SEED_RECIPES } from '../js/seed.js';

const close = (a, b, eps = 0.051) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test('dates', () => {
  assert.equal(C.addDays('2026-12-08', -1), '2026-12-07');
  assert.equal(C.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(C.addDays('2024-03-01', -1), '2024-02-29');
  assert.equal(C.addDays('2026-11-01', 1), '2026-11-02'); // DST end
  assert.equal(C.addDays('2026-03-08', 1), '2026-03-09'); // DST start
  assert.equal(C.weekStart('2026-12-08'), '2026-12-07'); // Tue -> Mon
  assert.equal(C.weekStart('2026-12-13'), '2026-12-07'); // Sun -> Mon
  assert.equal(C.weekStart('2026-12-07'), '2026-12-07');
  assert.equal(C.resolveDate('yesterday', '2026-12-08'), '2026-12-07');
  assert.equal(C.resolveDate(undefined, '2026-12-08'), '2026-12-08');
  assert.equal(C.resolveDate(-2, '2026-12-08'), '2026-12-06');
  assert.throws(() => C.resolveDate('2026-02-30'));
  assert.equal(C.isDateKey('2026-02-29'), false);
  assert.equal(C.friendlyDate('2026-12-07', '2026-12-08'), 'Yesterday');
});

test('meal for time', () => {
  assert.equal(C.mealForTime(new Date(2026, 11, 8, 7, 0)), 'breakfast');
  assert.equal(C.mealForTime(new Date(2026, 11, 8, 12, 30)), 'lunch');
  assert.equal(C.mealForTime(new Date(2026, 11, 8, 18, 0)), 'dinner');
  assert.equal(C.mealForTime(new Date(2026, 11, 8, 23, 0)), 'snacks');
  assert.equal(C.mealForTime(new Date(2026, 11, 8, 2, 0)), 'snacks');
  assert.equal(C.normalizeMeal('Snack'), 'snacks');
  assert.throws(() => C.normalizeMeal('brunch'));
});

test('macro math with servings and unit multipliers', () => {
  const sugar = SEED_FOODS.find(f => f.id === 'seed-cane-sugar');
  // 1.75 Tbsp = 1.75 servings of the 1 Tbsp unit (mult 3)
  const t = C.lineTotals({ ...sugar, mult: 3, servings: 1.75 });
  close(t.kcal, 84); close(t.carbs, 22.05);
  const day = { entries: [
    { meal: 'breakfast', kcal: 72, protein: 6.3, carbs: 0.4, fat: 4.8, servings: 3 },
    { meal: 'lunch', kcal: 200, protein: 38, carbs: 2, fat: 4.5, servings: 1 },
  ], exercise: [{ kcal: 300, minutes: 25 }] };
  const st = C.dayStatus(day, C.DEFAULT_GOALS);
  close(st.total.kcal, 416); close(st.total.protein, 56.9);
  close(st.byMeal.breakfast.kcal, 216);
  assert.equal(st.underKcalFloor, true);
  assert.equal(st.underProteinFloor, true);
  close(st.remaining.kcal, 2300 - 416);
  close(st.proteinToFloor, 180 - 56.9);
  const st2 = C.dayStatus(day, C.DEFAULT_GOALS, { addExercise: true });
  close(st2.remaining.kcal, 2300 + 300 - 416);
  const empty = C.dayStatus(C.emptyDay(), C.DEFAULT_GOALS);
  assert.equal(empty.underKcalFloor, false, 'empty day is not flagged');
  assert.equal(C.kcalFromMacros(10, 10, 10), 170);
});

test('recipes: Lizzie\'s Bread per slice and per loaf', () => {
  const r = SEED_RECIPES.find(x => x.id === 'lizzies-bread');
  const { total, per } = C.recipePerServing(r);
  close(total.kcal, 2710, 10);
  close(per.kcal, 113, 0.5); close(per.carbs, 22, 0.5); close(per.fat, 1.5, 0.1); close(per.protein, 3, 0.35);
  const loaf = { kcal: per.kcal * 12, carbs: per.carbs * 12, fat: per.fat * 12, protein: per.protein * 12 };
  close(loaf.kcal, 1355, 5); close(loaf.carbs, 264, 2); close(loaf.fat, 18, 1); close(loaf.protein, 33, 1);
  const food = C.recipeToFood(r);
  assert.equal(food.altServings[0].mult, 12);
  const cookie = C.recipeToFood(SEED_RECIPES.find(x => x.id === 'raisin-cookie'));
  assert.equal(cookie.kcal, 92); assert.equal(cookie.estimate, true);
});

test('seed foods are sane (kcal roughly matches macros)', () => {
  for (const f of SEED_FOODS) {
    const k = C.kcalFromMacros(f.protein, f.carbs, f.fat);
    assert.ok(Math.abs(k - f.kcal) <= Math.max(25, f.kcal * 0.2), `${f.name}: ${f.kcal} vs ${k}`);
  }
});

test('quick-add link encode/decode round trip (unicode safe)', () => {
  const payload = { date: '2026-12-08', meal: 'lunch', items: [
    { name: 'Grilled Nuggets, 12 ct', servings: 1, kcal: 200, protein: 38, carbs: 2, fat: 4.5 },
    { name: 'Crème brûlée — “test” 🍮', servings: 0.5, kcal: 300, protein: 4, carbs: 30, fat: 18 },
  ] };
  const enc = C.encodeQuickAdd(payload);
  assert.match(enc, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(JSON.parse(C.b64urlDecode(enc)), payload);
  const url = C.buildQuickAddUrl('https://dmorgan12.github.io/fuel-log/', payload);
  assert.ok(url.startsWith('https://dmorgan12.github.io/fuel-log/#add='));
  assert.deepEqual(C.parsePayloadText(url), payload);
  assert.deepEqual(C.parsePayloadText(enc), payload);
  assert.deepEqual(C.parsePayloadText(JSON.stringify(payload)), payload);
  // Standard base64 (with + / =) also decodes.
  const std = Buffer.from(JSON.stringify(payload)).toString('base64');
  assert.deepEqual(JSON.parse(C.b64urlDecode(std)), payload);
});

test('normalizePayload: defaults, aliases, validation', () => {
  const now = new Date(2026, 11, 8, 12, 0);
  const r = C.normalizePayload({ date: 'yesterday', items: [{ name: 'A', p: 10, c: 5, f: 2 }] }, { today: '2026-12-08', now });
  assert.equal(r.groups[0].date, '2026-12-07');
  assert.equal(r.groups[0].items[0].meal, 'lunch');
  assert.equal(r.groups[0].items[0].kcal, 78);
  assert.equal(r.groups[0].items[0].servings, 1);
  const multi = C.normalizePayload([{ date: '2026-12-01', meal: 'dinner', items: [{ name: 'X', kcal: 1, meal: 'snack' }] }, { date: '2026-12-02', meal: 'breakfast', items: [{ name: 'Y', kcal: 2 }] }], { today: '2026-12-08' });
  assert.equal(multi.groups.length, 2);
  assert.equal(multi.groups[0].items[0].meal, 'snacks');
  assert.throws(() => C.normalizePayload({ items: [{ kcal: 5 }] }), /no name/);
  assert.throws(() => C.normalizePayload({ items: [{ name: 'x', kcal: -5 }] }), /bad kcal/);
  assert.throws(() => C.normalizePayload({ items: [{ name: 'x', kcal: 5, servings: 0 }] }), /0 servings/);
  assert.throws(() => C.normalizePayload({ meal: 'brunch', items: [{ name: 'x', kcal: 5 }] }), /Bad meal/);
  assert.throws(() => C.normalizePayload({ date: '12/08/2026', items: [{ name: 'x', kcal: 5 }] }), /Bad date/);
  assert.throws(() => C.parsePayloadText('hello world!'));
  const withId = C.normalizePayload({ id: 'abc', items: [{ name: 'x', kcal: 5 }] });
  assert.equal(withId.id, 'abc');
  // same input -> same id (duplicate detection)
  const a = C.normalizePayload({ items: [{ name: 'x', kcal: 5 }] }), b = C.normalizePayload({ items: [{ name: 'x', kcal: 5 }] });
  assert.equal(a.id, b.id);
});

test('applyPayload adds items, water, exercise, note and records id', () => {
  const s = C.emptyState();
  const p = C.normalizePayload({ id: 'L1', date: '2026-12-08', meal: 'lunch', water: 2, note: 'shift day', exercise: { type: 'Run', minutes: 25, kcal: 280 },
    items: [{ name: 'A', servings: 2, kcal: 100, protein: 10, carbs: 5, fat: 3 }] }, { today: '2026-12-08' });
  assert.equal(C.applyPayload(s, p), 1);
  const d = s.days['2026-12-08'];
  assert.equal(d.entries.length, 1); assert.equal(d.water, 2); assert.equal(d.note, 'shift day'); assert.equal(d.exercise[0].kcal, 280);
  close(C.dayTotals(d).total.kcal, 200);
  assert.ok(s.appliedLinks.includes('L1'));
});

test('copy meal / day', () => {
  const s = C.emptyState();
  C.getDay(s, '2026-12-07').entries.push({ id: '1', meal: 'breakfast', name: 'Egg', kcal: 72, servings: 3 }, { id: '2', meal: 'lunch', name: 'B', kcal: 10 });
  assert.equal(C.copyEntries(s, '2026-12-07', '2026-12-08', 'breakfast'), 1);
  assert.equal(s.days['2026-12-08'].entries[0].meal, 'breakfast');
  assert.notEqual(s.days['2026-12-08'].entries[0].id, '1');
  assert.equal(C.copyEntries(s, '2026-12-07', '2026-12-08'), 2);
  assert.equal(s.days['2026-12-08'].entries.length, 3);
  assert.equal(C.copyEntries(s, '2026-12-01', '2026-12-08'), 0);
  assert.equal(C.copyEntries(s, '2026-12-07', '2026-12-09', 'lunch', 'dinner'), 1);
  assert.equal(s.days['2026-12-09'].entries[0].meal, 'dinner');
});

test('weight trend and weekly change', () => {
  const ws = [];
  for (let i = 0; i < 14; i++) ws.push({ date: C.addDays('2026-11-25', i), lb: 220 - i * 0.2 });
  const tr = C.weightTrend(ws);
  close(tr[0].avg, 220);
  close(tr[6].avg, (220 + 218.8) / 2, 0.01);
  const ch = C.weeklyWeightChange(ws, '2026-12-08');
  close(ch, -1.4, 0.01);
  const s = C.emptyState(); C.setWeight(s, '2026-12-08', 180.2); C.setWeight(s, '2026-12-08', 180.4); C.setWeight(s, '2026-12-07', 181);
  assert.equal(s.weights.length, 2); assert.equal(s.weights[1].lb, 180.4);
  C.setWeight(s, '2026-12-07', 0); assert.equal(s.weights.length, 1);
  assert.equal(C.weeklyWeightChange([], '2026-12-08'), null);
});

test('weekly summary and streaks', () => {
  const s = C.emptyState();
  const mon = '2026-11-30';
  for (let i = 0; i < 5; i++) {
    C.getDay(s, C.addDays(mon, i)).entries.push({ id: 'x' + i, meal: 'lunch', name: 'Food', kcal: 2000 + i * 100, protein: i < 3 ? 205 : 170, servings: 1 });
  }
  s.weights = [{ date: '2026-11-24', lb: 182 }, { date: '2026-12-01', lb: 181 }, { date: '2026-12-03', lb: 180 }];
  const w = C.weekSummary(s, mon);
  assert.equal(w.daysLogged, 5);
  close(w.avgKcal, 2200);
  assert.equal(w.proteinGoalDays, 3);
  assert.equal(w.proteinFloorDays, 3);
  close(w.weightChange, -1.5);
  const st = C.streaks(s, '2026-12-05');
  assert.equal(st.logging, 5); // Sat not logged yet -> counts through Fri
  assert.equal(st.proteinFloor, 0);
  assert.equal(C.streaks(s, '2026-12-07').logging, 0);
});

test('recent / frequent / protein suggestions', () => {
  const s = C.emptyState();
  C.getDay(s, '2026-12-06').entries.push({ id: 'a', name: 'Nuggets', serving: '12 ct', kcal: 200, protein: 38 });
  C.getDay(s, '2026-12-07').entries.push({ id: 'b', name: 'Nuggets', serving: '12 ct', kcal: 200, protein: 38 }, { id: 'c', name: 'Banana', serving: '1', kcal: 105, protein: 1.3 }, { id: 'q', name: 'Quick add', kcal: 300, quick: true });
  const rec = C.recentFoods(s.days, 10, { today: '2026-12-08' });
  assert.equal(rec.length, 2);
  const fr = C.frequentFoods(s.days, 10, { today: '2026-12-08' });
  assert.equal(fr[0].entry.name, 'Nuggets'); assert.equal(fr[0].count, 2);
  const sug = C.proteinSuggestions([{ name: 'Nuggets', kcal: 200, protein: 38 }, { name: 'Banana', kcal: 105, protein: 1.3 }, { name: 'Yogurt', kcal: 140, protein: 20 }], 50);
  assert.deepEqual(sug.map(x => x.name), ['Nuggets', 'Yogurt']);
  assert.deepEqual(C.proteinSuggestions([{ name: 'x', kcal: 1, protein: 10 }], 0), []);
});

test('backup validate round trip', () => {
  const s = C.emptyState(); C.getDay(s, '2026-12-08').entries.push({ id: 'e', meal: 'lunch', name: 'x', kcal: 1 });
  s.days['bad-key'] = { entries: [] };
  const b = JSON.parse(JSON.stringify(C.makeBackup(s)));
  const v = C.validateBackup(b);
  assert.equal(v.days['2026-12-08'].entries.length, 1);
  assert.equal(v.days['bad-key'], undefined);
  assert.throws(() => C.validateBackup({ app: 'other', state: {} }));
  assert.throws(() => C.validateBackup({ foo: 1 }));
});

test('week strip and calendar helpers', () => {
  assert.equal(C.sundayOf('2026-12-08'), '2026-12-06'); // Tue -> Sun
  assert.equal(C.sundayOf('2026-12-06'), '2026-12-06');
  assert.equal(C.sundayOf('2026-12-12'), '2026-12-06'); // Sat
  assert.deepEqual(C.weekDays('2026-12-01'), ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
  assert.equal(C.weekMonthTitle(C.weekDays('2026-12-08')), 'December 2026');
  assert.equal(C.weekMonthTitle(C.weekDays('2026-12-01')), 'December 2026'); // 5 of 7 days in December
  assert.equal(C.weekMonthTitle(C.weekDays('2026-11-28')), 'November 2026');
  const g = C.monthGrid(2026, 11);
  assert.equal(g.length, 5); assert.equal(g[0][2], '2026-12-01'); assert.equal(g[0][0], null); assert.equal(g[4][4], '2026-12-31');
  assert.deepEqual(C.shiftMonth(2026, 0, -1), { year: 2025, month: 11 });
  assert.equal(C.swipeDirection(-80, 10), 1);
  assert.equal(C.swipeDirection(80, 10), -1);
  assert.equal(C.swipeDirection(-40, 0), 0);
  assert.equal(C.swipeDirection(-80, 70), 0);
  assert.equal(C.dayHasEntries({ '2026-12-08': { entries: [{}] } }, '2026-12-08'), true);
  assert.equal(C.dayHasEntries({ '2026-12-08': { entries: [] } }, '2026-12-08'), false);
});

test('logging streak: consecutive days with food, ending today or yesterday', () => {
  const t = '2026-12-08';
  const mk = (keys) => Object.fromEntries(keys.map(k => [k, { entries: [{ name: 'x', kcal: 1 }] }]));
  const daysBack = (n, skipToday = false) => Array.from({ length: n }, (_, i) => C.addDays(t, -(i + (skipToday ? 1 : 0))));
  assert.equal(C.streaks({ days: mk(daysBack(72)) }, t).logging, 72);
  assert.equal(C.streaks({ days: mk(daysBack(5, true)) }, t).logging, 5, 'today empty -> counts through yesterday');
  const gap = mk(['2026-12-08', '2026-12-07', '2026-12-05']);
  assert.equal(C.streaks({ days: gap }, t).logging, 2);
  assert.equal(C.streaks({ days: {} }, t).logging, 0);
  assert.equal(C.streaks({ days: { '2026-12-06': { entries: [{ kcal: 1 }] } } }, t).logging, 0, 'older than yesterday breaks it');
  assert.equal(C.streaks({ days: { '2026-12-08': { entries: [], water: 3 } } }, t).logging, 0, 'water only is not a log');
});
