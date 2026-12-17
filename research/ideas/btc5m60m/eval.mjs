import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { loadBook, priceSeries, readData } from '../../books/archive.mjs';
import { SPLIT, END, WEEK, quoteProblem, serialize, signP, stats, sum, worst } from '../../books/ledger.mjs';

const DAY = 86400, INITIAL = 23500000, RESERVE = 1010000, UNIT = 1000000;
const DESIGN_START = SPLIT - 9 * WEEK; // 1783931400 (2026-07-13 08:30 UTC)

function replayContract(rows, start, end, { stepSec, maxFillRel, minSettleRel, limit = 5, delay = 5, extra = 0, exclude = null } = {}) {
  const weeks = (end - start) / WEEK;
  const pnl = Array(weeks).fill(0), counts = pnl.slice(), profits = [];
  const blocks = { daily: 0, funding: 0, side: 0 }, refused = { noQuote: 0, depth: 0, price: 0, drift: 0, late: 0, scenario: 0 };
  const pending = [], losses = new Map();
  let cash = INITIAL, peak = cash, low = cash, minFree = cash, maxDD = 0;
  let previous = -Infinity, wins = 0, signals = 0, spent = 0;

  function settle(until) {
    while (pending.length && pending[0].at <= until) {
      const { at, i, r, price } = pending.shift();
      const day = Math.floor(at / DAY), correct = (r.side === 'yes') === r.up;
      const profit = (correct ? Math.floor(UNIT / price) : 0) - RESERVE;
      const win = profit > 0;
      if (profit < 0) losses.set(day, (losses.get(day) || 0) - profit);
      cash += profit; peak = Math.max(peak, cash); low = Math.min(low, cash); maxDD = Math.max(maxDD, peak - cash);
      profits.push(profit / UNIT); pnl[i] += profit; counts[i]++; wins += Number(win);
    }
  }

  for (const r of rows) {
    const { t, s, side, q } = r;
    if (t < start || t >= end) continue;
    if (!Number.isSafeInteger(t) || t % stepSec || t <= previous || !Number.isInteger(s) || s < 0 ||
        !['yes', 'no'].includes(side) || quoteProblem(q)) throw Error('Bad or duplicate entry intent');
    previous = t;
    if (typeof r.up !== 'boolean' || !Number.isSafeInteger(r.settled) || r.settled < t + minSettleRel) throw Error('Missing settled');
    signals++;
    const decision = t + s + 1, filledAt = decision + delay;
    if (filledAt > t + maxFillRel) { refused.late++; continue; }
    settle(decision);
    const reserved = (pending.length + 1) * RESERVE;
    if (cash < reserved) { blocks.funding++; continue; }
    if ((losses.get(Math.floor(decision / DAY)) || 0) + reserved > limit * UNIT) { blocks.daily++; continue; }
    const execution = delay === 5 ? r.five : r.ten;
    const issue = quoteProblem(execution, extra);
    if (issue) { refused[issue]++; continue; }
    if (execution.ask > q.ask * 1.03 + 1e-12) { refused.drift++; continue; }
    if (exclude?.(r)) { refused.scenario++; continue; }
    const price = worst(execution.ask, extra);
    spent += price;
    pending.push({ at: r.settled, i: Math.floor((t - start) / WEEK), r, price });
    pending.sort((a, b) => a.at - b.at);
    minFree = Math.min(minFree, cash - pending.length * RESERVE);
  }
  settle(Infinity);
  const trades = profits.length;
  if (trades + sum(Object.values(blocks)) + sum(Object.values(refused)) !== signals || cash - INITIAL !== sum(pnl) || minFree < 0) {
    throw Error('Accounting mismatch');
  }
  return {
    ...stats(pnl.map(x => x / UNIT), counts, profits),
    signals, refused, blocks, trades, wins, losses: trades - wins,
    drawdown: maxDD / UNIT, low: low / UNIT, availableLow: minFree / UNIT,
    averagePrice: trades ? spent / trades : null, endingCash: cash / UNIT
  };
}

function normCdf(x) {
  const a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741, a4 = -1.453152027, a5 = 1.061405429, p = 0.3275911;
  const sign = x < 0 ? -1 : 1, z = Math.abs(x) / Math.SQRT2, t = 1 / (1 + p * z);
  const y = 1 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-z * z);
  return 0.5 * (1 + sign * y);
}

function sigma1m(px, ts) {
  const rets = [];
  for (let k = 0; k < 30; k++) {
    const r = Math.log(px(ts - 60 * k) / px(ts - 60 * (k + 1)));
    if (!Number.isFinite(r)) return NaN;
    rets.push(r);
  }
  const m = sum(rets) / rets.length;
  return Math.sqrt(sum(rets.map(x => (x - m) ** 2)) / (rets.length - 1));
}

function recrossSignal(t, px, sFrom, sTo, deadband) {
  let opening = 0;
  for (let s = -60; s < 0; s++) opening += px(t + s) / 60;
  if (!Number.isFinite(opening) || opening <= 0) return null;
  let side = 0, changes = 0, last = -1;
  for (let s = sFrom; s <= sTo; s++) {
    const r = Math.log(px(t + s) / opening);
    if (!Number.isFinite(r)) return null;
    const next = r > deadband ? 1 : r < -deadband ? -1 : 0;
    if (next && next !== side) {
      if (side) changes++;
      side = next;
      last = s;
    }
  }
  if (changes < 3 || last < sTo - 30) return null;
  return { side: side > 0 ? 'no' : 'yes' };
}

function pathOk(path, sFrom, sTo) {
  let count = 0, gap = 0, maxGap = 0;
  for (let s = sFrom; s <= sTo; s++) {
    if (path[s] == null) maxGap = Math.max(maxGap, ++gap);
    else { count++; gap = 0; }
  }
  return count >= Math.floor((sTo - sFrom + 1) * 0.8) && maxGap <= 10;
}

const px = priceSeries();
const box = readData('world-box.json');

// --- WXBTC60M ---
const v60 = { H60_breakout_2c: [], H60_recross_4c: [], H60_fv_gap_5c: [], H60_fv_gap_8c: [] };
const GRID60 = [2760, 2820, 2880, 2940, 3000, 3060, 3120, 3180, 3240];

for (const ts of Object.keys(box.WXBTC60M).map(Number).sort((a, b) => a - b)) {
  if (ts < DESIGN_START || ts >= END) continue;
  const m = box.WXBTC60M[ts];
  if (!m || typeof m.up !== 'boolean') continue;
  if (!existsSync('research/data/history/WXBTC60M/' + ts + '.json.gz')) continue;
  const raw = loadBook('WXBTC60M', ts, 2690, 910);
  const book = new Array(2690).concat(raw);
  const path = new Array(3600).fill(null);
  for (let s = 2690; s < 3600; s++) if (book[s] && book[s].spread <= 0.06) path[s] = Math.round(book[s].mid * 10000);
  const settled = ts + 3660;

  // H60_breakout_2c
  for (const s of GRID60) {
    const b = book[s], a = book[s + 5];
    if (!b || !a || path[s - 30] == null || path[s] == null || !pathOk(path, 2700, s)) continue;
    if (Math.abs(path[s - 30] - 5000) > 300 || Math.abs(path[s] - 5000) < 800) continue;
    const side = path[s] > 5000 ? 'yes' : 'no';
    const move = (side === 'yes' ? 1 : -1) * Math.log(px(ts + s + 5) / px(ts + s - 10));
    if (!Number.isFinite(move) || move < -0.0001 || a.spread > b.spread + 1e-12) continue;
    const q = b[side], check = a[side];
    if (quoteProblem(q) || quoteProblem(check) || check.ask > q.ask - 0.02 + 1e-12) continue;
    v60.H60_breakout_2c.push({ t: ts, s: s + 5, side, q, five: book[s + 10]?.[side] ?? null, ten: book[s + 15]?.[side] ?? null, limit: q.ask - 0.02, up: m.up, settled });
    break;
  }

  // H60_recross_4c
  for (const s of GRID60) {
    const b = book[s], a = book[s + 5];
    if (!b || !a) continue;
    const prim = recrossSignal(ts, px, s - 300, s, 0.00015);
    if (!prim) continue;
    const q = b[prim.side], check = a[prim.side];
    if (quoteProblem(q) || quoteProblem(check) || check.ask > q.ask - 0.04 + 1e-12) continue;
    v60.H60_recross_4c.push({ t: ts, s: s + 5, side: prim.side, q, five: book[s + 10]?.[prim.side] ?? null, ten: book[s + 15]?.[prim.side] ?? null, limit: q.ask - 0.04, up: m.up, settled });
    break;
  }

  // H60_fv_gap
  let kEst = 0;
  for (let k = -60; k < 0; k++) kEst += px(ts + k) / 60;
  if (Number.isFinite(kEst) && kEst > 0) {
    for (const [key, minE] of [['H60_fv_gap_5c', 0.05], ['H60_fv_gap_8c', 0.08]]) {
      for (const s of GRID60) {
        const b = book[s];
        if (!b || b.spread > 0.06) continue;
        const sig = sigma1m(px, ts + s);
        if (!Number.isFinite(sig) || sig <= 0) continue;
        const pYes = normCdf(Math.log(px(ts + s) / kEst) / (sig * Math.sqrt((3600 - s) / 60)));
        const yE = (quoteProblem(b.yes, 0) || quoteProblem(b.yes, 0.01)) ? -1 : pYes - worst(b.yes.ask, 0.01);
        const nE = (quoteProblem(b.no, 0) || quoteProblem(b.no, 0.01)) ? -1 : (1 - pYes) - worst(b.no.ask, 0.01);
        if (Math.max(yE, nE) < minE) continue;
        const side = yE >= nE ? 'yes' : 'no';
        v60[key].push({ t: ts, s, side, q: b[side], five: book[s + 5]?.[side] ?? null, ten: book[s + 10]?.[side] ?? null, up: m.up, settled });
        break;
      }
    }
  }
}

// --- WXBTC5M ---
const v5 = { M5_breakout_2c: [], M5_breakout_1c: [], M5_recross_4c: [], M5_recross_2c: [], M5_fv_gap_4c: [], M5_spot_lag_mom: [] };
const GRID5 = [60, 90, 120, 150, 180, 210];

for (const ts of Object.keys(box.WXBTC5M).map(Number).sort((a, b) => a - b)) {
  if (ts < DESIGN_START || ts >= END) continue;
  const m = box.WXBTC5M[ts];
  if (!m || typeof m.up !== 'boolean') continue;
  if (!existsSync('research/data/history/WXBTC5M/' + ts + '.json.gz')) continue;
  const book = loadBook('WXBTC5M', ts, 0, 300);
  const path = new Array(300).fill(null);
  for (let s = 0; s < 300; s++) if (book[s] && book[s].spread <= 0.04) path[s] = Math.round(book[s].mid * 10000);
  const settled = ts + 360;

  for (const [key, disc] of [['M5_breakout_2c', 0.02], ['M5_breakout_1c', 0.01]]) {
    for (const s of GRID5) {
      const b = book[s], a = book[s + 5];
      if (!b || !a || path[s - 30] == null || path[s] == null || !pathOk(path, 0, s)) continue;
      if (Math.abs(path[s - 30] - 5000) > 300 || Math.abs(path[s] - 5000) < 800) continue;
      const side = path[s] > 5000 ? 'yes' : 'no';
      const move = (side === 'yes' ? 1 : -1) * Math.log(px(ts + s + 5) / px(ts + s - 10));
      if (!Number.isFinite(move) || move < -0.0001 || a.spread > b.spread + 1e-12) continue;
      const q = b[side], check = a[side];
      if (quoteProblem(q) || quoteProblem(check) || check.ask > q.ask - disc + 1e-12) continue;
      v5[key].push({ t: ts, s: s + 5, side, q, five: book[s + 10]?.[side] ?? null, ten: book[s + 15]?.[side] ?? null, limit: q.ask - disc, up: m.up, settled });
      break;
    }
  }

  for (const [key, disc] of [['M5_recross_4c', 0.04], ['M5_recross_2c', 0.02]]) {
    for (const s of [90, 120, 150, 180, 210]) {
      const b = book[s], a = book[s + 5];
      if (!b || !a) continue;
      const prim = recrossSignal(ts, px, 1, s, 0.00015);
      if (!prim) continue;
      const q = b[prim.side], check = a[prim.side];
      if (quoteProblem(q) || quoteProblem(check) || check.ask > q.ask - disc + 1e-12) continue;
      v5[key].push({ t: ts, s: s + 5, side: prim.side, q, five: book[s + 10]?.[prim.side] ?? null, ten: book[s + 15]?.[prim.side] ?? null, limit: q.ask - disc, up: m.up, settled });
      break;
    }
  }

  let kEst = 0;
  for (let k = -60; k < 0; k++) kEst += px(ts + k) / 60;
  if (Number.isFinite(kEst) && kEst > 0) {
    for (const s of GRID5) {
      const b = book[s];
      if (!b || b.spread > 0.04) continue;
      const sig = sigma1m(px, ts + s);
      if (!Number.isFinite(sig) || sig <= 0) continue;
      const pYes = normCdf(Math.log(px(ts + s) / kEst) / (sig * Math.sqrt((300 - s) / 60)));
      const yE = (quoteProblem(b.yes, 0) || quoteProblem(b.yes, 0.01)) ? -1 : pYes - worst(b.yes.ask, 0.01);
      const nE = (quoteProblem(b.no, 0) || quoteProblem(b.no, 0.01)) ? -1 : (1 - pYes) - worst(b.no.ask, 0.01);
      if (Math.max(yE, nE) < 0.04) continue;
      const side = yE >= nE ? 'yes' : 'no';
      v5.M5_fv_gap_4c.push({ t: ts, s, side, q: b[side], five: book[s + 5]?.[side] ?? null, ten: book[s + 10]?.[side] ?? null, up: m.up, settled });
      break;
    }
  }

  for (const s of GRID5) {
    const b = book[s];
    if (!b || b.spread > 0.04 || b.mid < 0.42 || b.mid > 0.58) continue;
    const r15 = Math.log(px(ts + s) / px(ts + s - 15));
    if (!Number.isFinite(r15) || Math.abs(r15) < 0.0008) continue;
    const side = r15 > 0 ? 'yes' : 'no';
    if (quoteProblem(b[side])) continue;
    v5.M5_spot_lag_mom.push({ t: ts, s, side, q: b[side], five: book[s + 5]?.[side] ?? null, ten: book[s + 10]?.[side] ?? null, up: m.up, settled });
    break;
  }
}

const out = { design: {}, later: {} };
function evalBlock(dict, stepSec, maxFillRel, minSettleRel) {
  for (const [name, rows] of Object.entries(dict)) {
    const isDisc = rows.length > 0 && rows[0].limit != null;
    const mk = (delay, extra = 0) => ({
      stepSec, maxFillRel, minSettleRel, delay, extra,
      exclude: isDisc ? r => (delay === 5 ? r.five : r.ten)?.ask > r.limit + 1e-12 : null
    });
    const dBase = replayContract(rows, DESIGN_START, SPLIT, mk(5, 0));
    const dStress = replayContract(rows, DESIGN_START, SPLIT, mk(5, 0.01));
    const lBase = replayContract(rows, SPLIT, END, mk(5, 0));
    const lStress = replayContract(rows, SPLIT, END, mk(5, 0.01));
    const lSlow = replayContract(rows, SPLIT, END, mk(10, 0));
    const dPass = dBase.trades >= 40 && dBase.mean > 0 && dStress.mean > 0 && dBase.ex5 > 0;
    const lPass = dPass && lBase.trades >= 60 && lBase.mean > 0 && lStress.mean > 0 && lSlow.mean > 0 &&
      lBase.ex5 > 0 && lStress.t > 2.4 && lStress.signP != null && lStress.signP <= 0.005 &&
      !lBase.blocks.funding && !lStress.blocks.funding && !lSlow.blocks.funding;
    out.design[name] = { base: dBase, stress: dStress, pass: dPass };
    out.later[name] = { base: lBase, stress: lStress, slow: lSlow, pass: lPass };
    console.log(
      name.padEnd(18),
      `DES n=${String(dBase.trades).padStart(3)} m=${dBase.mean.toFixed(2)} +1c=${dStress.mean.toFixed(2)} ex5=${dBase.ex5.toFixed(2)} (${dPass ? 'OK' : 'no'})`,
      `| LAT n=${String(lBase.trades).padStart(3)} wr=${lBase.trades ? (lBase.wins/lBase.trades*100).toFixed(1) : '0.0'}%`,
      `m=${lBase.mean.toFixed(2)} +1c=${lStress.mean.toFixed(2)} 10s=${lSlow.mean.toFixed(2)} t=${lStress.t.toFixed(2)} p=${lStress.signP?.toFixed(4)} dd=${lBase.drawdown.toFixed(2)}`,
      lPass ? '-> PASS' : '-> fail'
    );
  }
}

evalBlock(v60, 3600, 3300, 3660);
evalBlock(v5, 300, 295, 360);
writeFileSync('research/ideas/btc5m60m/results.json', serialize(out));
