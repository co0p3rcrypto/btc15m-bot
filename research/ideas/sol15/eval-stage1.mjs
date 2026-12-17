import { readFileSync, writeFileSync } from 'node:fs';
import { loadBook, priceSeries } from '../../books/archive.mjs';
import { WEEK, quoteProblem, replay, serialize, sum, worst } from '../../books/ledger.mjs';

const SOL_START = 1785542400;
const SOL_END = 1797292800;
const END = 1797235200;
const START = END - 19 * WEEK; // 1785744000

function solSeries() {
  const b = readFileSync('research/data/sol1s-close.f32');
  const px = new Float32Array(b.buffer, b.byteOffset, b.length / 4);
  if (px.length !== SOL_END - SOL_START) throw Error('SOL data size');
  return t => (t >= SOL_START && t < SOL_END ? px[t - SOL_START] : NaN);
}

function normCdf(x) {
  const a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741, a4 = -1.453152027, a5 = 1.061405429, p = 0.3275911;
  const sign = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + p * z);
  const y = 1 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-z * z);
  return 0.5 * (1 + sign * y);
}

function recrossSignal(t, px, sEnd, deadband) {
  let opening = 0;
  for (let s = -60; s < 0; s++) opening += px(t + s) / 60;
  if (!Number.isFinite(opening) || opening <= 0) return null;
  let side = 0, changes = 0, last = -1;
  for (let s = 1; s <= sEnd; s++) {
    const r = Math.log(px(t + s) / opening);
    if (!Number.isFinite(r)) return null;
    const next = r > deadband ? 1 : r < -deadband ? -1 : 0;
    if (next && next !== side) {
      if (side) changes++;
      side = next;
      last = s;
    }
  }
  if (changes < 3 || last < sEnd - 30) return null;
  return { side: side > 0 ? 'no' : 'yes', changes, last };
}

function pathOk(path, sFrom, sTo, minRatio) {
  let count = 0, gap = 0, maxGap = 0;
  for (let s = sFrom; s <= sTo; s++) {
    if (path[s] == null) maxGap = Math.max(maxGap, ++gap);
    else { count++; gap = 0; }
  }
  return { count, maxGap, ok: count >= Math.floor((sTo - sFrom + 1) * minRatio) && maxGap <= 10 };
}

function sigma1m(px, ts) {
  const rets = [];
  for (let k = 0; k < 30; k++) {
    const p1 = px(ts - 60 * k), p0 = px(ts - 60 * (k + 1));
    const r = Math.log(p1 / p0);
    if (!Number.isFinite(r)) return NaN;
    rets.push(r);
  }
  const m = sum(rets) / rets.length;
  const v = sum(rets.map(x => (x - m) ** 2)) / (rets.length - 1);
  return Math.sqrt(v);
}

const btcPx = priceSeries();
const solPx = solSeries();
const labels = JSON.parse(readFileSync('research/data/sol15-stage1-outcomes.json', 'utf8'));

const GRID = [180, 240, 300, 360, 420, 480, 540];
const variants = {
  V1_frozen_300: [],
  V2_frozen_300_bp3: [],
  V3_multi_breakout_2c: [],
  V4_multi_recross_4c: [],
  V5_btc_lead_sol_disc: [],
  V6_btc_lead_sol_mkt: [],
  V7_sol_fv_gap_5c: [],
  V8_sol_fv_gap_8c: []
};

let totalWindows = 0, labeledWindows = 0, quoteWindows = 0;

for (let h = START; h < END; h += 3600) {
  const t = h + 2700;
  totalWindows++;
  const l = labels[t];
  if (!l || typeof l.up !== 'boolean' || !Number.isSafeInteger(l.settled) || l.settled < t + 960) continue;
  labeledWindows++;

  const raw = loadBook('WXSOL15M', t, 30, 580);
  const book = new Array(30).concat(raw);
  const path = new Array(610).fill(null);
  let hasQuote = false;
  for (let s = 30; s < 610; s++) {
    if (book[s]) {
      hasQuote = true;
      if (book[s].spread <= 0.06) path[s] = Math.round(book[s].mid * 10000);
    }
  }
  if (!hasQuote) continue;
  quoteWindows++;

  // V1 & V2: Frozen 300 transfer
  for (const [key, db, vetoBp] of [
    ['V1_frozen_300', 0.00015, -0.0001],
    ['V2_frozen_300_bp3', 0.00030, -0.0002]
  ]) {
    const b = book[300], a = book[305];
    if (b && a) {
      const prim = recrossSignal(t, solPx, 300, db);
      let side = prim?.side;
      let isBreakout = false;
      if (!side) {
        let count = 0, gap = 0, max = 0;
        for (let j = 0; j <= 300; j++) {
          if (path[j] == null) max = Math.max(max, ++gap);
          else { count++; gap = 0; }
        }
        if (count >= 240 && max <= 10 && path[270] != null && path[300] != null &&
            Math.abs(path[270] - 5000) <= 300 && Math.abs(path[300] - 5000) >= 800) {
          const candSide = path[300] > 5000 ? 'yes' : 'no';
          const move = (candSide === 'yes' ? 1 : -1) * Math.log(solPx(t + 305) / solPx(t + 290));
          if (Number.isFinite(move) && move >= vetoBp) {
            side = candSide;
            isBreakout = true;
          }
        }
      }
      if (side) {
        const q = b[side], check = a[side];
        const limit = q && !quoteProblem(q) ? q.ask - (prim ? 0.04 : 0.02) : null;
        const spreadOk = !isBreakout || (a.yes.ask + a.no.ask - 1 <= b.yes.ask + b.no.ask - 1 + 1e-12);
        if (limit != null && !quoteProblem(check) && spreadOk && check.ask <= limit + 1e-12) {
          variants[key].push({
            t, s: 305, side, q,
            five: book[310]?.[side] ?? null,
            ten: book[315]?.[side] ?? null,
            limit, up: l.up, settled: l.settled
          });
        }
      }
    }
  }

  // V3: Multi-checkpoint breakout + 2c discount
  for (const s of GRID) {
    const b = book[s], a = book[s + 5];
    if (!b || !a || path[s - 30] == null || path[s] == null) continue;
    const pk = pathOk(path, 30, s, 0.8);
    if (!pk.ok) continue;
    if (Math.abs(path[s - 30] - 5000) > 300 || Math.abs(path[s] - 5000) < 800) continue;
    const side = path[s] > 5000 ? 'yes' : 'no';
    const move = (side === 'yes' ? 1 : -1) * Math.log(solPx(t + s + 5) / solPx(t + s - 10));
    if (!Number.isFinite(move) || move < -0.0002) continue;
    if (a.spread > b.spread + 1e-12) continue;
    const q = b[side], check = a[side];
    if (quoteProblem(q) || quoteProblem(check)) continue;
    const limit = q.ask - 0.02;
    if (check.ask > limit + 1e-12) continue;
    variants.V3_multi_breakout_2c.push({
      t, s: s + 5, side, q,
      five: book[s + 10]?.[side] ?? null,
      ten: book[s + 15]?.[side] ?? null,
      limit, up: l.up, settled: l.settled
    });
    break;
  }

  // V4: Multi-checkpoint recross + 4c discount
  for (const s of GRID) {
    const b = book[s], a = book[s + 5];
    if (!b || !a) continue;
    const prim = recrossSignal(t, solPx, s, 0.0003);
    if (!prim) continue;
    const q = b[prim.side], check = a[prim.side];
    if (quoteProblem(q) || quoteProblem(check)) continue;
    const limit = q.ask - 0.04;
    if (check.ask > limit + 1e-12) continue;
    variants.V4_multi_recross_4c.push({
      t, s: s + 5, side: prim.side, q,
      five: book[s + 10]?.[prim.side] ?? null,
      ten: book[s + 15]?.[prim.side] ?? null,
      limit, up: l.up, settled: l.settled
    });
    break;
  }

  // V5 & V6: BTC -> SOL cross-asset lead (discount vs market)
  for (const [key, needDisc] of [['V5_btc_lead_sol_disc', true], ['V6_btc_lead_sol_mkt', false]]) {
    for (const s of GRID) {
      const b = book[s];
      if (!b || b.spread > 0.06 || b.mid < 0.42 || b.mid > 0.58) continue;
      const rBtc = Math.log(btcPx(t + s) / btcPx(t + s - 60));
      if (!Number.isFinite(rBtc) || Math.abs(rBtc) < 0.0012) continue;
      const dir = rBtc > 0 ? 1 : -1;
      const rSol15 = dir * Math.log(solPx(t + s) / solPx(t + s - 15));
      if (!Number.isFinite(rSol15) || rSol15 < -0.0003) continue;
      const side = dir > 0 ? 'yes' : 'no';
      const q = b[side];
      if (quoteProblem(q)) continue;
      if (needDisc) {
        const a = book[s + 5], check = a?.[side];
        if (quoteProblem(check)) continue;
        const limit = q.ask - 0.02;
        if (check.ask > limit + 1e-12) continue;
        variants[key].push({
          t, s: s + 5, side, q,
          five: book[s + 10]?.[side] ?? null,
          ten: book[s + 15]?.[side] ?? null,
          limit, up: l.up, settled: l.settled
        });
      } else {
        variants[key].push({
          t, s, side, q,
          five: book[s + 5]?.[side] ?? null,
          ten: book[s + 10]?.[side] ?? null,
          up: l.up, settled: l.settled
        });
      }
      break;
    }
  }

  // V7 & V8: SOL stale-quote fair-value gap
  let kEst = 0;
  for (let k = -60; k < 0; k++) kEst += solPx(t + k) / 60;
  if (Number.isFinite(kEst) && kEst > 0) {
    for (const [key, minEdge] of [['V7_sol_fv_gap_5c', 0.05], ['V8_sol_fv_gap_8c', 0.08]]) {
      for (const s of GRID) {
        const b = book[s];
        if (!b || b.spread > 0.06) continue;
        const sig = sigma1m(solPx, t + s);
        if (!Number.isFinite(sig) || sig <= 0) continue;
        const z = Math.log(solPx(t + s) / kEst) / (sig * Math.sqrt((900 - s) / 60));
        const pYes = normCdf(z);
        const yProb = (quoteProblem(b.yes, 0) || quoteProblem(b.yes, 0.01)) ? -1 : pYes - worst(b.yes.ask, 0.01);
        const nProb = (quoteProblem(b.no, 0) || quoteProblem(b.no, 0.01)) ? -1 : (1 - pYes) - worst(b.no.ask, 0.01);
        const bestEdge = Math.max(yProb, nProb);
        if (bestEdge < minEdge) continue;
        const side = yProb >= nProb ? 'yes' : 'no';
        const q = b[side];
        variants[key].push({
          t, s, side, q,
          five: book[s + 5]?.[side] ?? null,
          ten: book[s + 10]?.[side] ?? null,
          up: l.up, settled: l.settled
        });
        break;
      }
    }
  }
}

const results = {};
for (const [name, rows] of Object.entries(variants)) {
  const isDisc = rows.length > 0 && rows[0].limit != null;
  const exclude = isDisc ? r => {
    const exec = null; // handled via separate replay opts below
    return false;
  } : null;
  const mkOpts = (delay, extra = 0) => isDisc
    ? { delay, extra, exclude: r => (delay === 5 ? r.five : r.ten)?.ask > r.limit + 1e-12 }
    : { delay, extra };
  const base = replay(rows, START, END, mkOpts(5, 0));
  const stress = replay(rows, START, END, mkOpts(5, 0.01));
  const slow = replay(rows, START, END, mkOpts(10, 0));
  const full = isDisc
    ? replay(
        rows.filter(r => r.ten && r.ten.ask <= r.limit + 1e-12).map(r => ({ ...r, ten: { ...r.ten, ask: r.limit } })),
        START, END, { delay: 10 }
      )
    : null;
  const minT = name.startsWith('V1') || name.startsWith('V2') ? 10 : 15;
  const pass = base.trades >= minT && base.mean > 0 && stress.mean > 0 && slow.mean > 0 && base.ex5 > 0 && !base.blocks.funding && !stress.blocks.funding && !slow.blocks.funding;
  results[name] = { signals: rows.length, base, stress, slow, full, pass };
  console.log(
    name.padEnd(22),
    `sig=${String(rows.length).padStart(3)} tr=${String(base.trades).padStart(3)} wr=${base.trades ? (base.wins/base.trades*100).toFixed(1) : '0.0'}%`,
    `base=${base.mean.toFixed(3)} (+1c=${stress.mean.toFixed(3)}, 10s=${slow.mean.toFixed(3)})`,
    `ex5=${base.ex5.toFixed(3)} dd=${base.drawdown.toFixed(2)} t=${stress.t.toFixed(2)}`,
    pass ? '-> ADVANCE' : '-> fail'
  );
}

writeFileSync('research/ideas/sol15/stage1-results.json', serialize({
  prereg: 'research/ideas/sol15/PREREG.md',
  totalWindows, labeledWindows, quoteWindows,
  results
}));
