import * as C from './core.js';
import { SEED_FOODS, SEED_RECIPES, SEED_VERSION } from './seed.js';
import * as API from './api.js';
import * as SYNC from './sync.js';

const KEY = 'fuellog:v1';
const WORKOUT_APP = 'https://dmorgan12.github.io/workout-app/';
const $ = (s, el = document) => el.querySelector(s);
const view = $('#view');
const sheet = $('#sheet');
const sheetBody = $('#sheetBody');

// ---------- state ----------
let S = load();
const ui = {
  tab: 'diary', date: C.dateKey(), followToday: true,
  addMeal: null, searchTab: 'recent', query: '', results: [], resultsFor: '', searching: false, searchError: '',
  pick: null, morePage: null, recipeDraft: null, weekOffset: null,
};

function load() {
  let st;
  try {
    const raw = localStorage.getItem(KEY);
    st = raw ? C.validateBackup(JSON.parse(raw)) : C.emptyState();
    if (raw) { const parsed = JSON.parse(raw); st.deletedSeeds = parsed.deletedSeeds || []; st.settings.usdaKey = parsed.settings?.usdaKey || ''; }
  } catch (e) {
    console.error(e);
    // Keep the unreadable copy instead of overwriting it.
    try { localStorage.setItem(KEY + ':corrupt:' + Date.now(), localStorage.getItem(KEY) || ''); } catch (_) {}
    st = C.emptyState();
  }
  st.deletedSeeds ||= [];
  seed(st);
  return st;
}
function seed(st) {
  if (st.seedVersion >= SEED_VERSION) return;
  for (const f of SEED_FOODS) {
    if (!st.foods[f.id] && !st.deletedSeeds.includes(f.id)) st.foods[f.id] = { ...f, source: 'seed' };
  }
  for (const r of SEED_RECIPES) {
    if (!st.recipes[r.id] && !st.deletedSeeds.includes('recipe-' + r.id)) {
      st.recipes[r.id] = structuredClone(r);
      st.foods['recipe-' + r.id] = C.recipeToFood(r);
    }
  }
  st.seedVersion = SEED_VERSION;
  try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (_) {}
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch (e) { toast('Could not save. Storage may be full. Export a backup.'); }
}
let undoSnap = null;
function snapshot() { undoSnap = JSON.stringify(S); }
function undo() {
  if (!undoSnap) return;
  const parsed = JSON.parse(undoSnap);
  S = C.validateBackup(parsed); S.deletedSeeds = parsed.deletedSeeds || []; S.settings.usdaKey = parsed.settings?.usdaKey || '';
  undoSnap = null; save(); render(); toast('Undone');
}
const goals = () => ({ ...C.DEFAULT_GOALS, ...S.settings.goals });

// ---------- helpers ----------
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
const n0 = v => Math.round(C.num(v)).toLocaleString('en-US');
const g1 = v => { const x = C.num(v); return Math.abs(x) < 10 ? String(Math.round(x * 10) / 10) : String(Math.round(x)); };
function macrosMini(t) { return `<span class="macros-mini"><span class="p">P ${g1(t.protein)}</span> · <span class="c">C ${g1(t.carbs)}</span> · <span class="f">F ${g1(t.fat)}</span></span>`; }
const lb1 = v => (Math.round(C.num(v) * 10) / 10).toFixed(1);
const estBadge = x => (x?.estimate ? '<span class="est">est</span>' : '');
let toastTimer;
function toast(msg, action) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button id="toastAct">${esc(action.label)}</button>` : ''}`;
  t.classList.add('show');
  if (action) $('#toastAct').onclick = () => { t.classList.remove('show'); action.fn(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), action ? 6000 : 2600);
}
function openSheet(html) { sheetBody.innerHTML = html; if (!sheet.open) sheet.showModal(); sheetBody.scrollTop = 0; }
function closeSheet() { if (sheet.open) sheet.close(); stopScan(); }
sheet.addEventListener('click', e => { if (e.target === sheet) closeSheet(); });
sheet.addEventListener('close', stopScan);
function mealOptions(sel) { return C.MEALS.map(m => `<option value="${m}" ${m === sel ? 'selected' : ''}>${C.MEAL_LABELS[m]}</option>`).join(''); }
function defaultMeal() { return ui.date === C.dateKey() ? C.mealForTime() : 'snacks'; }
function servingLabel(e) { const s = C.num(e.servings, 1); return s === 1 ? e.serving : `${g1(s)} × ${e.serving}`; }
function download(name, text) {
  const blob = new Blob([text], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
async function copyText(text, msg = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch { openSheet(`<div class="sheet-h"><h2>Copy this</h2><button class="icon-btn" data-act="close">✕</button></div><textarea readonly style="min-height:200px">${esc(text)}</textarea>`); }
}
function allFoods() { return Object.values(S.foods); }
function baseUrl() { return location.origin + location.pathname; }

// ---------- navigation ----------
function setTab(tab) {
  ui.tab = tab;
  if (tab !== 'more') ui.morePage = ui.morePage === 'recipe' && ui.pick ? 'recipe' : null;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  window.scrollTo(0, 0);
  render();
}
function setDate(key) { ui.date = key; ui.followToday = key === C.dateKey(); ui.weekAnchor = null; render(); }
$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-tab]'); if (!b) return;
  if (b.dataset.tab === 'add') { ui.addMeal = ui.addMeal || defaultMeal(); if (ui.pick && ui.tab !== 'add') { /* keep pick */ } }
  setTab(b.dataset.tab);
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (ui.followToday && ui.date !== C.dateKey()) { setDate(C.dateKey()); }
    syncInbox({ quiet: true });
  } else stopScan();
});
window.addEventListener('pageshow', e => { if (e.persisted) syncInbox({ quiet: true }); });
window.addEventListener('focus', () => syncInbox({ quiet: true }));

// ---------- render ----------
function render() {
  const showDate = ui.tab === 'diary' || ui.tab === 'add';
  $('#weekBar').classList.toggle('hidden', !showDate);
  $('#brand').classList.toggle('hidden', showDate);
  $('.top').classList.toggle('plain', !showDate);
  $('#viewTitle').textContent = ui.tab === 'progress' ? 'Progress' : ui.tab === 'more' ? 'More' : 'Fuel Log';
  if (showDate) renderWeekBar();
  if (ui.tab === 'diary') renderDiary();
  else if (ui.tab === 'add') renderAdd();
  else if (ui.tab === 'progress') renderProgress();
  else renderMore();
}

// ---------- diary ----------
function ringSvg(pct, over) {
  const r = 56, c = 2 * Math.PI * r, p = Math.min(Math.max(pct, 0), 1);
  return `<svg viewBox="0 0 130 130"><circle class="track" cx="65" cy="65" r="${r}" fill="none" stroke-width="12"/>
    <circle class="val" cx="65" cy="65" r="${r}" fill="none" stroke-width="12" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - p)}"/></svg>`;
}
function bar(label, color, val, goal, unit, floor) {
  const pct = goal > 0 ? Math.min(val / goal, 1) * 100 : 0;
  const fl = floor && goal ? `<span class="floor" style="left:${Math.min(floor / goal, 1) * 100}%" title="Floor ${floor}${unit}"></span>` : '';
  return `<div class="bar"><div class="lab"><span>${label}</span><span class="num"><b>${n0(val)}</b> / ${n0(goal)}${unit}</span></div>
    <div class="track1"><i style="width:${pct}%;background:${color}"></i>${fl}</div></div>`;
}
function renderDiary() {
  const g = goals();
  const day = S.days[ui.date] || C.emptyDay();
  const st = C.dayStatus(day, g, { addExercise: S.settings.addExercise });
  const today = C.dateKey();
  const isToday = ui.date === today, isPast = ui.date < today;
  const remK = st.remaining.kcal;
  const soFar = isToday ? ' so far' : '';
  const notes = [];
  if (st.underKcalFloor) notes.push(`<span class="warn">Under ${n0(g.kcalFloor)} kcal floor${soFar}</span>`);
  if (st.underProteinFloor) notes.push(`<span class="warn">${n0(st.remaining.protein)} g protein left${st.proteinToFloor > 0 ? ` · ${n0(st.proteinToFloor)} g to floor` : ''}</span>`);
  else if (st.proteinHit) notes.push('<span class="ok">Protein goal hit</span>');
  else if (st.logged) notes.push(`<span class="ok">Protein floor met</span> · ${n0(st.remaining.protein)} g protein left`);
  if (st.logged && remK < 0) notes.push(`<span class="warn">${n0(-remK)} kcal over goal</span>`);
  if (st.exerciseKcal) notes.push(`<span class="eq">Exercise ${n0(st.exerciseKcal)} kcal${S.settings.addExercise ? ' added to goal' : ' (not added to goal)'}</span>`);

  let html = '';
  // Monday weekly check-in: one slim line
  if (isToday && C.parseKey(today).getDay() === 1) {
    const w = C.weekSummary(S, C.addDays(C.weekStart(today), -7));
    if (w.daysLogged) {
      html += `<button class="slimline" data-act="goWeek">Last week: avg ${n0(w.avgKcal)} kcal · ${n0(w.avgProtein)} g protein · protein goal ${w.proteinGoalDays}/${w.daysLogged} days <span class="lnk">Details</span></button>`;
    }
  }
  // Calories card + macros card (MFP-style)
  const kcalGoal = st.goals.kcal;
  const kpct = kcalGoal > 0 ? Math.min(st.total.kcal / kcalGoal, 1) * 100 : 0;
  const mcol = (label, val, goal, color) => {
    const pct = goal > 0 ? Math.min(val / goal, 1) * 100 : 0;
    return `<div class="mcol"><div class="mlab">${label}</div><div class="mval"><b class="num">${n0(val)} g</b> <span class="muted num">/ ${n0(goal)}</span></div><div class="mtrack"><i style="width:${pct}%;background:${color}"></i></div></div>`;
  };
  html += `<section class="kcard">
    <div class="klab">Calories</div>
    <div class="krow"><div class="kbig"><b class="num">${n0(st.total.kcal)}</b> <span class="kunit">cal</span> <span class="muted num">/ ${n0(kcalGoal)}</span></div>
      <div class="kleft"><b class="num ${remK < 0 ? 'warn' : ''}">${n0(Math.abs(remK))}</b> <span class="muted">${remK < 0 ? 'over' : 'left'}</span></div></div>
    <div class="ktrack"><i style="width:${kpct}%"></i></div>
    ${notes.length ? `<div class="sumnotes">${notes.join(' · ')}</div>` : ''}
  </section>
  <section class="mcard">
    ${mcol('Carbs', st.total.carbs, g.carbs, 'var(--c)')}
    ${mcol('Fat', st.total.fat, g.fat, 'var(--f)')}
    ${mcol('Protein', st.total.protein, g.protein, 'var(--p)')}
  </section>`;

  // Protein suggestions: collapsed by default
  if (st.remaining.protein > 0 && (isToday || st.logged)) {
    const cands = [...C.frequentFoods(S.days, 30).map(u => ({ ...u.entry, mult: u.entry.mult || 1, fromEntry: true })), ...allFoods()]
      .map(f => ({ ...f, protein: C.num(f.protein) * C.num(f.mult, 1), kcal: C.num(f.kcal) * C.num(f.mult, 1), carbs: C.num(f.carbs) * C.num(f.mult, 1), fat: C.num(f.fat) * C.num(f.mult, 1), mult: 1, servingShown: f.serving, altServings: f.fromEntry ? [] : f.altServings }));
    const sug = C.proteinSuggestions(cands, st.remaining.protein, 4);
    window.__sug = sug;
    if (sug.length) html += `<details class="msec psug"${ui.sugOpen ? ' open' : ''} id="psug"><summary>Protein ideas <span class="muted">(${sug.length})</span></summary>
      <div class="mlist">${sug.map((f, i) => `<div class="mrow" data-act="sugOpen" data-i="${i}"><div class="grow"><div class="nm">${esc(f.name)}</div><div class="sub">${esc(f.servingShown || f.serving)} · ${n0(f.kcal)} kcal</div></div><span class="sub">+${g1(f.protein)} g</span><button class="txt plus" data-act="sugAdd" data-i="${i}" aria-label="Add">+</button></div>`).join('')}</div></details>`;
  }

  // Meals
  const anyOpen = C.MEALS.some(m => ui.openMeals?.[m]);
  html += `<div class="meals-h"><h2>Meals</h2>${day.entries.length ? `<button class="txt" data-act="toggleAllMeals">${anyOpen ? 'Hide details' : 'View diary'}</button>` : ''}</div>`;
  for (const m of C.MEALS) {
    const items = day.entries.filter(e => e.meal === m);
    const t = st.byMeal[m];
    const names = items.map(e => e.name);
    const summary = names.length ? esc(names[0]) + (names.length > 1 ? ` and ${names.length - 1} more` : '') : '';
    html += `<section class="mealcard"><div class="mc-h"><span class="micon" aria-hidden="true">${MEAL_ICON[m]}</span><h3>${C.MEAL_LABELS[m]}</h3>
        <button class="cdots" data-act="mealMenu" data-meal="${m}" aria-label="${C.MEAL_LABELS[m]} options">•••</button>
        <button class="pill" data-act="addTo" data-meal="${m}">Log</button></div>
      ${items.length ? `<button class="mc-sum" data-act="toggleMeal" data-meal="${m}" aria-expanded="${ui.openMeals?.[m] ? 'true' : 'false'}"><span class="s1">${summary}</span><span class="s2 num">${n0(t.kcal)} cal • C ${n0(t.carbs)}g F ${n0(t.fat)}g P ${n0(t.protein)}g</span></button>` : ''}
      ${items.length && ui.openMeals?.[m] ? `<div class="mlist">${items.map(e => { const lt = C.lineTotals(e); return `<div class="mrow" data-act="editEntry" data-id="${e.id}"><div class="grow"><div class="nm">${esc(e.name)}${estBadge(e)}${e.synced ? '<span class="est sync" title="Added by an assistant">auto</span>' : ''}</div><div class="sub">${esc([e.brand, servingLabel(e)].filter(Boolean).join(', '))}</div></div><div class="kc num">${n0(lt.kcal)}</div></div>`; }).join('')}</div>` : ''}
    </section>`;
  }

  // Water
  const wg = C.num(g.waterGoal, 8), wc = C.num(day.water);
  html += `<section class="msec"><div class="msec-h"><h3>Water</h3><span class="sub">${g1(wc)} / ${g1(wg)} × ${g1(g.waterServingOz)} oz</span></div>
    <div class="water"><button class="wbtn" data-act="water" data-d="-1" aria-label="Less water">−</button>
    <div class="drops">${Array.from({ length: Math.max(wg, wc) }, (_, i) => `<i class="${i < wc ? 'on' : ''}"></i>`).join('')}</div>
    <button class="wbtn" data-act="water" data-d="1" aria-label="More water">+</button></div></section>`;

  // Exercise
  html += `<section class="msec"><div class="msec-h"><h3>Exercise</h3><a class="txt" href="${WORKOUT_APP}" target="_blank" rel="noopener">Workout app</a></div>
    <div class="mlist">${day.exercise.map(x => `<div class="mrow" data-act="editEx" data-id="${x.id}"><div class="grow"><div class="nm">${esc(x.type)}</div><div class="sub">${g1(x.minutes)} min</div></div><div class="kc num">${x.kcal ? n0(x.kcal) : ''}</div></div>`).join('')}</div>
    <button class="txt addlink" data-act="addEx">Add Exercise</button></section>`;

  // Weight + notes
  const w = S.weights.find(x => x.date === ui.date);
  html += `<section class="msec"><div class="wrow"><h3>Weigh-in</h3><input type="number" inputmode="decimal" step="0.1" id="wIn" placeholder="lb" value="${w ? w.lb : ''}"><button class="txt" data-act="saveWeight">Save</button></div></section>`;
  html += `<section class="msec"><div class="msec-h"><h3>Notes</h3></div><textarea id="noteIn" class="notes" placeholder="How the day went, shift, sleep, hunger…">${esc(day.note)}</textarea></section>`;
  view.innerHTML = html;
  const note = $('#noteIn');
  let nt; note.addEventListener('input', () => { clearTimeout(nt); nt = setTimeout(() => { const d = C.getDay(S, ui.date); d.note = note.value; C.pruneDay(S, ui.date); save(); }, 400); });
  $('#wIn').addEventListener('keydown', e => { if (e.key === 'Enter') act.saveWeight(); });
}

// ---------- add / search ----------
function localList(tab) {
  if (tab === 'recent') return C.recentFoods(S.days, 40).map(u => entryAsFood(u.entry));
  if (tab === 'frequent') return C.frequentFoods(S.days, 40).map(u => entryAsFood(u.entry, u.count));
  if (tab === 'recipes') return allFoods().filter(f => f.source === 'recipe');
  return allFoods().filter(f => f.source !== 'recipe').sort((a, b) => a.name.localeCompare(b.name));
}
function entryAsFood(e, count) {
  const live = e.foodId && S.foods[e.foodId];
  if (live) return { ...live, _count: count, _lastServing: e.serving, _lastServings: e.servings };
  return { id: null, name: e.name, brand: e.brand, serving: e.baseServing || e.serving, kcal: e.kcal, protein: e.protein, carbs: e.carbs, fat: e.fat,
    altServings: e.alts || [], estimate: e.estimate, source: e.source, _count: count, _lastServing: e.serving, _lastServings: e.servings };
}
function filterFoods(list, q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter(f => { const h = `${f.name} ${f.brand || ''}`.toLowerCase(); return words.every(w => h.includes(w)); });
}
let currentList = [];
function foodRow(f, i) {
  return `<div class="item" data-act="openFood" data-i="${i}"><div class="grow"><div class="nm">${esc(f.name)}${estBadge(f)}</div>
    <div class="tiny muted">${esc([f.brand, f.serving].filter(Boolean).join(' · '))}${f._count ? ` · ${f._count}×` : ''}</div></div>
    <div class="right"><div class="num" style="font-weight:700">${n0(f.kcal)}</div>${macrosMini(f)}</div>
    <button class="quick" data-act="quickFood" data-i="${i}" aria-label="Add one serving">+</button></div>`;
}
function renderAdd() {
  ui.addMeal = ui.addMeal || defaultMeal();
  const q = ui.query.trim();
  const tabs = [['recent', 'Recent'], ['frequent', 'Frequent'], ['mine', 'My Foods'], ['recipes', 'Recipes'], ['off', 'Online'], ['usda', 'USDA']];
  let html = '';
  if (ui.pick) html += `<div class="card banner row between"><span class="small">Adding an ingredient to <b>${esc(ui.recipeDraft?.name || 'recipe')}</b></span><button class="btn sm" data-act="cancelPick">Cancel</button></div>`;
  else html += `<div class="row" style="margin-bottom:10px"><span class="small muted">Add to</span><select id="mealSel" style="width:auto;flex:1">${mealOptions(ui.addMeal)}</select><span class="small muted">on ${esc(C.friendlyDate(ui.date))}</span></div>`;
  html += `<form id="searchForm" class="row" style="margin-bottom:10px"><input type="search" id="q" placeholder="Search foods" value="${esc(ui.query)}" autocomplete="off" enterkeyhint="search"><button class="btn primary" type="submit">Search</button></form>
    <div class="row" style="gap:8px;margin-bottom:10px">
      <button class="btn sm grow" data-act="scan">Scan barcode</button>
      ${ui.pick ? '' : '<button class="btn sm grow" data-act="quickAdd">Quick add</button>'}
      <button class="btn sm grow" data-act="newFood">＋ New food</button></div>
    <div class="seg" id="seg">${tabs.map(([k, l]) => `<button data-act="stab" data-k="${k}" class="${ui.searchTab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  html += '<div id="addList"></div>';
  view.innerHTML = html;
  renderAddList();
  const qi = $('#q');
  qi.addEventListener('input', () => { ui.query = qi.value; if (ui.searchTab !== 'off' && ui.searchTab !== 'usda') renderAddList(); });
  $('#searchForm').addEventListener('submit', e => { e.preventDefault(); ui.query = qi.value; qi.blur(); runSearch(ui.searchTab === 'usda' ? 'usda' : 'off'); });
  $('#mealSel')?.addEventListener('change', e => { ui.addMeal = e.target.value; });
}
function renderAddList() {
  const box = $('#addList'); if (!box) return;
  document.querySelectorAll('#seg button').forEach(b => b.classList.toggle('on', b.dataset.k === ui.searchTab));
  const q = ui.query.trim();
  let list = [], note = '';
  if (ui.searchTab === 'off' || ui.searchTab === 'usda') {
    if (!q) note = 'Type a food and tap Search.';
    else if (ui.searching) note = 'Searching…';
    else if (ui.searchError) note = esc(ui.searchError);
    else if (ui.resultsFor === `${ui.searchTab}:${q}`) { list = ui.results; if (!list.length) note = 'No results. Try fewer words, or the other source.'; }
    else note = 'Tap Search.';
    if (ui.searchTab === 'off') note += '<div class="tiny muted" style="margin-top:6px">Open Food Facts: packaged and branded foods.</div>';
    else note += '<div class="tiny muted" style="margin-top:6px">USDA FoodData Central: generic foods, per 100 g with common portions.</div>';
  } else {
    list = q ? filterFoods([...localList('mine'), ...localList('recipes'), ...localList('recent')], q) : localList(ui.searchTab);
    const seen = new Set(); list = list.filter(f => { const k = f.id || f.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
    if (!list.length) note = q ? `Nothing saved matches “${esc(q)}”. Tap Search to look online.` : ui.searchTab === 'recent' || ui.searchTab === 'frequent' ? 'Foods you log show up here.' : 'Nothing here yet.';
  }
  currentList = list;
  box.innerHTML = `<div class="card" style="margin-top:10px">${list.length ? `<div class="list">${list.map(foodRow).join('')}</div>` : ''}${note ? `<div class="empty">${note}</div>` : ''}</div>`;
}
async function runSearch(src) {
  const q = ui.query.trim(); if (!q) return;
  ui.searchTab = src; ui.searching = true; ui.searchError = ''; renderAddList();
  try {
    ui.results = src === 'usda' ? await API.searchUSDA(q, S.settings.usdaKey) : await API.searchOFF(q);
    ui.resultsFor = `${src}:${q}`;
  } catch (e) { ui.searchError = e.message || 'Search failed.'; }
  ui.searching = false;
  if (ui.tab === 'add') renderAddList();
}

// ---------- food sheet (add / edit entry / recipe ingredient) ----------
let foodCtx = null;
function unitOptions(f) { return [{ label: f.serving || '1 serving', mult: 1 }, ...(f.altServings || [])]; }
function openFoodSheet(food, opts = {}) {
  // opts: {entry, mode: 'add'|'edit'|'ingredient'}
  const mode = opts.mode || (ui.pick ? 'ingredient' : 'add');
  const entry = opts.entry;
  const base = entry ? { name: entry.name, brand: entry.brand, serving: entry.baseServing || entry.serving, kcal: entry.kcal, protein: entry.protein, carbs: entry.carbs, fat: entry.fat, altServings: entry.alts || [], estimate: entry.estimate, id: entry.foodId, source: entry.source } : food;
  const units = unitOptions(base);
  let ui0 = 0;
  const wantLabel = entry ? entry.serving : food._lastServing;
  const idx = units.findIndex(u => u.label === wantLabel); if (idx >= 0) ui0 = idx;
  foodCtx = { base, units, mode, entry };
  const saved = base.id && S.foods[base.id];
  const servings = entry ? entry.servings : (food._lastServings || 1);
  openSheet(`<div class="sheet-h"><h2>${esc(base.name)}${estBadge(base)}</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>
    <div class="small muted">${esc(base.brand || '')}${base.source === 'off' ? ' · Open Food Facts' : base.source === 'usda' ? ' · USDA' : ''}</div>
    <div class="totals-line" id="fsTot"></div>
    <div class="grid2"><div><label class="f" for="fsUnit">Serving size</label><select id="fsUnit">${units.map((u, i) => `<option value="${i}" ${i === ui0 ? 'selected' : ''}>${esc(u.label)}</option>`).join('')}</select></div>
    <div><label class="f" for="fsQty">Number of servings</label><input id="fsQty" type="number" inputmode="decimal" step="any" min="0" value="${servings}"></div></div>
    ${mode === 'ingredient' ? '' : `<div class="grid2"><div><label class="f" for="fsMeal">Meal</label><select id="fsMeal">${mealOptions(entry ? entry.meal : ui.addMeal || defaultMeal())}</select></div>
    <div><label class="f" for="fsDate">Date</label><input id="fsDate" type="date" value="${ui.date}"></div></div>`}
    ${base.note ? `<div class="tiny muted" style="margin-top:8px">${esc(base.note)}</div>` : ''}
    ${!saved && mode !== 'edit' && (base.source === 'off' || base.source === 'usda') ? `<label class="switch"><span class="small">Save to My Foods</span><input type="checkbox" id="fsSave"></label>` : ''}
    <div class="actions">${mode === 'edit' ? '<button class="btn danger" data-act="fsDelete">Delete</button>' : ''}
      <button class="btn primary" data-act="fsSubmit">${mode === 'edit' ? 'Save' : mode === 'ingredient' ? 'Add to recipe' : 'Add'}</button></div>
    ${saved && mode !== 'ingredient' ? `<div class="row" style="justify-content:center;margin-top:10px"><button class="btn sm ghost" data-act="editFood" data-id="${esc(base.id)}">Edit this food</button></div>` : ''}`);
  const upd = () => {
    const u = units[+$('#fsUnit').value] || units[0];
    const t = C.lineTotals({ ...base, mult: u.mult, servings: C.num($('#fsQty').value, 0) });
    $('#fsTot').innerHTML = `<div><b class="num">${n0(t.kcal)}</b><span>kcal</span></div><div><b class="num" style="color:var(--p)">${g1(t.protein)}</b><span>protein</span></div><div><b class="num" style="color:var(--c)">${g1(t.carbs)}</b><span>carbs</span></div><div><b class="num" style="color:var(--f)">${g1(t.fat)}</b><span>fat</span></div>`;
  };
  $('#fsUnit').onchange = upd; $('#fsQty').oninput = upd; upd();
}
function makeEntry(base, unit, servings, meal) {
  return {
    id: C.uid('e'), meal, foodId: base.id && S.foods[base.id] ? base.id : null,
    name: base.name, brand: base.brand || '', serving: unit.label, baseServing: base.serving, alts: base.altServings || [],
    servings, mult: unit.mult, kcal: C.num(base.kcal), protein: C.num(base.protein), carbs: C.num(base.carbs), fat: C.num(base.fat),
    estimate: !!base.estimate, source: base.source || 'custom',
  };
}
function saveOnlineFood(base) {
  const id = base.id || C.uid('food-');
  S.foods[id] = { id, name: base.name, brand: base.brand || '', serving: base.serving, kcal: base.kcal, protein: base.protein, carbs: base.carbs, fat: base.fat, altServings: base.altServings || [], source: base.source || 'custom', barcode: base.barcode };
  return S.foods[id];
}
function addEntryToDay(date, entry) {
  snapshot();
  C.getDay(S, date).entries.push(entry); save();
  toast(`Added ${entry.name}${date !== ui.date ? ' on ' + C.friendlyDate(date) : ''}`, { label: 'Undo', fn: undo });
}

// ---------- weight chart ----------
function weightChart(trend, days = 60) {
  const W = 340, H = 190, pl = 34, pr = 8, pt = 10, pb = 22;
  const today = C.dateKey(); const from = C.addDays(today, -(days - 1));
  const pts = trend.filter(p => p.date >= from);
  if (pts.length < 1) return '<div class="empty">Add weigh-ins to see your trend.</div>';
  const vals = pts.flatMap(p => [p.lb, p.avg]);
  let lo = Math.floor(Math.min(...vals) - 1), hi = Math.ceil(Math.max(...vals) + 1);
  const x = d => pl + (C.daysBetween(from, d) / (days - 1)) * (W - pl - pr);
  const y = v => pt + (1 - (v - lo) / (hi - lo)) * (H - pt - pb);
  const ticks = [lo, (lo + hi) / 2, hi];
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weight trend">
    ${ticks.map(t => `<line class="axis" x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}"/><text class="lbl" x="2" y="${y(t) + 3}">${Math.round(t * 10) / 10}</text>`).join('')}
    <text class="lbl" x="${pl}" y="${H - 6}">${C.friendlyDate(from)}</text><text class="lbl" x="${W - pr}" y="${H - 6}" text-anchor="end">Today</text>
    ${pts.map(p => `<circle class="pt" cx="${x(p.date)}" cy="${y(p.lb)}" r="3"/>`).join('')}
    <polyline class="avg" points="${pts.map(p => `${x(p.date)},${y(p.avg)}`).join(' ')}"/></svg>`;
}
function intakeChart(days = 14) {
  const W = 340, H = 170, pl = 34, pr = 8, pt = 10, pb = 22, g = goals();
  const today = C.dateKey();
  const ds = Array.from({ length: days }, (_, i) => C.addDays(today, i - days + 1));
  const rows = ds.map(d => C.dayStatus(S.days[d] || C.emptyDay(), g));
  const max = Math.max(g.kcal * 1.2, ...rows.map(r => r.total.kcal));
  const bw = (W - pl - pr) / days;
  const y = v => pt + (1 - v / max) * (H - pt - pb);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Calories, last 14 days">
    <line class="goal" x1="${pl}" x2="${W - pr}" y1="${y(g.kcal)}" y2="${y(g.kcal)}"/><text class="lbl" x="2" y="${y(g.kcal) + 3}">${n0(g.kcal)}</text>
    <line class="axis" x1="${pl}" x2="${W - pr}" y1="${y(g.kcalFloor)}" y2="${y(g.kcalFloor)}"/><text class="lbl" x="2" y="${y(g.kcalFloor) + 3}">${n0(g.kcalFloor)}</text>
    ${rows.map((r, i) => `<rect class="barc" x="${pl + i * bw + 2}" y="${y(r.total.kcal)}" width="${bw - 4}" height="${H - pb - y(r.total.kcal)}" rx="2"/>`).join('')}
    ${ds.map((d, i) => i % 2 === 1 ? `<text class="lbl" x="${pl + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${C.parseKey(d).getDate()}</text>` : '').join('')}</svg>`;
}

// ---------- progress ----------
function renderProgress() {
  const today = C.dateKey();
  const trend = C.weightTrend(S.weights);
  const last = trend[trend.length - 1];
  const wk = C.weeklyWeightChange(S.weights, today);
  const sk = C.streaks(S, today);
  if (ui.weekOffset == null) ui.weekOffset = C.parseKey(today).getDay() === 1 ? -1 : 0;
  const monday = C.addDays(C.weekStart(today), 7 * ui.weekOffset);
  const w = C.weekSummary(S, monday);
  const g = goals();
  let html = `<div class="card"><div class="row between"><h3 style="margin:0">Weight</h3><span class="small muted">${last ? `${C.friendlyDate(last.date)}` : ''}</span></div>
    <div class="stats" style="margin:10px 0"><div><b class="num">${last ? lb1(last.lb) : '–'}</b><span>Latest lb</span></div><div><b class="num">${last ? last.avg.toFixed(1) : '–'}</b><span>7-day avg</span></div>
    <div><b class="num">${wk == null ? '–' : (wk > 0 ? '+' : '') + wk.toFixed(1)}</b><span>Week change</span></div></div>
    ${weightChart(trend)}
    <div class="grid2" style="margin-top:8px"><input type="date" id="pwDate" value="${today}"><div class="row"><input type="number" inputmode="decimal" step="0.1" id="pwLb" placeholder="lb"><button class="btn primary" data-act="pSaveWeight">Save</button></div></div>
    <div class="list" style="margin-top:8px">${[...trend].reverse().slice(0, 8).map(p => `<div class="item" style="cursor:default"><span class="grow small">${esc(C.friendlyDate(p.date))}</span><span class="num">${lb1(p.lb)} lb</span><span class="small muted num" style="width:76px;text-align:right">avg ${p.avg.toFixed(1)}</span><button class="icon-btn" data-act="delWeight" data-date="${p.date}" aria-label="Delete">✕</button></div>`).join('')}</div></div>`;
  html += `<div class="card"><h3>Streaks</h3><div class="stats"><div><b class="num">${sk.logging}</b><span>Days logged</span></div><div><b class="num">${sk.proteinFloor}</b><span>Protein ≥ ${n0(g.proteinFloor)} g</span></div><div><b class="num">${sk.weighIn}</b><span>Weigh-ins</span></div></div></div>`;
  html += `<div class="card" id="weekCard"><div class="row between"><button class="icon-btn" data-act="wk" data-d="-1" aria-label="Previous week">‹</button>
    <h3 style="margin:0;text-align:center">${ui.weekOffset === 0 ? 'This week' : ui.weekOffset === -1 ? 'Last week' : 'Week of ' + esc(C.friendlyDate(monday))}<div class="tiny muted">${esc(C.friendlyDate(w.monday))} – ${esc(C.friendlyDate(w.sunday))}</div></h3>
    <button class="icon-btn" data-act="wk" data-d="1" ${ui.weekOffset >= 0 ? 'disabled' : ''} aria-label="Next week">›</button></div>
    <div class="stats" style="margin:10px 0"><div><b class="num">${n0(w.avgKcal)}</b><span>Avg kcal</span></div><div><b class="num">${n0(w.avgProtein)}</b><span>Avg protein g</span></div><div><b class="num">${w.proteinGoalDays}/${w.daysLogged}</b><span>Protein goal days</span></div>
    <div><b class="num">${w.proteinFloorDays}/${w.daysLogged}</b><span>Protein floor days</span></div><div><b class="num">${w.weightAvg != null ? w.weightAvg.toFixed(1) : '–'}</b><span>Avg weight</span></div><div><b class="num">${w.weightChange != null ? (w.weightChange > 0 ? '+' : '') + w.weightChange.toFixed(1) : '–'}</b><span>vs prior week</span></div></div>
    ${w.rows.map(r => `<div class="wk-row"><span>${C.parseKey(r.date).toLocaleDateString('en-US', { weekday: 'short' })} ${C.parseKey(r.date).getDate()}</span><span class="muted small">${r.logged ? (r.underKcalFloor && r.date !== today ? '<span style="color:var(--warn)">under kcal floor</span>' : '') : 'not logged'}${r.exerciseMin ? ` · ${g1(r.exerciseMin)} min` : ''}</span><span class="num right">${r.logged ? n0(r.kcal) : ''}</span><span class="num right" style="color:${r.proteinHit ? 'var(--ok)' : r.logged && !r.proteinFloorHit ? 'var(--warn)' : 'inherit'}">${r.logged ? n0(r.protein) + 'g' : ''}</span></div>`).join('')}
    <div class="row" style="margin-top:10px"><button class="btn sm" data-act="copyWeek">Copy summary</button></div></div>`;
  html += `<div class="card"><h3>Calories, last 14 days</h3>${intakeChart()}<div class="tiny muted">Dashed line: goal. Solid line: floor.</div></div>`;
  view.innerHTML = html;
}
function weekText(w) {
  return `Week ${w.monday} to ${w.sunday}: ${w.daysLogged} days logged, avg ${n0(w.avgKcal)} kcal and ${n0(w.avgProtein)} g protein, protein goal hit ${w.proteinGoalDays}/${w.daysLogged} days, protein floor hit ${w.proteinFloorDays}/${w.daysLogged}, under kcal floor ${w.underKcalFloorDays} days, exercise ${n0(w.exerciseMin)} min` +
    (w.weightAvg != null ? `, avg weight ${w.weightAvg.toFixed(1)} lb` : '') + (w.weightChange != null ? ` (${w.weightChange > 0 ? '+' : ''}${w.weightChange.toFixed(1)} vs prior week)` : '') + '.';
}

// ---------- more ----------
function renderMore() {
  const p = ui.morePage;
  if (p === 'foods') return renderMyFoods();
  if (p === 'recipes') return renderRecipes();
  if (p === 'recipe') return renderRecipeEdit();
  if (p === 'settings') return renderSettings();
  if (p === 'backup') return renderBackup();
  if (p === 'bots') return renderBots();
  const items = [['foods', 'My Foods', `${allFoods().filter(f => f.source !== 'recipe').length} saved foods`], ['recipes', 'Recipes', `${Object.keys(S.recipes).length} recipes`],
    ['settings', 'Goals & settings', `${n0(goals().kcal)} kcal · ${n0(goals().protein)} g protein`], ['backup', 'Backup, export & import', 'Your data lives only on this device'], ['bots', 'Quick-add links', 'How assistants log food for you']];
  view.innerHTML = `<div class="card"><div class="list">${items.map(([k, t, s]) => `<div class="item" data-act="more" data-k="${k}"><div class="grow"><div class="nm">${t}</div><div class="tiny muted">${s}</div></div><span class="muted">›</span></div>`).join('')}
    <a class="item" href="${WORKOUT_APP}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit"><div class="grow"><div class="nm">Workout app ↗</div><div class="tiny muted">Training sessions live in your workout app</div></div></a></div></div>
    <div class="card small muted">Fuel Log keeps everything in this browser's storage on this device. No account, no tracking, no analytics. Food searches go to Open Food Facts and USDA FoodData Central. Export a backup now and then.</div>`;
}
const backBtn = (to = null) => `<button class="btn sm ghost" data-act="more" data-k="${to || ''}" style="margin-bottom:8px">‹ Back</button>`;
function renderMyFoods() {
  const foods = allFoods().filter(f => f.source !== 'recipe').sort((a, b) => a.name.localeCompare(b.name));
  view.innerHTML = `${backBtn()}<div class="card"><div class="row between"><h3 style="margin:0">My Foods</h3><button class="btn sm primary" data-act="newFood">+ New food</button></div>
    <div class="list" style="margin-top:8px">${foods.map(f => `<div class="item" data-act="editFood" data-id="${esc(f.id)}"><div class="grow"><div class="nm">${esc(f.name)}${estBadge(f)}</div><div class="tiny muted">${esc([f.brand, f.serving].filter(Boolean).join(' · '))}</div></div><div class="right"><div class="num" style="font-weight:700">${n0(f.kcal)}</div>${macrosMini(f)}</div></div>`).join('') || '<div class="empty">No foods yet.</div>'}</div></div>`;
}
function renderRecipes() {
  const rs = Object.values(S.recipes).sort((a, b) => a.name.localeCompare(b.name));
  view.innerHTML = `${backBtn()}<div class="card"><div class="row between"><h3 style="margin:0">Recipes</h3><button class="btn sm primary" data-act="newRecipe">+ New recipe</button></div>
    <div class="list" style="margin-top:8px">${rs.map(r => { const { per } = C.recipePerServing(r); return `<div class="item" data-act="openRecipe" data-id="${esc(r.id)}"><div class="grow"><div class="nm">${esc(r.name)}${estBadge(r)}</div><div class="tiny muted">${g1(r.servings)} servings · ${esc(r.servingLabel || '1 serving')}</div></div><div class="right"><div class="num" style="font-weight:700">${n0(per.kcal)}</div>${macrosMini(per)}</div></div>`; }).join('') || '<div class="empty">No recipes yet.</div>'}</div></div>`;
}
function renderRecipeEdit() {
  const r = ui.recipeDraft; if (!r) { ui.morePage = 'recipes'; return renderMore(); }
  const { total, per } = C.recipePerServing(r);
  const alt = (r.altServings || [])[0] || { label: '', mult: '' };
  view.innerHTML = `${backBtn('recipes')}<div class="card"><h3>${S.recipes[r.id] ? 'Edit recipe' : 'New recipe'}</h3>
    <label class="f" for="rName">Name</label><input type="text" id="rName" value="${esc(r.name)}">
    <div class="grid2"><div><label class="f" for="rServ">Servings it makes</label><input type="number" inputmode="decimal" id="rServ" value="${r.servings}"></div>
    <div><label class="f" for="rLabel">Serving name</label><input type="text" id="rLabel" value="${esc(r.servingLabel || '1 serving')}"></div></div>
    <div class="grid2"><div><label class="f" for="rAltL">Other size (optional)</label><input type="text" id="rAltL" placeholder="1 loaf" value="${esc(alt.label)}"></div>
    <div><label class="f" for="rAltM">= how many servings</label><input type="number" inputmode="decimal" id="rAltM" placeholder="12" value="${alt.mult}"></div></div>
    <label class="switch"><span class="small">Macros are an estimate</span><input type="checkbox" id="rEst" ${r.estimate ? 'checked' : ''}></label>
    <label class="f" for="rNote">Note</label><input type="text" id="rNote" value="${esc(r.note || '')}"></div>
    <div class="card"><div class="row between"><h3 style="margin:0">Ingredients</h3><span class="small muted">${n0(total.kcal)} kcal total</span></div>
    <div class="list">${r.ingredients.map((g, i) => { const t = C.lineTotals(g); return `<div class="item" data-act="editIng" data-i="${i}"><div class="grow"><div class="nm">${esc(g.name)}</div><div class="tiny muted">${esc(servingLabel(g))}</div></div><div class="right"><div class="num">${n0(t.kcal)}</div>${macrosMini(t)}</div></div>`; }).join('') || '<div class="empty">Add ingredients from search or by hand.</div>'}</div>
    <div class="addline"><button class="btn sm" data-act="ingSearch">+ From search</button><button class="btn sm" data-act="editIng" data-i="-1">+ By hand</button></div></div>
    <div class="card"><h3>Per serving</h3><div class="totals-line" style="margin:0"><div><b>${n0(per.kcal)}</b><span>kcal</span></div><div><b style="color:var(--p)">${g1(per.protein)}</b><span>protein</span></div><div><b style="color:var(--c)">${g1(per.carbs)}</b><span>carbs</span></div><div><b style="color:var(--f)">${g1(per.fat)}</b><span>fat</span></div></div></div>
    <div class="actions">${S.recipes[r.id] ? '<button class="btn danger" data-act="delRecipe">Delete</button>' : ''}<button class="btn primary" data-act="saveRecipe">Save recipe</button></div>
    ${S.recipes[r.id] ? '<div class="row" style="justify-content:center;margin-top:10px"><button class="btn sm ghost" data-act="logRecipe">Log a serving</button></div>' : ''}`;
  for (const id of ['rName', 'rServ', 'rLabel', 'rAltL', 'rAltM', 'rEst', 'rNote']) $('#' + id).addEventListener('change', readRecipeForm);
}
function readRecipeForm() {
  const r = ui.recipeDraft; if (!r || !$('#rName')) return;
  r.name = $('#rName').value.trim() || 'Recipe';
  r.servings = Math.max(C.num($('#rServ').value, 1), 0.01);
  r.servingLabel = $('#rLabel').value.trim() || '1 serving';
  const al = $('#rAltL').value.trim(), am = C.num($('#rAltM').value, 0);
  r.altServings = al && am > 0 ? [{ label: al, mult: am }] : [];
  r.estimate = $('#rEst').checked; r.note = $('#rNote').value.trim();
  if (ui.morePage === 'recipe') renderRecipeEdit();
}
function renderSettings() {
  const g = goals();
  const f = (id, label, v, step = 1) => `<div><label class="f" for="${id}">${label}</label><input type="number" inputmode="decimal" step="${step}" id="${id}" value="${v}"></div>`;
  view.innerHTML = `${backBtn()}<div class="card"><h3>Daily goals</h3>
    <div class="grid2">${f('gK', 'Calories', g.kcal)}${f('gP', 'Protein (g)', g.protein)}${f('gC', 'Carbs (g)', g.carbs)}${f('gF', 'Fat (g)', g.fat)}</div>
    <div class="tiny muted" id="gMacroK" style="margin-top:6px"></div>
    <h3 style="margin-top:14px">Floors</h3><div class="grid2">${f('gKF', 'Calorie floor', g.kcalFloor)}${f('gPF', 'Protein floor (g)', g.proteinFloor)}</div>
    <h3 style="margin-top:14px">Water</h3><div class="grid2">${f('gW', 'Glasses per day', g.waterGoal)}${f('gWO', 'Glass size (oz)', g.waterServingOz, 0.1)}</div></div>
    <div class="card"><h3>Display</h3><label class="f" for="sTheme">Theme</label><select id="sTheme">${['dark', 'light'].map(t => `<option value="${t}" ${S.settings.theme === t ? 'selected' : ''}>${t === 'auto' ? 'Match phone' : t[0].toUpperCase() + t.slice(1)}</option>`).join('')}</select>
    <label class="switch"><span class="small">Add exercise calories back to my calorie goal</span><input type="checkbox" id="sEx" ${S.settings.addExercise ? 'checked' : ''}></label></div>
    <div class="card"><h3>USDA search key (optional)</h3><input type="text" id="sKey" placeholder="DEMO_KEY" value="${esc(S.settings.usdaKey || '')}" autocomplete="off">
    <div class="tiny muted" style="margin-top:6px">The shared demo key allows only a few searches per hour. A free personal key from fdc.nal.usda.gov removes that limit. It stays on this device.</div></div>
    <div class="card"><h3>Assistant sync</h3>
    <div class="small">${S.settings.syncGistId ? `On · inbox …${esc(S.settings.syncGistId.slice(-6))}` : 'Off. Paste your sync code or setup link below, then tap Turn on.'}</div>
    ${S.settings.syncGistId ? '' : '<input type="text" id="sSync" placeholder="Sync code or setup link" autocomplete="off" autocapitalize="off" style="margin-top:8px"><button class="btn sm primary" style="margin-top:8px" data-act="syncFromInput">Turn on</button>'}
    <div class="tiny muted" id="syncStat" style="margin-top:4px">${esc(syncStatus.text)}</div>
    ${S.settings.syncGistId ? '<div class="row" style="gap:8px;margin-top:8px"><button class="btn sm" data-act="syncNow">Sync now</button><button class="btn sm danger" data-act="syncOff">Turn off</button></div>' : ''}</div>
    <button class="btn primary block" data-act="saveSettings">Save settings</button>
    <div class="card" style="margin-top:12px"><h3>Danger zone</h3><button class="btn danger sm" data-act="resetAll">Erase all data on this device</button></div>`;
  const upd = () => { const k = C.kcalFromMacros($('#gP').value, $('#gC').value, $('#gF').value); $('#gMacroK').textContent = `Your macro goals add up to about ${n0(k)} kcal.`; };
  ['gP', 'gC', 'gF'].forEach(id => $('#' + id).addEventListener('input', upd)); upd();
}
function renderBackup() {
  const nDays = Object.keys(S.days).length;
  view.innerHTML = `${backBtn()}<div class="card"><h3>Back up</h3><p class="small muted">${nDays} days, ${S.weights.length} weigh-ins, ${allFoods().length} foods. Data lives only in this browser on this device, so save a backup to Files or iCloud now and then.</p>
    <div class="row" style="gap:8px"><button class="btn primary grow" data-act="exportFile">Download backup</button><button class="btn grow" data-act="exportCopy">Copy as text</button></div></div>
    <div class="card"><h3>Restore</h3><p class="small muted">Load a backup file or paste one. Merge keeps what is here and adds the backup's data. Replace wipes this device first.</p>
    <input type="file" id="bkFile" accept="application/json,.json"><textarea id="bkText" placeholder="…or paste backup JSON here" style="margin-top:8px"></textarea>
    <div class="row" style="gap:8px;margin-top:8px"><button class="btn grow" data-act="restore" data-how="merge">Merge</button><button class="btn danger grow" data-act="restore" data-how="replace">Replace all</button></div></div>
    <div class="card"><h3>Import a day</h3><p class="small muted">Paste day JSON or a quick-add link.</p><button class="btn" data-act="importDay">Import day</button></div>`;
}
function renderBots() {
  const ex = { date: C.dateKey(), meal: 'lunch', items: [{ name: 'Grilled Nuggets, 12 ct', brand: 'Chick-fil-A', serving: '12 ct', servings: 1, kcal: 200, protein: 38, carbs: 2, fat: 4.5 }] };
  view.innerHTML = `${backBtn()}<div class="card"><h3>Quick-add links</h3><p class="small">Assistants can log food without any sign-in by sending a link. Opening it shows what will be added, and nothing is saved until you tap Add.</p>
    <p class="small">Format: <code>${esc(baseUrl())}#add=</code> followed by base64url-encoded JSON. Item numbers are <b>per serving</b>, multiplied by <code>servings</code>.</p>
    <pre>${esc(JSON.stringify(ex, null, 2))}</pre><button class="btn sm" data-act="copyExample">Copy example link</button>
    <p class="small muted" style="margin-top:10px">Optional fields: <code>id</code> (blocks double-adding), <code>note</code>, <code>water</code> (glasses), <code>exercise</code> ({type, minutes, kcal}), item <code>meal</code>, <code>brand</code>, <code>estimate</code>. <code>date</code> may be "today", "yesterday" or YYYY-MM-DD. The README on GitHub has the full format.</p></div>`;
}

// ---------- quick-add link confirm ----------
function handleHash() {
  const sy = location.hash.match(/^#sync=(.*)$/);
  if (sy) {
    history.replaceState(null, '', location.pathname + location.search);
    const id = SYNC.parseGistRef(sy[1]);
    if (!id) { openSheet(`<div class="sheet-h"><h2>Couldn't read that setup link</h2><button class="icon-btn" data-act="close">✕</button></div>`); return; }
    openSheet(`<div class="sheet-h"><h2>Turn on assistant sync?</h2><button class="icon-btn" data-act="close">✕</button></div>
      <p class="small">Food your assistants log will then appear here automatically when you open the app. The app only reads a private inbox; it never sends your diary anywhere.</p>
      <p class="tiny muted">Inbox …${esc(id.slice(-6))}${S.settings.syncGistId && S.settings.syncGistId !== id ? ' (replaces the current one)' : ''}</p>
      <div class="actions"><button class="btn" data-act="close">Cancel</button><button class="btn primary" data-act="confirmSync" data-id="${esc(id)}">Turn on</button></div>`);
    return;
  }
  const m = location.hash.match(/^#add=(.+)$/);
  if (!m) return;
  let payload, err = '';
  pendingLink = location.href;
  try { payload = C.normalizePayload(C.b64urlDecode(m[1])); } catch (e) { err = e.message || 'Bad link.'; }
  history.replaceState(null, '', location.pathname + location.search);
  if (err) { openSheet(`<div class="sheet-h"><h2>Couldn't read that link</h2><button class="icon-btn" data-act="close">✕</button></div><p class="small">${esc(err)}</p>`); return; }
  showPayloadConfirm(payload, 'From a quick-add link');
}
let pendingPayload = null, pendingLink = '';
function isStandalone() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }
function isIOSBrowserTab() { return /iPhone|iPad|iPod/.test(navigator.userAgent) && !isStandalone(); }
function showPayloadConfirm(payload, title) {
  pendingPayload = payload;
  const dup = (S.appliedLinks || []).includes(payload.id);
  const all = payload.groups.flatMap(g => g.items);
  const tot = C.sumTotals(all);
  openSheet(`<div class="sheet-h"><h2>Add to diary?</h2><button class="icon-btn" data-act="close">✕</button></div><div class="small muted">${esc(title)}</div>
    ${dup ? '<div class="chip warn" style="margin-top:8px">This exact link was already added on this device</div>' : ''}
    ${payload.groups.map(g => `<div class="section-t">${esc(C.friendlyDate(g.date))} · ${esc(g.date)}</div><div class="list">${g.items.map(it => { const t = C.lineTotals(it); return `<div class="item" style="cursor:default"><div class="grow"><div class="nm">${esc(it.name)}${estBadge(it)}</div><div class="tiny muted">${C.MEAL_LABELS[it.meal]} · ${esc(servingLabel(it))}</div></div><div class="right"><div class="num" style="font-weight:700">${n0(t.kcal)}</div>${macrosMini(t)}</div></div>`; }).join('')}
      ${g.water ? `<div class="item small">+${g1(g.water)} glasses water</div>` : ''}${g.exercise.map(x => `<div class="item small">${esc(x.type)} · ${g1(x.minutes)} min${x.kcal ? ` · ${n0(x.kcal)} kcal` : ''}</div>`).join('')}${g.note ? `<div class="item small">Note: ${esc(g.note)}</div>` : ''}</div>`).join('')}
    <div class="totals-line"><div><b>${n0(tot.kcal)}</b><span>kcal</span></div><div><b style="color:var(--p)">${g1(tot.protein)}</b><span>protein</span></div><div><b style="color:var(--c)">${g1(tot.carbs)}</b><span>carbs</span></div><div><b style="color:var(--f)">${g1(tot.fat)}</b><span>fat</span></div></div>
    ${isIOSBrowserTab() ? `<div class="tiny muted" style="margin-top:4px">On iPhone, the Home Screen app keeps its own data, separate from Safari. If you log in the Home Screen app, tap <b>Copy for app</b>, open Fuel Log from your Home Screen, and tap <b>Paste assistant link</b>.</div><button class="btn sm block" style="margin-top:8px" data-act="copyPending">Copy for app</button>` : ''}
    <div class="actions"><button class="btn" data-act="close">Cancel</button><button class="btn primary" data-act="applyPayload">${dup ? 'Add again' : 'Add'}</button></div>`);
}

// ---------- barcode ----------
let scanner = null, scanSession = 0;
function stopScan() { scanSession++; if (scanner) { scanner.stop(); scanner = null; } }
async function openScan() {
  stopScan();
  const session = scanSession;
  openSheet(`<div class="sheet-h"><h2>Scan barcode</h2><button class="icon-btn" data-act="close">✕</button></div>
    <div class="scanwrap"><video class="scan" id="scanVid" playsinline muted autoplay></video><div class="scanline"></div>
      <button class="torch" id="torchBtn" data-act="torch" aria-label="Toggle flashlight" hidden>🔦</button></div>
    <div class="tiny muted" id="scanMsg" style="margin:6px 0">Starting camera…</div>
    <form id="bcForm" class="row" style="margin-top:8px"><input type="text" inputmode="numeric" pattern="[0-9]*" id="bcIn" placeholder="Or type the barcode number"><button class="btn primary" type="submit">Look up</button></form>`);
  $('#bcForm').addEventListener('submit', e => { e.preventDefault(); lookupCode($('#bcIn').value); });
  const mod = await import('./scanner.js');
  if (session !== scanSession || !sheet.open || !$('#scanVid')) return; // user cancelled while the scanner code loaded
  const sc = new mod.Scanner({
    video: $('#scanVid'),
    onStatus: (msg, kind) => { const m = $('#scanMsg'); if (m) { m.textContent = msg; m.classList.toggle('warntext', kind === 'error'); } if (kind === 'ready') { const t = $('#torchBtn'); if (t) t.hidden = !sc.torchSupported(); } },
    onDetect: (code) => { if (navigator.vibrate) try { navigator.vibrate(60); } catch (_) {} lookupCode(code); },
  });
  scanner = sc;
  await sc.start();
  if (session !== scanSession) sc.stop();
}
async function lookupCode(code) {
  stopScan();
  const c = String(code || '').replace(/\D/g, '');
  if (!c) return;
  const local = allFoods().find(f => f.barcode === c);
  if (local) { openFoodSheet(local); return; }
  openSheet(`<div class="sheet-h"><h2>Looking up ${esc(c)}…</h2><button class="icon-btn" data-act="close">✕</button></div>`);
  try {
    const f = await API.lookupBarcode(c);
    if (f) openFoodSheet(f);
    else openSheet(`<div class="sheet-h"><h2>Not found</h2><button class="icon-btn" data-act="close">✕</button></div><p class="small">Open Food Facts doesn't have ${esc(c)}. Add it yourself from the label.</p><button class="btn primary" data-act="newFood" data-barcode="${esc(c)}">Create food</button>`);
  } catch (e) { openSheet(`<div class="sheet-h"><h2>Lookup failed</h2><button class="icon-btn" data-act="close">✕</button></div><p class="small">${esc(e.message)}</p>`); }
}

// ---------- food editor ----------
function openFoodEditor(food, barcode) {
  const f = food || { name: '', brand: '', serving: '1 serving', kcal: '', protein: '', carbs: '', fat: '', altServings: [], barcode };
  const a = f.altServings || [];
  const alt = i => `<div class="grid2"><input type="text" id="feAL${i}" placeholder="Other size, e.g. 1 Tbsp" value="${esc(a[i]?.label || '')}"><input type="number" inputmode="decimal" step="any" id="feAM${i}" placeholder="× servings" value="${a[i]?.mult ?? ''}"></div>`;
  openSheet(`<div class="sheet-h"><h2>${food ? 'Edit food' : 'New food'}</h2><button class="icon-btn" data-act="close">✕</button></div>
    <label class="f" for="feN">Name</label><input type="text" id="feN" value="${esc(f.name)}">
    <div class="grid2"><div><label class="f" for="feB">Brand</label><input type="text" id="feB" value="${esc(f.brand || '')}"></div><div><label class="f" for="feS">Serving</label><input type="text" id="feS" value="${esc(f.serving)}"></div></div>
    <div class="grid4">${[['feK', 'kcal', f.kcal], ['feP', 'Protein', f.protein], ['feC', 'Carbs', f.carbs], ['feF', 'Fat', f.fat]].map(([id, l, v]) => `<div><label class="f" for="${id}">${l}</label><input type="number" inputmode="decimal" step="any" id="${id}" value="${v}"></div>`).join('')}</div>
    <div class="tiny muted" style="margin-top:4px">Leave kcal blank to work it out from the macros.</div>
    <label class="f">Other serving sizes (optional)</label>${alt(0)}<div style="height:8px"></div>${alt(1)}
    <label class="f" for="feBC">Barcode (optional)</label><input type="text" inputmode="numeric" id="feBC" value="${esc(f.barcode || '')}">
    <label class="switch"><span class="small">Values are an estimate</span><input type="checkbox" id="feE" ${f.estimate ? 'checked' : ''}></label>
    <div class="actions">${food ? '<button class="btn danger" data-act="delFood">Delete</button>' : ''}<button class="btn primary" data-act="saveFood" data-id="${esc(food?.id || '')}">Save</button></div>`);
}

// ---------- actions ----------
const MEAL_ICON = {
  breakfast: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 11h13v3a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6z"/><path d="M17 12h1.5a2.5 2.5 0 0 1 0 5H17"/><path d="M8 3v3M12 3v3"/></svg>',
  lunch: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/></svg>',
  dinner: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3v7a2 2 0 0 0 4 0V3M9 10v11"/><path d="M16 3c-1.5 2-2 4-2 6s.7 3 2 3 2-1 2-3-.5-4-2-6zM16 12v9"/></svg>',
  snacks: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8c-4-3-8 0-8 5 0 4 3 8 5.5 8 1 0 1.7-.6 2.5-.6s1.5.6 2.5.6C17 21 20 17 20 13c0-5-4-8-8-5z"/><path d="M12 8c0-2 1-4 3-5"/></svg>',
};
const act = {
  toggleAllMeals() { const anyOpen = C.MEALS.some(m => ui.openMeals?.[m]); ui.openMeals = Object.fromEntries(C.MEALS.map(m => [m, !anyOpen])); renderDiary(); },
  toggleMeal(b) { const m = b.dataset.meal; ui.openMeals = ui.openMeals || {}; ui.openMeals[m] = !ui.openMeals[m]; renderDiary(); },
  diaryMenu() {
    const day = S.days[ui.date] || C.emptyDay();
    openSheet(`<div class="sheet-h"><h2>Diary options · ${esc(C.friendlyDate(ui.date))}</h2><button class="icon-btn" data-act="close">✕</button></div><div class="list menulist">
      <div class="item" data-act="quickAdd">Quick add calories</div>
      <div class="item" data-act="copyDay">Copy yesterday's day</div>
      <div class="item" data-act="pasteLink">Paste assistant link</div>
      <div class="item" data-act="importDay">Import day</div>
      ${day.entries.length ? '<div class="item" data-act="shareDay">Share this day as a link</div>' : ''}
      ${S.settings.syncGistId ? '<div class="item" data-act="syncNow">Sync with assistant inbox</div>' : ''}
    </div>`);
  },
  close: closeSheet,
  addTo(b) { ui.addMeal = b.dataset.meal; ui.pick = null; setTab('add'); },
  stab(b) { ui.searchTab = b.dataset.k; if ((ui.searchTab === 'off' || ui.searchTab === 'usda') && ui.query.trim() && ui.resultsFor !== `${ui.searchTab}:${ui.query.trim()}`) runSearch(ui.searchTab); else renderAddList(); },
  openFood(b) { openFoodSheet(currentList[+b.dataset.i]); },
  quickFood(b, e) {
    e.stopPropagation();
    const f = currentList[+b.dataset.i];
    if (ui.pick) return openFoodSheet(f);
    const units = unitOptions(f); const u = units.find(x => x.label === f._lastServing) || units[0];
    addEntryToDay(ui.date, makeEntry(f, u, f._lastServings || 1, ui.addMeal || defaultMeal()));
  },
  sugOpen(b) { const f = window.__sug[+b.dataset.i]; ui.addMeal = defaultMeal(); openFoodSheet({ ...f, serving: f.servingShown || f.serving, mult: 1 }); },
  sugAdd(b, e) { e.stopPropagation(); const f = window.__sug[+b.dataset.i]; addEntryToDay(ui.date, makeEntry({ ...f, serving: f.servingShown || f.serving, altServings: [] }, { label: f.servingShown || f.serving, mult: 1 }, 1, defaultMeal())); render(); },
  fsSubmit() {
    const { base, units, mode, entry } = foodCtx;
    const unit = units[+$('#fsUnit').value] || units[0];
    const servings = C.num($('#fsQty').value, 0);
    if (!(servings > 0)) return toast('Enter how many servings.');
    if (mode === 'ingredient') {
      ui.recipeDraft.ingredients.push({ name: base.name, serving: unit.label, servings, kcal: C.num(base.kcal) * unit.mult, protein: C.num(base.protein) * unit.mult, carbs: C.num(base.carbs) * unit.mult, fat: C.num(base.fat) * unit.mult });
      ui.pick = null; closeSheet(); ui.morePage = 'recipe'; setTab('more'); return;
    }
    const meal = $('#fsMeal').value; const date = C.isDateKey($('#fsDate').value) ? $('#fsDate').value : ui.date;
    let b2 = base;
    if ($('#fsSave')?.checked) { b2 = saveOnlineFood(base); }
    if (mode === 'edit') {
      snapshot();
      const fromDay = S.days[entry._date];
      const idx = fromDay.entries.findIndex(x => x.id === entry.id);
      const updated = { ...fromDay.entries[idx], meal, servings, serving: unit.label, mult: unit.mult };
      if (date !== entry._date) { fromDay.entries.splice(idx, 1); C.pruneDay(S, entry._date); C.getDay(S, date).entries.push(updated); }
      else fromDay.entries[idx] = updated;
      save(); closeSheet(); render();
      toast(date !== entry._date ? `Moved to ${C.friendlyDate(date)}` : 'Saved', { label: 'Undo', fn: undo });
      return;
    }
    addEntryToDay(date, makeEntry(b2, unit, servings, meal));
    closeSheet();
    if (ui.tab === 'add') { ui.addMeal = meal; } render();
  },
  fsDelete() {
    const { entry } = foodCtx; snapshot();
    const d = S.days[entry._date]; d.entries = d.entries.filter(x => x.id !== entry.id); C.pruneDay(S, entry._date);
    save(); closeSheet(); render(); toast('Deleted', { label: 'Undo', fn: undo });
  },
  editEntry(b) {
    const e = (S.days[ui.date]?.entries || []).find(x => x.id === b.dataset.id); if (!e) return;
    openFoodSheet(null, { entry: { ...e, _date: ui.date }, mode: 'edit' });
  },
  mealMenu(b) {
    const m = b.dataset.meal, L = C.MEAL_LABELS[m];
    const has = (S.days[ui.date]?.entries || []).some(e => e.meal === m);
    openSheet(`<div class="sheet-h"><h2>${L}</h2><button class="icon-btn" data-act="close">✕</button></div><div class="list">
      <div class="item" data-act="copyMeal" data-meal="${m}">Copy ${L.toLowerCase()} from yesterday</div>
      <div class="item" data-act="quickAdd" data-meal="${m}">Quick add calories</div>
      ${has ? `<div class="item" data-act="copyMealTo" data-meal="${m}">Copy ${L.toLowerCase()} to another day…</div><div class="item" data-act="clearMeal" data-meal="${m}" style="color:var(--warn)">Clear ${L.toLowerCase()}</div>` : ''}</div>`);
  },
  copyMeal(b) {
    snapshot(); const n = C.copyEntries(S, C.addDays(ui.date, -1), ui.date, b.dataset.meal);
    closeSheet(); if (!n) return toast(`Nothing in yesterday's ${C.MEAL_LABELS[b.dataset.meal].toLowerCase()}`);
    save(); render(); toast(`Copied ${n} item${n > 1 ? 's' : ''}`, { label: 'Undo', fn: undo });
  },
  copyMealTo(b) {
    const m = b.dataset.meal;
    openSheet(`<div class="sheet-h"><h2>Copy ${C.MEAL_LABELS[m].toLowerCase()} to…</h2><button class="icon-btn" data-act="close">✕</button></div>
      <div class="grid2"><input type="date" id="cpDate" value="${C.addDays(ui.date, 1)}"><select id="cpMeal">${mealOptions(m)}</select></div>
      <div class="actions"><button class="btn primary" data-act="doCopyTo" data-meal="${m}">Copy</button></div>`);
  },
  doCopyTo(b) {
    const to = $('#cpDate').value; if (!C.isDateKey(to)) return toast('Pick a date');
    snapshot(); const n = C.copyEntries(S, ui.date, to, b.dataset.meal, $('#cpMeal').value); save(); closeSheet(); render();
    toast(`Copied ${n} to ${C.friendlyDate(to)}`, { label: 'Undo', fn: undo });
  },
  clearMeal(b) {
    snapshot(); const d = S.days[ui.date]; d.entries = d.entries.filter(e => e.meal !== b.dataset.meal); C.pruneDay(S, ui.date);
    save(); closeSheet(); render(); toast('Cleared', { label: 'Undo', fn: undo });
  },
  copyDay() { if (sheet.open && $('#sheetBody .menulist')) closeSheet();
    snapshot(); const n = C.copyEntries(S, C.addDays(ui.date, -1), ui.date);
    if (!n) return toast('Nothing logged the day before');
    save(); render(); toast(`Copied ${n} items from the day before`, { label: 'Undo', fn: undo });
  },
  shareDay() { if (sheet.open && $('#sheetBody .menulist')) closeSheet();
    const d = S.days[ui.date];
    const payload = { date: ui.date, items: d.entries.map(e => ({ meal: e.meal, name: e.name, brand: e.brand || undefined, serving: e.serving, servings: C.num(e.servings, 1), kcal: +(C.num(e.kcal) * C.num(e.mult, 1)).toFixed(2), protein: +(C.num(e.protein) * C.num(e.mult, 1)).toFixed(2), carbs: +(C.num(e.carbs) * C.num(e.mult, 1)).toFixed(2), fat: +(C.num(e.fat) * C.num(e.mult, 1)).toFixed(2), estimate: e.estimate || undefined })) };
    copyText(C.buildQuickAddUrl(baseUrl(), payload), 'Link copied');
  },
  importDay() { if (sheet.open && $('#sheetBody .menulist')) closeSheet();
    openSheet(`<div class="sheet-h"><h2>Import day</h2><button class="icon-btn" data-act="close">✕</button></div>
      <p class="small muted">Paste day JSON (same format as quick-add links) or a link. Items without a date go on ${esc(C.friendlyDate(ui.date))}.</p>
      <textarea id="impText" style="min-height:160px" placeholder='{"date":"yesterday","meal":"dinner","items":[{"name":"…","servings":1,"kcal":500,"protein":40,"carbs":30,"fat":20}]}'></textarea>
      <div class="actions"><button class="btn" data-act="pasteLink">Paste from clipboard</button><button class="btn primary" data-act="previewImport">Preview</button></div>`);
  },
  async pasteLink() { if (sheet.open && $('#sheetBody .menulist')) closeSheet();
    let text = '';
    const clip = navigator.clipboard;
    // Prefer the HTML clipboard (a link copied from a chat may carry the URL only as a hyperlink).
    if (clip?.read) {
      try {
        for (const item of await clip.read()) {
          if (item.types.includes('text/html')) {
            const html = await (await item.getType('text/html')).text();
            const m = html.match(/href="([^"]*#add=[A-Za-z0-9_\-=]+)/);
            if (m) { text = m[1].replace(/&amp;/g, '&'); break; }
          }
        }
      } catch (_) {}
    }
    if (!text) { try { text = await clip.readText(); } catch (_) { return act.importDay(); } }
    if (!text.trim()) return toast('Clipboard is empty. Copy the link first.');
    const syncId = /#sync=/.test(text) ? SYNC.parseGistRef(text.match(/#sync=[0-9a-f]+/i)[0]) : null;
    if (syncId) { S.settings.syncGistId = syncId; save(); render(); toast('Assistant sync is on'); return syncInbox({ quiet: true, force: true }); }
    const found = text.match(/https?:\/\/[^\s"'<>]*#add=[A-Za-z0-9_\-=]+/) || text.match(/#add=[A-Za-z0-9_\-=]+/);
    const candidate = found ? found[0] : text;
    try {
      const raw = C.parsePayloadText(candidate);
      const fill = g => ({ ...g, date: g.date ?? ui.date });
      const filled = Array.isArray(raw) ? raw.map(fill) : Array.isArray(raw.days) ? { ...raw, days: raw.days.map(fill) } : fill(raw);
      const payload = C.normalizePayload(filled);
      showPayloadConfirm(payload, (S.appliedLinks || []).includes(payload.id) ? 'Found on your clipboard (already added before)' : 'Found on your clipboard');
    } catch (e) { openSheet(`<div class="sheet-h"><h2>Import day</h2><button class="icon-btn" data-act="close">✕</button></div>
      <p class="small muted">No Fuel Log link found on the clipboard. Paste day JSON or a link here.</p>
      <textarea id="impText" style="min-height:140px"></textarea><div class="actions"><button class="btn primary" data-act="previewImport">Preview</button></div>`); }
  },
  previewImport() {
    try {
      const raw = C.parsePayloadText($('#impText').value);
      const fill = g => ({ ...g, date: g.date ?? ui.date });
      const filled = Array.isArray(raw) ? raw.map(fill) : Array.isArray(raw.days) ? { ...raw, days: raw.days.map(fill) } : fill(raw);
      showPayloadConfirm(C.normalizePayload(filled), 'Imported JSON');
    } catch (e) { toast(e.message || 'Could not read that'); }
  },
  applyPayload() {
    snapshot(); const n = C.applyPayload(S, pendingPayload); save();
    const d = pendingPayload.groups[0].date; closeSheet(); ui.tab = 'diary';
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === 'diary'));
    setDate(d); toast(`Added ${n} item${n === 1 ? '' : 's'}`, { label: 'Undo', fn: undo });
  },
  quickAdd(b) { if (sheet.open && $('#sheetBody .menulist')) closeSheet();
    const m = b?.dataset?.meal || ui.addMeal || defaultMeal();
    openSheet(`<div class="sheet-h"><h2>Quick add</h2><button class="icon-btn" data-act="close">✕</button></div>
      <label class="f" for="qaN">Description (optional)</label><input type="text" id="qaN" placeholder="Quick add">
      <div class="grid4">${[['qaK', 'kcal'], ['qaP', 'Protein'], ['qaC', 'Carbs'], ['qaF', 'Fat']].map(([id, l]) => `<div><label class="f" for="${id}">${l}</label><input type="number" inputmode="decimal" step="any" id="${id}"></div>`).join('')}</div>
      <div class="tiny muted" style="margin-top:4px">Leave kcal blank to work it out from the macros.</div>
      <div class="grid2"><div><label class="f" for="qaM">Meal</label><select id="qaM">${mealOptions(m)}</select></div><div><label class="f" for="qaD">Date</label><input type="date" id="qaD" value="${ui.date}"></div></div>
      <div class="actions"><button class="btn primary" data-act="qaSave">Add</button></div>`);
    setTimeout(() => $('#qaK')?.focus(), 50);
  },
  qaSave() {
    const p = C.num($('#qaP').value), c = C.num($('#qaC').value), f = C.num($('#qaF').value);
    const kRaw = $('#qaK').value.trim(); const k = kRaw === '' ? C.kcalFromMacros(p, c, f) : C.num(kRaw);
    if (!(k > 0) && !(p || c || f)) return toast('Enter calories or macros');
    const date = C.isDateKey($('#qaD').value) ? $('#qaD').value : ui.date;
    addEntryToDay(date, { id: C.uid('e'), meal: $('#qaM').value, name: $('#qaN').value.trim() || 'Quick add', brand: '', serving: 'quick add', servings: 1, mult: 1, kcal: k, protein: p, carbs: c, fat: f, quick: true, source: 'quick' });
    closeSheet(); render();
  },
  water(b) { const d = C.getDay(S, ui.date); d.water = Math.max(0, C.num(d.water) + +b.dataset.d); C.pruneDay(S, ui.date); save(); renderDiary(); },
  addEx() { openExercise(); },
  editEx(b) { openExercise((S.days[ui.date]?.exercise || []).find(x => x.id === b.dataset.id)); },
  saveEx(b) {
    const type = $('#exT').value.trim() || 'Exercise', minutes = C.num($('#exM').value), kcal = C.num($('#exK').value);
    const d = C.getDay(S, ui.date); const id = b.dataset.id;
    if (id) Object.assign(d.exercise.find(x => x.id === id), { type, minutes, kcal }); else d.exercise.push({ id: C.uid('x'), type, minutes, kcal });
    save(); closeSheet(); render();
  },
  delEx(b) { snapshot(); const d = S.days[ui.date]; d.exercise = d.exercise.filter(x => x.id !== b.dataset.id); C.pruneDay(S, ui.date); save(); closeSheet(); render(); toast('Deleted', { label: 'Undo', fn: undo }); },
  exPreset(b) { $('#exT').value = b.dataset.t; if (b.dataset.m && !$('#exM').value) $('#exM').value = b.dataset.m; },
  saveWeight() {
    const v = C.num($('#wIn').value, 0); if (!(v > 50 && v < 800)) return toast('Enter a weight in lb');
    C.setWeight(S, ui.date, v); save(); renderDiary(); toast(`Saved ${lb1(v)} lb`);
  },
  pSaveWeight() {
    const d = $('#pwDate').value, v = C.num($('#pwLb').value, 0);
    if (!C.isDateKey(d) || !(v > 50 && v < 800)) return toast('Enter a date and weight');
    C.setWeight(S, d, v); save(); renderProgress(); toast(`Saved ${lb1(v)} lb`);
  },
  delWeight(b) { snapshot(); C.setWeight(S, b.dataset.date, 0); save(); renderProgress(); toast('Deleted', { label: 'Undo', fn: undo }); },
  wk(b) { ui.weekOffset = Math.min(0, ui.weekOffset + +b.dataset.d); renderProgress(); },
  goWeek() { ui.weekOffset = -1; setTab('progress'); },
  copyWeek() { const monday = C.addDays(C.weekStart(C.dateKey()), 7 * ui.weekOffset); copyText(weekText(C.weekSummary(S, monday)), 'Summary copied'); },
  more(b) { ui.morePage = b.dataset.k || null; if (ui.morePage !== 'recipe') ui.pick = null; window.scrollTo(0, 0); renderMore(); },
  scan() { openScan(); },
  async torch() {
    if (!scanner) return;
    const on = !scanner.torchOn;
    const ok = await scanner.setTorch(on);
    const b = $('#torchBtn'); if (b) b.classList.toggle('on', ok && on);
    if (!ok) toast('Flashlight not available');
  },
  newFood(b) { openFoodEditor(null, b?.dataset?.barcode); },
  editFood(b) { const f = S.foods[b.dataset.id]; if (!f) return; if (f.source === 'recipe') { closeSheet(); return act.openRecipe({ dataset: { id: f.recipeId } }); } openFoodEditor(f); },
  saveFood(b) {
    const name = $('#feN').value.trim(); if (!name) return toast('Give it a name');
    const p = C.num($('#feP').value), c = C.num($('#feC').value), f = C.num($('#feF').value);
    const kRaw = $('#feK').value.trim(); const k = kRaw === '' ? C.kcalFromMacros(p, c, f) : C.num(kRaw);
    const alts = [0, 1].map(i => ({ label: $('#feAL' + i).value.trim(), mult: C.num($('#feAM' + i).value, 0) })).filter(a => a.label && a.mult > 0);
    const id = b.dataset.id || C.uid('food-');
    const prev = S.foods[id] || {};
    S.foods[id] = { ...prev, id, name, brand: $('#feB').value.trim(), serving: $('#feS').value.trim() || '1 serving', kcal: k, protein: p, carbs: c, fat: f, altServings: alts,
      barcode: $('#feBC').value.replace(/\D/g, '') || undefined, estimate: $('#feE').checked, source: prev.source === 'seed' ? 'seed' : 'custom' };
    save(); closeSheet(); render(); toast('Food saved');
  },
  delFood() {
    const id = $('[data-act=saveFood]').dataset.id; if (!id || !confirm('Delete this food? Past diary entries stay.')) return;
    snapshot(); if (S.foods[id]?.source === 'seed') S.deletedSeeds.push(id);
    delete S.foods[id]; save(); closeSheet(); render(); toast('Deleted', { label: 'Undo', fn: undo });
  },
  newRecipe() { ui.recipeDraft = { id: C.uid('r'), name: 'New recipe', servings: 4, servingLabel: '1 serving', ingredients: [], altServings: [] }; ui.morePage = 'recipe'; renderMore(); },
  openRecipe(b) { const r = S.recipes[b.dataset.id]; if (!r) return; ui.recipeDraft = structuredClone(r); ui.morePage = 'recipe'; ui.tab = 'more'; document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x.dataset.tab === 'more')); render(); },
  editIng(b) {
    readRecipeForm();
    const i = +b.dataset.i; const g = i >= 0 ? ui.recipeDraft.ingredients[i] : { name: '', serving: '1 serving', servings: 1, kcal: '', protein: '', carbs: '', fat: '' };
    openSheet(`<div class="sheet-h"><h2>${i >= 0 ? 'Edit ingredient' : 'Add ingredient'}</h2><button class="icon-btn" data-act="close">✕</button></div>
      <label class="f" for="igN">Name</label><input type="text" id="igN" value="${esc(g.name)}">
      <div class="grid2"><div><label class="f" for="igS">Serving</label><input type="text" id="igS" value="${esc(g.serving)}"></div><div><label class="f" for="igQ">Servings used</label><input type="number" inputmode="decimal" step="any" id="igQ" value="${g.servings}"></div></div>
      <div class="tiny muted" style="margin-top:6px">Nutrition for ONE serving:</div>
      <div class="grid4">${[['igK', 'kcal', g.kcal], ['igP', 'Protein', g.protein], ['igC', 'Carbs', g.carbs], ['igF', 'Fat', g.fat]].map(([id, l, v]) => `<div><label class="f" for="${id}">${l}</label><input type="number" inputmode="decimal" step="any" id="${id}" value="${v}"></div>`).join('')}</div>
      <div class="actions">${i >= 0 ? `<button class="btn danger" data-act="delIng" data-i="${i}">Remove</button>` : ''}<button class="btn primary" data-act="saveIng" data-i="${i}">Save</button></div>`);
  },
  saveIng(b) {
    const i = +b.dataset.i;
    const p = C.num($('#igP').value), c = C.num($('#igC').value), f = C.num($('#igF').value);
    const kRaw = $('#igK').value.trim();
    const g = { name: $('#igN').value.trim() || 'Ingredient', serving: $('#igS').value.trim() || '1 serving', servings: C.num($('#igQ').value, 1), kcal: kRaw === '' ? C.kcalFromMacros(p, c, f) : C.num(kRaw), protein: p, carbs: c, fat: f };
    if (i >= 0) ui.recipeDraft.ingredients[i] = g; else ui.recipeDraft.ingredients.push(g);
    closeSheet(); renderRecipeEdit();
  },
  delIng(b) { ui.recipeDraft.ingredients.splice(+b.dataset.i, 1); closeSheet(); renderRecipeEdit(); },
  ingSearch() { readRecipeForm(); ui.pick = 'recipe'; ui.searchTab = 'mine'; setTab('add'); },
  cancelPick() { ui.pick = null; ui.morePage = 'recipe'; setTab('more'); },
  saveRecipe() {
    readRecipeForm(); const r = ui.recipeDraft;
    S.recipes[r.id] = structuredClone(r); S.foods['recipe-' + r.id] = C.recipeToFood(r);
    save(); toast('Recipe saved'); ui.morePage = 'recipes'; renderMore();
  },
  delRecipe() {
    const r = ui.recipeDraft; if (!confirm(`Delete ${r.name}? Past diary entries stay.`)) return;
    snapshot(); delete S.recipes[r.id]; delete S.foods['recipe-' + r.id];
    if (SEED_RECIPES.some(x => x.id === r.id)) S.deletedSeeds.push('recipe-' + r.id);
    save(); ui.morePage = 'recipes'; renderMore(); toast('Deleted', { label: 'Undo', fn: undo });
  },
  logRecipe() { const f = S.foods['recipe-' + ui.recipeDraft.id]; if (f) { ui.addMeal = defaultMeal(); openFoodSheet(f, { mode: 'add' }); } },
  saveSettings() {
    const g = S.settings.goals; const v = id => C.num($('#' + id).value, 0);
    const next = { kcal: v('gK'), protein: v('gP'), carbs: v('gC'), fat: v('gF'), kcalFloor: v('gKF'), proteinFloor: v('gPF'), waterGoal: Math.round(v('gW')), waterServingOz: v('gWO') };
    if (!(next.kcal > 0 && next.protein > 0)) return toast('Calories and protein need values');
    Object.assign(g, next);
    S.settings.theme = $('#sTheme').value; S.settings.addExercise = $('#sEx').checked; S.settings.usdaKey = $('#sKey').value.trim();
    applyTheme(); save(); toast('Settings saved');
  },
  resetAll() {
    if (!confirm('Erase ALL Fuel Log data on this device? Export a backup first if you might want it.')) return;
    if (!confirm('Really erase everything? This cannot be undone.')) return;
    localStorage.removeItem(KEY); S = load(); save(); ui.morePage = null; render(); toast('Erased');
  },
  exportFile() { download(`fuel-log-backup-${C.dateKey()}.json`, JSON.stringify(C.makeBackup(S), null, 1)); },
  exportCopy() { copyText(JSON.stringify(C.makeBackup(S)), 'Backup copied'); },
  async restore(b) {
    const how = b.dataset.how; let text = $('#bkText').value.trim();
    const file = $('#bkFile').files[0]; if (!text && file) text = await file.text();
    if (!text) return toast('Choose a file or paste a backup');
    let incoming;
    try { const parsed = JSON.parse(text); incoming = C.validateBackup(parsed); incoming.deletedSeeds = (parsed.state || parsed).deletedSeeds || []; incoming.settings.usdaKey = (parsed.state || parsed).settings?.usdaKey || ''; }
    catch (e) { return toast(e.message || 'Not a valid backup'); }
    if (how === 'replace') { if (!confirm('Replace everything on this device with this backup?')) return; snapshot(); S = incoming; }
    else { snapshot(); mergeState(S, incoming); }
    seed(S); save(); applyTheme(); render(); toast(how === 'replace' ? 'Backup restored' : 'Backup merged', { label: 'Undo', fn: undo });
  },
  confirmSync(b) {
    S.settings.syncGistId = b.dataset.id; save(); closeSheet(); render();
    toast('Assistant sync is on'); syncInbox({ quiet: true, force: true });
  },
  syncFromInput() {
    const id = SYNC.parseGistRef(($('#sSync')?.value || '').trim());
    if (!id) return toast("That doesn't look like a sync code");
    S.settings.syncGistId = id; save(); render(); toast('Assistant sync is on'); syncInbox({ quiet: true, force: true });
  },
  syncNow() { if (sheet.open && $('#sheetBody .menulist')) closeSheet(); syncInbox({ force: true }); },
  syncOff() { if (!confirm('Turn off assistant sync? Nothing already logged is removed.')) return; delete S.settings.syncGistId; save(); render(); toast('Assistant sync is off'); },
  copyPending() { copyText(pendingLink || '', 'Link copied. Now open the Home Screen app.'); },
  copyExample() {
    copyText(C.buildQuickAddUrl(baseUrl(), { date: C.dateKey(), meal: 'lunch', items: [{ name: 'Grilled Nuggets, 12 ct', brand: 'Chick-fil-A', serving: '12 ct', servings: 1, kcal: 200, protein: 38, carbs: 2, fat: 4.5 }] }), 'Example link copied');
  },
};
function openExercise(x) {
  const presets = [['EH strength session', 45], ['EH intervals', 25], ['Tempo run', 40], ['Zone 2 run', 50], ['Walk', 30], ['Shift (on duty)', '']];
  openSheet(`<div class="sheet-h"><h2>${x ? 'Edit exercise' : 'Add exercise'}</h2><button class="icon-btn" data-act="close">✕</button></div>
    <div class="row" style="flex-wrap:wrap;gap:6px">${presets.map(([t, m]) => `<button class="chip" data-act="exPreset" data-t="${esc(t)}" data-m="${m}">${esc(t)}</button>`).join('')}</div>
    <label class="f" for="exT">Type</label><input type="text" id="exT" value="${esc(x?.type || '')}" placeholder="Run, strength, intervals…">
    <div class="grid2"><div><label class="f" for="exM">Minutes</label><input type="number" inputmode="decimal" id="exM" value="${x?.minutes ?? ''}"></div>
    <div><label class="f" for="exK">Garmin calories (optional)</label><input type="number" inputmode="decimal" id="exK" value="${x?.kcal || ''}"></div></div>
    <div class="actions">${x ? `<button class="btn danger" data-act="delEx" data-id="${x.id}">Delete</button>` : ''}<button class="btn primary" data-act="saveEx" data-id="${x?.id || ''}">Save</button></div>`);
}
function mergeState(dst, src) {
  for (const [k, d] of Object.entries(src.days)) {
    const t = C.getDay(dst, k); const ids = new Set(t.entries.map(e => e.id));
    for (const e of d.entries) if (!ids.has(e.id)) t.entries.push(e);
    const xids = new Set(t.exercise.map(e => e.id));
    for (const e of d.exercise) if (!xids.has(e.id)) t.exercise.push(e);
    t.water = Math.max(C.num(t.water), C.num(d.water));
    if (d.note && !t.note.includes(d.note)) t.note = t.note ? `${t.note}\n${d.note}` : d.note;
  }
  for (const [k, f] of Object.entries(src.foods)) if (!dst.foods[k]) dst.foods[k] = f;
  for (const [k, r] of Object.entries(src.recipes)) if (!dst.recipes[k]) dst.recipes[k] = r;
  const have = new Set(dst.weights.map(w => w.date));
  dst.weights = C.sortWeights([...dst.weights, ...src.weights.filter(w => !have.has(w.date))]);
  dst.appliedLinks = [...new Set([...(dst.appliedLinks || []), ...(src.appliedLinks || [])])].slice(-3000);
}
function onAct(e) {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
  const fn = act[b.dataset.act]; if (!fn) return;
  e.preventDefault(); fn(b, e);
}
view.addEventListener('click', onAct);
sheetBody.addEventListener('click', onAct);
$('.top').addEventListener('click', onAct);

function applyTheme() {
  const t = S.settings.theme;
  document.documentElement.dataset.theme = t === 'light' ? 'light' : 'dark';
}

// ---------- assistant inbox sync ----------
let syncing = false, lastSync = 0;
const syncStatus = { text: '', error: false };
async function syncInbox({ quiet = false, force = false } = {}) {
  const id = S.settings.syncGistId;
  if (!id) { if (!quiet) toast('Assistant sync is off'); return; }
  if (syncing || (!force && Date.now() - lastSync < 20000)) return;
  syncing = true;
  try {
    const { text } = await SYNC.fetchInbox(id);
    const res = SYNC.applyInbox(S, SYNC.parseInbox(text));
    lastSync = Date.now();
    syncStatus.error = false;
    syncStatus.text = `Checked ${new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
    if (res.addedPayloads) {
      save();
      const d = res.dates.length === 1 ? res.dates[0] : null;
      toast(`Added from assistant: ${res.addedItems} item${res.addedItems === 1 ? '' : 's'}${d && d !== ui.date ? ' on ' + C.friendlyDate(d) : ''}`,
        d && d !== ui.date ? { label: 'Show', fn: () => { ui.tab = 'diary'; setDate(d); } } : undefined);
      render();
    } else {
      if (!quiet) toast(res.invalid ? `Nothing new (${res.invalid} couldn't be read)` : 'Nothing new from assistants');
      if (ui.tab === 'more') renderMore();
    }
  } catch (e) {
    syncStatus.error = true;
    syncStatus.text = navigator.onLine === false ? 'Offline' : (e.message || 'Sync failed');
    if (!quiet) toast(syncStatus.text);
    if (ui.tab === 'more') renderMore();
  } finally { syncing = false; }
}

// ---------- week strip + calendar ----------
const WD_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WD_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
ui.weekAnchor = null; // Sunday of the week shown in the strip (null = week of ui.date)
let calMonth = null;  // {year, month} shown in the calendar sheet

function shownWeek() { return C.weekDays(ui.weekAnchor || ui.date); }
function renderWeekBar() {
  const days = shownWeek();
  const today = C.dateKey();
  const fd = C.friendlyDate(ui.date, today);
  const inShownWeek = days.includes(ui.date);
  $('#dayTitle').innerHTML = `${esc(inShownWeek ? fd : C.parseKey(days[3]).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))} <span class="caret">▾</span>`;
  $('#weekDays').innerHTML = days.map((k, i) => {
    const has = C.dayHasEntries(S.days, k);
    const cls = ['wday', k === ui.date ? 'sel' : '', k === today ? 'today' : '', has ? 'has' : ''].filter(Boolean).join(' ');
    const d = C.parseKey(k);
    return `<button class="${cls}" role="tab" aria-selected="${k === ui.date}" data-date="${k}" aria-label="${WD_NAMES[i]}, ${esc(d.toLocaleDateString('en-US', { month: 'long', day: 'numeric' }))}${k === today ? ', today' : ''}${has ? ', logged' : ''}">
      <span class="tdot"></span><span class="wl">${WD_LETTERS[i]}</span><span class="wn">${has ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>' : ''}</span></button>`;
  }).join('');
  const sk = C.streaks(S, today).logging;
  $('#streakNum').textContent = String(sk);
  const tj = $('#todayJump');
  tj.classList.toggle('hidden', ui.date === today);
}
function monthOf(k) { const [y, m] = k.split('-').map(Number); return [y, m - 1]; }

/** Select a day (keeps the strip on that day's week). */
function selectDay(key, { animate = 0 } = {}) {
  if (!C.isDateKey(key)) return;
  ui.weekAnchor = null;
  setDate(key);
  if (animate) slideWeek(animate);
}
function slideWeek(dir) {
  const el = $('#weekDays'); if (!el) return;
  el.style.transition = 'none';
  el.style.transform = `translateX(${dir * 18}px)`; el.style.opacity = '0.3';
  requestAnimationFrame(() => { el.style.transition = ''; el.style.transform = ''; el.style.opacity = ''; });
}
/** Move the strip by whole weeks. If the selected day is in the shown week, move it by 7 days too (same weekday). */
function moveWeek(n) {
  const shown = shownWeek();
  if (shown.includes(ui.date)) { selectDay(C.addDays(ui.date, 7 * n), { animate: n }); return; }
  ui.weekAnchor = C.addDays(shown[0], 7 * n);
  renderWeekBar(); slideWeek(n);
}
$('#prevWeek').onclick = () => moveWeek(-1);
$('#nextWeek').onclick = () => moveWeek(1);
$('#weekDays').addEventListener('click', e => { const b = e.target.closest('.wday'); if (b) selectDay(b.dataset.date); });
$('#dayTitle').onclick = () => openCalendar();
Object.assign(act, {
  streakInfo() { const sk = C.streaks(S); toast(`${sk.logging}-day logging streak · protein floor ${sk.proteinFloor} · weigh-ins ${sk.weighIn}`); },
  goToday() { selectDay(C.dateKey()); if (sheet.open && $('#calGrid')) closeSheet(); },
  calPrev() { calMonth = C.shiftMonth(calMonth.year, calMonth.month, -1); renderCalendar(); },
  calNext() { calMonth = C.shiftMonth(calMonth.year, calMonth.month, 1); renderCalendar(); },
  calPick(b) { closeSheet(); selectDay(b.dataset.date); },
});

function openCalendar() {
  const [y, m] = monthOf(ui.date);
  calMonth = { year: y, month: m };
  openSheet(`<div class="sheet-h"><h2>Choose a day</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>
    <div class="cal-h"><button class="warrow" data-act="calPrev" aria-label="Previous month">‹</button><div class="t" id="calTitle"></div><button class="warrow" data-act="calNext" aria-label="Next month">›</button></div>
    <div class="cal-grid" id="calGrid"></div>
    <div class="actions"><button class="btn" data-act="goToday">Today</button><button class="btn primary" data-act="close">Done</button></div>`);
  renderCalendar();
}
function renderCalendar() {
  const today = C.dateKey();
  $('#calTitle').textContent = C.monthTitle(calMonth.year, calMonth.month);
  const weeks = C.monthGrid(calMonth.year, calMonth.month);
  $('#calGrid').innerHTML = WD_LETTERS.map((l, i) => `<div class="dow" aria-label="${WD_NAMES[i]}">${l}</div>`).join('') +
    weeks.flat().map(k => k ? `<button class="cday${k === today ? ' today' : ''}${k === ui.date ? ' sel' : ''}${C.dayHasEntries(S.days, k) ? ' has' : ''}" data-act="calPick" data-date="${k}" aria-label="${esc(C.parseKey(k).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }))}"><span class="n">${C.parseKey(k).getDate()}</span><span class="dot"></span></button>` : '<div></div>').join('');
}

// Horizontal swipes: on the week strip -> whole week; on the diary -> one day. Vertical scrolling is ignored.
function onSwipe(el, handler) {
  let x0 = 0, y0 = 0, t0 = 0, active = false;
  el.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) { active = false; return; }
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); active = true;
  }, { passive: true });
  el.addEventListener('touchend', e => {
    if (!active) return; active = false;
    const t = e.changedTouches[0];
    if (Date.now() - t0 > 800) return;
    const dir = C.swipeDirection(t.clientX - x0, t.clientY - y0);
    if (dir) handler(dir);
  }, { passive: true });
}
onSwipe($('#weekStrip'), dir => moveWeek(dir));
onSwipe(view, dir => { if (ui.tab === 'diary' && !sheet.open) selectDay(C.addDays(ui.date, dir), { animate: 0 }); });

// ---------- boot ----------
applyTheme();
render();
handleHash();
syncInbox({ quiet: true, force: true });
window.addEventListener('hashchange', handleHash);
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').then(reg => {
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw?.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) toast('Update ready', { label: 'Reload', fn: () => { nw.postMessage('skipWaiting'); } });
      });
    });
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded && sessionStorage.getItem('fl-sw-seen')) { reloaded = true; location.reload(); } sessionStorage.setItem('fl-sw-seen', '1'); });
  if (navigator.serviceWorker.controller) sessionStorage.setItem('fl-sw-seen', '1');
}
// Exposed for tests/debugging.
window.FuelLog = { get state() { return S; }, core: C, act, ui, render };

