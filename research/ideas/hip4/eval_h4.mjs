// Evaluate the pre-registered H4 / H4b / H4c rules (PREREG.md) on recorder output.
// Usage: node eval_h4.mjs [--counts-only] data/ws1.jsonl data/ws2.jsonl ...
// --counts-only prints coverage (entries, settled outcomes) without any PnL, for checks before the
// evaluation date.
import { readFileSync, writeFileSync } from 'node:fs';
import { digital, scalarLong, ncdf } from './fair.mjs';

const args = process.argv.slice(2);
const COUNTS = args.includes('--counts-only');
const files = args.filter((a) => !a.startsWith('--') && !a.includes('trades'));
const tradeFiles = args.filter((a) => !a.startsWith('--') && a.includes('trades'));
const FEE = 0.0014, MIN_NOTIONAL = 10;

const lines = [];
for (const f of files) for (const s of readFileSync(f, 'utf8').split('\n')) { if (s) try { lines.push(JSON.parse(s)); } catch {} }
for (const f of tradeFiles) { // live trades only: at or after the file's first 'open'
  let openT = null;
  for (const s of readFileSync(f, 'utf8').split('\n')) { if (!s) continue; let o; try { o = JSON.parse(s); } catch { continue; }
    if (o.ev === 'open' && openT == null) openT = o.t;
    if (o.c && o.tid != null && openT != null && o.t >= openT) lines.push({ t: o.t, tr: o.c, s: o.s, px: o.px, sz: o.sz }); }
}
lines.sort((a, b) => a.t - b.t);

const specs = new Map(), settle = new Map(), smiles = {}, perp = {}, perpHist = {};
const bookSeq = new Map(); // coin -> [{t, a}]
for (const o of lines) {
  if (o.spec) specs.set(o.spec.id, o.spec);
  if (o.settle && o.settle.frac != null) settle.set(o.settle.id, o.settle.frac);
  if (o.c) { if (!bookSeq.has(o.c)) bookSeq.set(o.c, []); bookSeq.get(o.c).push({ t: o.t, a: o.a }); }
}
const windowSec = (sp) => { const m = /(\d+)s$/.exec(sp.src || ''); return m ? +m[1] : 0; };
const assetOf = (sp) => sp.asset;

function persists(coin, t, fill) { // ask stayed <= fill for >= 1 s after t
  const seq = bookSeq.get(coin); let i = seq.findIndex((x) => x.t > t);
  if (i < 0) return true; // no later update: quote unchanged to the end of the log
  for (; i < seq.length && seq[i].t < t + 1000; i++) if (seq[i].a == null || seq[i].a > fill) return false;
  return true;
}
function avgFair(sp, t, S, sigma) { // H4c settlement-average model
  const T = sp.t, wMs = windowSec(sp) * 1000, yr = 365 * 864e5, sd = sigma * S; // $ per sqrt(year)
  let m, v;
  if (wMs === 0) { m = S; v = sd * sd * (T - t) / yr; }
  else if (t < T - wMs) { m = S; v = sd * sd * ((T - wMs - t) / yr + (wMs / yr) / 3); }
  else {
    const h = perpHist[sp.asset]; let integ = 0, prevT = T - wMs, prevP = null;
    for (const x of h) { if (x.t > t) break; if (x.t <= T - wMs) { prevP = x.mid; continue; } if (prevP != null) integ += prevP * (x.t - prevT); prevT = x.t; prevP = x.mid; }
    if (prevP == null) return null;
    integ += prevP * (t - prevT);
    const r = T - t; m = (integ + r * S) / wMs; v = sd * sd * Math.pow(r / yr, 3) / (3 * Math.pow(wMs / yr, 2));
  }
  if (!(v > 0)) return m >= sp.K ? 1 : 0;
  return ncdf((m - sp.K) / Math.sqrt(v));
}

const entries = { H4: [], H4c: [], H4m: [] };
const lastEntry = new Map();
for (const o of lines) {
  if (o.p) { const mid = (o.b + o.a) / 2; perp[o.p] = { t: o.t, mid }; (perpHist[o.p] ||= []).push({ t: o.t, mid }); continue; }
  if (o.smile) { smiles[o.smile] = o.exps.map((e) => ({ exp: e.exp, t: e.t, F: e.F, pts: e.pts.map(([K, iv]) => ({ K, iv })) })); continue; }
  if (o.tr) { // H4m counterfactual maker on a live trade
    const n = +o.tr.slice(1), id = Math.floor(n / 10), side = n % 10, sp = specs.get(id);
    if (!sp || sp.kind === 'touch') continue;
    const S = perp[sp.asset]?.mid, sm = smiles[sp.asset]; if (!S || !sm || !sm.length || sp.t <= o.t) continue;
    let fair = null;
    if (sp.kind === 'digital') fair = digital(sm, S, sp.K, sp.t, o.t)?.p; else if (sp.kind === 'scalar') fair = scalarLong(sm, S, sp.L, sp.H, sp.t, o.t);
    if (fair == null || !isFinite(fair)) continue;
    const f = side === 0 ? fair : 1 - fair;
    for (const m of [0.01, 0.02]) {
      if (o.s === 'B' && o.px >= f + m) entries.H4m.push({ fam: 'H4m', X: m, id, side, t: o.t, makerSells: true, px: Math.min(0.999, f + m), sz: o.sz, venue: sp.venue, asset: sp.asset, T: sp.t });
      if (o.s === 'A' && o.px <= f - m) entries.H4m.push({ fam: 'H4m', X: m, id, side, t: o.t, makerSells: false, px: Math.max(0.001, f - m), sz: o.sz, venue: sp.venue, asset: sp.asset, T: sp.t });
    }
    continue;
  }
  if (!o.c || o.a == null) continue;
  const n = +o.c.slice(1), id = Math.floor(n / 10), side = n % 10, sp = specs.get(id);
  if (!sp || sp.kind === 'touch') continue;
  const a = assetOf(sp), S = perp[a]?.mid, sm = smiles[a];
  if (!S || !sm || !sm.length) continue;
  const left = sp.t - o.t; if (left <= 0) continue;
  if (o.a * o.as < MIN_NOTIONAL) continue;
  let fair = null, sigma = null;
  if (sp.kind === 'digital') { const d = digital(sm, S, sp.K, sp.t, o.t); if (d) { fair = d.p; sigma = d.iv; } }
  else if (sp.kind === 'scalar') fair = scalarLong(sm, S, sp.L, sp.H, sp.t, o.t);
  if (fair == null || !isFinite(fair)) continue;
  const fs = side === 0 ? fair : 1 - fair, fam = ['BTC', 'ETH'].includes(a) ? 'H4' : 'H4b';
  // H4 / H4b
  if (left >= 120e3 && left <= 48 * 36e5) for (const X of [0.02, 0.04]) {
    if (fs - o.a < X) continue;
    const key = `${fam}|${X}|${id}|${side}`; if (o.t - (lastEntry.get(key) ?? -1e15) < 600e3) continue;
    lastEntry.set(key, o.t);
    entries.H4.push({ fam, X, id, side, t: o.t, ask: o.a, fair: fs, venue: sp.venue, asset: a, kind: sp.kind, T: sp.t });
  }
  // H4c
  if (sp.kind === 'digital' && left >= 5e3 && left <= 120e3 && sigma) {
    const f2 = avgFair(sp, o.t, S, sigma); if (f2 == null) continue;
    const fs2 = side === 0 ? f2 : 1 - f2;
    for (const X of [0.03, 0.06]) {
      if (fs2 - o.a < X) continue;
      const key = `H4c|${X}|${id}|${side}`; if (o.t - (lastEntry.get(key) ?? -1e15) < 30e3) continue;
      if (!persists(o.c, o.t, o.a)) continue;
      lastEntry.set(key, o.t);
      entries.H4c.push({ fam: 'H4c', X, id, side, t: o.t, ask: o.a, fair: fs2, venue: sp.venue, asset: a, kind: sp.kind, T: sp.t });
    }
  }
}

function summarize(list, stress) {
  const byOut = new Map();
  for (const e of list) {
    const f = settle.get(e.id); if (f == null) continue;
    const s = e.side === 0 ? f : 1 - f;
    let pnl;
    if (e.fam === 'H4m') pnl = e.makerSells ? (e.px - s - FEE * e.px) : (s - e.px - FEE * s);
    else { const fill = Math.min(0.999, e.ask + stress); pnl = s - fill - FEE * s; }
    const k = e.id; if (!byOut.has(k)) byOut.set(k, { pnls: [], T: e.T, venue: e.venue, asset: e.asset });
    byOut.get(k).pnls.push(pnl);
  }
  const obs = [...byOut.values()].map((x) => ({ ...x, m: x.pnls.reduce((a, b) => a + b, 0) / x.pnls.length }));
  const n = obs.length; if (!n) return { n: 0 };
  const mean = obs.reduce((a, x) => a + x.m, 0) / n;
  const sd = Math.sqrt(obs.reduce((a, x) => a + (x.m - mean) ** 2, 0) / Math.max(1, n - 1));
  const t = sd > 0 ? mean / (sd / Math.sqrt(n)) : null;
  let ge = 0; const R = 20000; let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let r = 0; r < R; r++) { let s = 0; for (const x of obs) s += rnd() < 0.5 ? x.m : -x.m; if (s / n >= mean) ge++; }
  const sorted = [...obs].sort((a, b) => a.T - b.T), half = Math.floor(n / 2);
  const hm = (arr) => arr.length ? arr.reduce((a, x) => a + x.m, 0) / arr.length : null;
  const by = (k) => { const g = {}; for (const x of obs) (g[x[k]] ||= []).push(x.m); return Object.fromEntries(Object.entries(g).map(([kk, v]) => [kk, { n: v.length, mean: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(4) }])); };
  return { n, entries: obs.reduce((a, x) => a + x.pnls.length, 0), mean: +mean.toFixed(4), t: t && +t.toFixed(2), p: +(ge / R).toFixed(4), half1: +hm(sorted.slice(0, half))?.toFixed(4), half2: +hm(sorted.slice(half))?.toFixed(4), byVenue: by('venue'), byAsset: by('asset') };
}

const out = { files, lines: lines.length, specs: specs.size, settled: settle.size, from: new Date(lines[0].t).toISOString(), to: new Date(lines[lines.length - 1].t).toISOString(), results: {} };
const groups = [['H4', 0.02], ['H4', 0.04], ['H4b', 0.02], ['H4b', 0.04], ['H4c', 0.03], ['H4c', 0.06], ['H4m', 0.01], ['H4m', 0.02]];
for (const [fam, X] of groups) {
  const list = (fam === 'H4c' ? entries.H4c : fam === 'H4m' ? entries.H4m : entries.H4).filter((e) => e.fam === fam && e.X === X);
  const settledEntries = list.filter((e) => settle.has(e.id));
  if (COUNTS) { out.results[`${fam} X=${X}`] = { entries: list.length, settledEntries: settledEntries.length, outcomes: new Set(settledEntries.map((e) => e.id)).size }; continue; }
  out.results[`${fam} X=${X}`] = fam === 'H4m' ? { base: summarize(list, 0) } : { base: summarize(list, 0), stress: summarize(list, fam === 'H4c' ? 0.01 : 0.005) };
}
const settledKinds = {}; for (const id of settle.keys()) { const sp = specs.get(id); if (sp) { const k = sp.asset + ' ' + sp.kind; settledKinds[k] = (settledKinds[k] || 0) + 1; } }
out.settledKinds = settledKinds;
console.log(JSON.stringify(out, null, 1));
if (!COUNTS) writeFileSync('eval_h4.json', JSON.stringify({ ...out, entries }, null, 1));
