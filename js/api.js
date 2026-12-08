// Free food data sources. No accounts, no tracking.
import { num, kcalFromMacros, round1 } from './core.js';

// USDA FoodData Central key. DEMO_KEY is a public shared key with low rate limits
// (about 30 requests/hour and 50/day per IP). For heavier use, get a free key at
// https://fdc.nal.usda.gov/api-key-signup and paste it in Settings (stored only on this device).
export const USDA_DEMO_KEY = 'DEMO_KEY';

const OFF = 'https://world.openfoodfacts.org';
const OFF_FIELDS = 'code,product_name,product_name_en,brands,serving_size,serving_quantity,nutriments';

async function getJSON(url, { timeout = 12000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (r.status === 429) throw new Error('Rate limited. Try again in a bit.');
    if (!r.ok) { const e = new Error(`Search failed (${r.status}). The food database may be busy; try again.`); e.status = r.status; throw e; }
    return await r.json();
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Search timed out.');
    if (!e.status && typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('You are offline. My Foods and Recent still work.');
    throw e;
  } finally { clearTimeout(t); }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
/** One retry for transient upstream errors (these free APIs sometimes return 400/5xx briefly). */
async function getJSONRetry(url, opts) {
  try { return await getJSON(url, opts); }
  catch (e) {
    if (e.status && e.status !== 429 && (e.status >= 500 || e.status === 400 || e.status === 403)) { await sleep(900); return getJSON(url, opts); }
    throw e;
  }
}

/** Convert an Open Food Facts product to a food (base serving = label serving if known, else 100 g). */
export function offToFood(p) {
  if (!p) return null;
  const n = p.nutriments || {};
  const name = (p.product_name_en || p.product_name || '').trim();
  if (!name) return null;
  const per100 = {
    kcal: n['energy-kcal_100g'] ?? (n['energy_100g'] != null ? n['energy_100g'] / 4.184 : null),
    protein: n.proteins_100g, carbs: n.carbohydrates_100g, fat: n.fat_100g,
  };
  const hasServ = n['energy-kcal_serving'] != null || n.proteins_serving != null;
  const sq = num(p.serving_quantity);
  let food;
  if (hasServ) {
    food = {
      serving: p.serving_size || '1 serving',
      kcal: num(n['energy-kcal_serving'] ?? (sq ? num(per100.kcal) * sq / 100 : 0)),
      protein: num(n.proteins_serving ?? (sq ? num(per100.protein) * sq / 100 : 0)),
      carbs: num(n.carbohydrates_serving ?? (sq ? num(per100.carbs) * sq / 100 : 0)),
      fat: num(n.fat_serving ?? (sq ? num(per100.fat) * sq / 100 : 0)),
      altServings: sq > 0 ? [{ label: '100 g', mult: 100 / sq }, { label: '1 g', mult: 1 / sq }] : [],
    };
  } else if (per100.kcal != null || per100.protein != null) {
    food = { serving: '100 g', kcal: num(per100.kcal), protein: num(per100.protein), carbs: num(per100.carbs), fat: num(per100.fat),
      altServings: [{ label: '1 g', mult: 0.01 }, ...(sq > 0 ? [{ label: `1 serving (${sq} g)`, mult: sq / 100 }] : [])] };
  } else return null;
  if (!food.kcal && (food.protein || food.carbs || food.fat)) food.kcal = kcalFromMacros(food.protein, food.carbs, food.fat);
  for (const k of ['kcal', 'protein', 'carbs', 'fat']) food[k] = round1(food[k]);
  const brands = Array.isArray(p.brands) ? p.brands.join(',') : (p.brands || '');
  return { id: 'off-' + p.code, name, brand: brands.split(',')[0].replace(/^[a-z]{2}:/, '').trim(), source: 'off', barcode: p.code, ...food };
}

export async function searchOFF(q) {
  const url = `${OFF}/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=25&fields=${OFF_FIELDS}`;
  try {
    const d = await getJSONRetry(url, { timeout: 15000 });
    return (d.products || []).map(offToFood).filter(Boolean);
  } catch (e) {
    // Fallback: Open Food Facts' newer search service.
    const d = await getJSON(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&page_size=25&fields=${OFF_FIELDS}`, { timeout: 15000 }).catch(() => { throw e; });
    return (d.hits || []).map(offToFood).filter(Boolean);
  }
}

export async function lookupBarcode(code) {
  const c = String(code).replace(/\D/g, '');
  if (c.length < 6) throw new Error('That barcode looks too short.');
  const d = await getJSONRetry(`${OFF}/api/v2/product/${c}.json?fields=${OFF_FIELDS}`);
  if (d.status !== 1 || !d.product) return null;
  return offToFood({ ...d.product, code: c });
}

function usdaNutrient(f, nums) {
  for (const nnum of nums) {
    const x = (f.foodNutrients || []).find(n => String(n.nutrientNumber) === nnum && (!n.unitName || n.unitName.toUpperCase() !== 'KJ'));
    if (x && x.value != null) return num(x.value);
  }
  return null;
}
export function usdaToFood(f) {
  const protein = num(usdaNutrient(f, ['203']));
  const carbs = num(usdaNutrient(f, ['205']));
  const fat = num(usdaNutrient(f, ['204']));
  let kcal = usdaNutrient(f, ['208', '957', '958']);
  if (kcal == null) kcal = kcalFromMacros(protein, carbs, fat);
  // Search results are per 100 g (or 100 ml).
  const alts = [{ label: '1 g', mult: 0.01 }];
  for (const m of (f.foodMeasures || []).slice().sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99)).slice(0, 5)) {
    if (m.gramWeight > 0 && m.disseminationText && m.disseminationText !== 'Quantity not specified') {
      alts.push({ label: `${m.disseminationText} (${round1(m.gramWeight)} g)`, mult: m.gramWeight / 100 });
    }
  }
  if (f.servingSize > 0 && /^(g|grm|ml|mlt)$/i.test(f.servingSizeUnit || '')) {
    alts.push({ label: `1 serving (${round1(f.servingSize)} ${f.servingSizeUnit.toLowerCase().startsWith('m') ? 'ml' : 'g'})`, mult: f.servingSize / 100 });
  }
  const name = (f.description || '').replace(/\s+/g, ' ').trim();
  const title = name.charAt(0) + name.slice(1).toLowerCase();
  return {
    id: 'usda-' + f.fdcId, name: f.dataType === 'Branded' ? title : name, brand: f.brandName || f.brandOwner || (f.dataType === 'Branded' ? '' : 'USDA'),
    serving: '100 g', kcal: round1(kcal), protein: round1(protein), carbs: round1(carbs), fat: round1(fat),
    altServings: alts, source: 'usda',
  };
}

export async function searchUSDA(q, key = USDA_DEMO_KEY) {
  const url = `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(key || USDA_DEMO_KEY)}&query=${encodeURIComponent(q)}&pageSize=25&dataType=${encodeURIComponent('Survey (FNDDS),SR Legacy,Foundation')}`;
  const d = await getJSONRetry(url);
  return (d.foods || []).map(usdaToFood);
}
