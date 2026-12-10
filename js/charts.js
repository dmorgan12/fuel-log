// Lightweight hand-rolled SVG charts (no library, no CDN).
import { mdDate } from './core.js';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  const m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return m * p;
}
function xLabel(date) {
  return mdDate(date);
}
function labelIdx(n, max = 7) {
  if (n <= max) return new Set(Array.from({ length: n }, (_, i) => i));
  const step = Math.ceil(n / max);
  const s = new Set();
  for (let i = n - 1; i >= 0; i -= step) s.add(i);
  return s;
}

/**
 * Bar chart with optional goal / floor lines and average line.
 * points: [{date, value, logged?}]
 */
export function barChart(points, { goal = null, floor = null, avg = null, color = 'var(--kcal)', height = 150, unit = '', dayKeys = false, hit = '' } = {}) {
  const W = 340, H = height, L = 34, R = 6, T = 8, B = 20;
  const n = points.length;
  const maxV = niceMax(Math.max(goal || 0, floor || 0, ...points.map(p => p.value || 0)) * 1.05);
  const iw = W - L - R, ih = H - T - B;
  const bw = Math.max(1.5, Math.min(22, (iw / Math.max(n, 1)) * 0.62));
  const x = (i) => L + (i + 0.5) * (iw / Math.max(n, 1));
  const y = (v) => T + ih - (Math.max(0, v) / maxV) * ih;
  const labs = labelIdx(n);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">`;
  for (const f of [0, 0.5, 1]) {
    const yy = T + ih * (1 - f);
    s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/><text class="ax" x="${L - 4}" y="${yy + 3}" text-anchor="end">${Math.round(maxV * f)}</text>`;
  }
  points.forEach((p, i) => {
    if (p.value > 0) s += `<rect x="${x(i) - bw / 2}" y="${y(p.value)}" width="${bw}" height="${T + ih - y(p.value)}" rx="${Math.min(3, bw / 2)}" fill="${color}" opacity="${p.future ? 0.3 : 0.9}"><title>${esc(mdDate(p.date))}: ${Math.round(p.value)}${unit}</title></rect>`;
    if (labs.has(i)) s += `<text class="ax" x="${x(i)}" y="${H - 5}" text-anchor="middle">${xLabel(p.date)}</text>`;
  });
  // Reference lines; labels are stacked vertically when the lines are close together.
  const refs = [['goal', goal, 'Goal'], ['floor', floor, 'Floor'], ['avg', avg, 'Avg']].filter(r => r[1]).map(([cls, v, lab]) => ({ cls, v, text: `${lab} ${Math.round(v)}`, y: y(v) - 3 }));
  refs.sort((a, b) => a.y - b.y);
  for (let i = 1; i < refs.length; i++) if (refs[i].y - refs[i - 1].y < 10) refs[i].y = refs[i - 1].y + 10;
  for (const r of refs) s += `<line class="${r.cls}" x1="${L}" x2="${W - R}" y1="${y(r.v)}" y2="${y(r.v)}"/>`;
  if (hit) points.forEach((p, i) => { s += `<rect class="dayhit" data-act="${hit}" data-date="${esc(p.date)}" x="${L + i * (iw / Math.max(n, 1))}" y="0" width="${iw / Math.max(n, 1)}" height="${H}" fill="transparent"/>`; });
  if (dayKeys) points.forEach((p, i) => { if (!p.future) s += `<rect class="dayhit" data-act="dayPop" data-date="${esc(p.date)}" x="${L + i * (iw / Math.max(n, 1))}" y="0" width="${iw / Math.max(n, 1)}" height="${H}" fill="transparent"/>`; });
  return s + '</svg>';
}

/** Grouped bars per day for macros (grams): [{date, protein, carbs, fat}] */
export function groupedBars(points, keys, { height = 150, dayKeys = false } = {}) {
  const W = 340, H = height, L = 34, R = 6, T = 8, B = 20;
  const n = points.length;
  const maxV = niceMax(Math.max(1, ...points.flatMap(p => keys.map(k => p[k.key] || 0))) * 1.05);
  const iw = W - L - R, ih = H - T - B;
  const slot = iw / Math.max(n, 1);
  const bw = Math.max(1, Math.min(8, (slot * 0.75) / keys.length));
  const y = (v) => T + ih - (Math.max(0, v) / maxV) * ih;
  const labs = labelIdx(n);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">`;
  for (const f of [0, 0.5, 1]) { const yy = T + ih * (1 - f); s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/><text class="ax" x="${L - 4}" y="${yy + 3}" text-anchor="end">${Math.round(maxV * f)}</text>`; }
  points.forEach((p, i) => {
    const cx = L + (i + 0.5) * slot;
    keys.forEach((k, j) => {
      const v = p[k.key] || 0;
      const xx = cx + (j - (keys.length - 1) / 2) * bw - bw / 2 + bw / 2;
      if (v > 0) s += `<rect x="${xx - bw / 2}" y="${y(v)}" width="${bw * 0.9}" height="${T + ih - y(v)}" fill="${k.color}" opacity="0.9"><title>${esc(mdDate(p.date))} ${k.label}: ${Math.round(v)} g</title></rect>`;
    });
    if (labs.has(i)) s += `<text class="ax" x="${cx}" y="${H - 5}" text-anchor="middle">${xLabel(p.date)}</text>`;
  });
  if (dayKeys) points.forEach((p, i) => { s += `<rect class="dayhit" data-act="dayPop" data-date="${esc(p.date)}" x="${L + i * slot}" y="0" width="${slot}" height="${H}" fill="transparent"/>`; });
  return s + '</svg>';
}

/** Stacked bars, values are arrays aligned with keys (e.g. HR zones). labels optional. */
export function stackedBars(points, keys, { height = 150, unit = '', hit = '' } = {}) {
  const W = 340, H = height, L = 34, R = 6, T = 8, B = 20;
  const n = points.length;
  const totals = points.map(p => keys.reduce((a, k, j) => a + (p.values[j] || 0), 0));
  const maxV = niceMax(Math.max(1, ...totals) * 1.05);
  const iw = W - L - R, ih = H - T - B;
  const bw = Math.max(2, Math.min(26, (iw / Math.max(n, 1)) * 0.6));
  const y = (v) => T + ih - (v / maxV) * ih;
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">`;
  for (const f of [0, 0.5, 1]) { const yy = T + ih * (1 - f); s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/><text class="ax" x="${L - 4}" y="${yy + 3}" text-anchor="end">${Math.round(maxV * f)}</text>`; }
  points.forEach((p, i) => {
    const cx = L + (i + 0.5) * (iw / Math.max(n, 1));
    let acc = 0;
    keys.forEach((k, j) => {
      const v = p.values[j] || 0;
      if (v > 0) { s += `<rect x="${cx - bw / 2}" y="${y(acc + v)}" width="${bw}" height="${y(acc) - y(acc + v)}" fill="${k.color}"><title>${esc(p.label)} ${k.label}: ${Math.round(v * 10) / 10}${unit}</title></rect>`; acc += v; }
    });
    s += `<text class="ax" x="${cx}" y="${H - 5}" text-anchor="middle">${esc(p.short || '')}</text>`;
  });
  if (hit) points.forEach((p, i) => { if (p.date) s += `<rect class="dayhit" data-act="${hit}" data-date="${esc(p.date)}" x="${L + i * (iw / Math.max(n, 1))}" y="0" width="${iw / Math.max(n, 1)}" height="${H}" fill="transparent"/>`; });
  return s + '</svg>';
}

/** Line chart with dots for raw values and a smoothed trend line. points: [{date, value, trend}] */
export function lineChart(points, { height = 160, color = 'var(--kcal)', trendColor = 'var(--p)', unit = '', digits = 1 } = {}) {
  const W = 340, H = height, L = 38, R = 8, T = 10, B = 20;
  const vals = points.flatMap(p => [p.value, p.trend]).filter(v => v != null && isFinite(v));
  if (!vals.length) return '<div class="empty small">No data yet.</div>';
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = Math.max(0.5, (hi - lo) * 0.15);
  lo = Math.max(0, lo - pad); hi += pad;
  const step = niceMax((hi - lo) / 3);
  lo = Math.max(0, Math.floor(lo / step) * step); hi = lo + 3 * step;
  const n = points.length;
  const iw = W - L - R, ih = H - T - B;
  const x = (i) => (n === 1 ? L + iw / 2 : L + (i * iw) / (n - 1));
  const y = (v) => T + ih - ((v - lo) / (hi - lo)) * ih;
  const labs = labelIdx(n, 5);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">`;
  for (const f of [0, 0.5, 1]) { const yy = T + ih * (1 - f); const v = lo + (hi - lo) * f; s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/><text class="ax" x="${L - 4}" y="${yy + 3}" text-anchor="end">${v.toFixed(digits)}</text>`; }
  const trendPts = points.map((p, i) => (p.trend != null ? `${x(i)},${y(p.trend)}` : null)).filter(Boolean);
  if (trendPts.length > 1) s += `<polyline class="trend" points="${trendPts.join(' ')}" fill="none" stroke="${trendColor}" stroke-width="2.2" stroke-linejoin="round"/>`;
  points.forEach((p, i) => {
    if (p.value != null) s += `<circle cx="${x(i)}" cy="${y(p.value)}" r="${n > 60 ? 1.8 : 3}" fill="${color}" opacity="0.75"><title>${esc(mdDate(p.date))}: ${p.value}${unit}${p.trend != null ? ` (trend ${p.trend.toFixed(digits)})` : ''}</title></circle>`;
    if (labs.has(i)) s += `<text class="ax" x="${x(i)}" y="${H - 5}" text-anchor="${i === n - 1 && n > 1 ? 'end' : 'middle'}">${mdDate(p.date)}</text>`;
  });
  return s + '</svg>';
}

/** Horizontal bar list for top foods / meals. rows: [{label, value, sub}] */
export function hBars(rows, { color = 'var(--kcal)', unit = '' } = {}) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return `<div class="hbars">${rows.map(r => `<div class="hbar"><div class="hl"><span class="hn">${esc(r.label)}</span><span class="hv num">${Math.round(r.value).toLocaleString('en-US')}${unit}</span></div><div class="ht"><i style="width:${(r.value / max) * 100}%;background:${color}"></i></div>${r.sub ? `<div class="hs">${esc(r.sub)}</div>` : ''}</div>`).join('') || '<div class="empty small">No data yet.</div>'}</div>`;
}

/** Donut for percentage splits. parts: [{label, value, color}] */
export function donut(parts) {
  const tot = parts.reduce((a, p) => a + p.value, 0);
  const r = 40, c = 2 * Math.PI * r;
  let off = 0;
  let s = `<svg class="donut" viewBox="0 0 110 110" role="img"><circle cx="55" cy="55" r="${r}" fill="none" stroke="var(--track)" stroke-width="14"/>`;
  if (tot > 0) for (const p of parts) {
    const len = (p.value / tot) * c;
    s += `<circle cx="55" cy="55" r="${r}" fill="none" stroke="${p.color}" stroke-width="14" stroke-dasharray="${len} ${c - len}" stroke-dashoffset="${-off}" transform="rotate(-90 55 55)"/>`;
    off += len;
  }
  s += `<text x="55" y="59" text-anchor="middle" class="dn">${Math.round(tot).toLocaleString('en-US')}</text></svg>`;
  return s;
}
