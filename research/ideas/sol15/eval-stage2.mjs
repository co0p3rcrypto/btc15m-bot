import { readFileSync, writeFileSync } from 'node:fs';
import { loadBook } from '../../books/archive.mjs';
import { WEEK, quoteProblem, replay, serialize, sum } from '../../books/ledger.mjs';

const SOL_START = 1785542400;
const SOL_END = 1797292800;
const END = 1797235200;
const START = END - 19 * WEEK;

function solSeries() {
  const b = readFileSync('research/data/sol1s-close.f32');
  const px = new Float32Array(b.buffer, b.byteOffset, b.length / 4);
  if (px.length !== SOL_END - SOL_START) throw Error('SOL data size');
  return t => (t >= SOL_START && t < SOL_END ? px[t - SOL_START] : NaN);
}

function pathOk(path, sFrom, sTo, minRatio) {
  let count = 0, gap = 0, maxGap = 0;
  for (let s = sFrom; s <= sTo; s++) {
    if (path[s] == null) maxGap = Math.max(maxGap, ++gap);
    else { count++; gap = 0; }
  }
  return count >= Math.floor((sTo - sFrom + 1) * minRatio) && maxGap <= 10;
}

const solPx = solSeries();
const allLabels = JSON.parse(readFileSync('research/data/sol15-all-outcomes.json', 'utf8'));
const GRID = [180, 240, 300, 360, 420, 480, 540];

function collectBreakouts(offsets) {
  const rows = [];
  let windows = 0, labeled = 0, withQuotes = 0;
  for (let h = START; h < END; h += 3600) {
    for (const off of offsets) {
      const t = h + off;
      windows++;
      const l = allLabels[t];
      if (!l || typeof l.up !== 'boolean' || !Number.isSafeInteger(l.settled) || l.settled < t + 960) continue;
      labeled++;
      const raw = loadBook('WXSOL15M', t, 30, 580);
      const book = new Array(30).concat(raw);
      const path = new Array(610).fill(null);
      let has = false;
      for (let s = 30; s < 610; s++) {
        if (book[s]) {
          has = true;
          if (book[s].spread <= 0.06) path[s] = Math.round(book[s].mid * 10000);
        }
      }
      if (!has) continue;
      withQuotes++;
      for (const s of GRID) {
        const b = book[s], a = book[s + 5];
        if (!b || !a || path[s - 30] == null || path[s] == null) continue;
        if (!pathOk(path, 30, s, 0.8)) continue;
        if (Math.abs(path[s - 30] - 5000) > 300 || Math.abs(path[s] - 5000) < 800) continue;
        const side = path[s] > 5000 ? 'yes' : 'no';
        const move = (side === 'yes' ? 1 : -1) * Math.log(solPx(t + s + 5) / solPx(t + s - 10));
        if (!Number.isFinite(move) || move < -0.0002) continue;
        if (a.spread > b.spread + 1e-12) continue;
        const q = b[side], check = a[side];
        if (quoteProblem(q) || quoteProblem(check)) continue;
        const limit = q.ask - 0.02;
        if (check.ask > limit + 1e-12) continue;
        rows.push({
          t, s: s + 5, side, q,
          five: book[s + 10]?.[side] ?? null,
          ten: book[s + 15]?.[side] ?? null,
          limit, up: l.up, settled: l.settled
        });
        break;
      }
    }
  }
  return { windows, labeled, withQuotes, rows };
}

function exactSignP(xs) {
  const n = xs.length;
  if (!n || n > 24) return null;
  const obs = sum(xs);
  let ext = 0;
  const total = 1 << n;
  for (let m = 0; m < total; m++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += (m & (1 << i)) ? xs[i] : -xs[i];
    if (s >= obs - 1e-10) ext++;
  }
  return ext / total;
}

function evalSet(rows) {
  const mkOpts = (delay, extra = 0, log = null) => ({
    delay, extra, log,
    exclude: r => (delay === 5 ? r.five : r.ten)?.ask > r.limit + 1e-12
  });
  const baseLog = [];
  const base = replay(rows, START, END, mkOpts(5, 0, baseLog));
  const stress = replay(rows, START, END, mkOpts(5, 0.01));
  const slow = replay(rows, START, END, mkOpts(10, 0));
  const full = replay(
    rows.filter(r => r.ten && r.ten.ask <= r.limit + 1e-12).map(r => ({ ...r, ten: { ...r.ten, ask: r.limit } })),
    START, END, { delay: 10 }
  );
  const signP19 = exactSignP(stress.weekly);
  const pass = base.trades >= 45 && base.mean > 0 && stress.mean > 0 && slow.mean > 0 &&
    base.ex5 > 0 && stress.t > 2.0 && signP19 != null && signP19 <= 0.05 / 8 &&
    !base.blocks.funding && !stress.blocks.funding && !slow.blocks.funding;
  return { signals: rows.length, base, stress: { ...stress, signP: signP19 }, slow, full, pass, baseLog };
}

const s2 = collectBreakouts([0, 900, 1800]);
const s2Eval = evalSet(s2.rows);
const all = collectBreakouts([0, 900, 1800, 2700]);
const allEval = evalSet(all.rows);

// Check correlation with frozen BTC15M over the overlapping 19 weeks
const btcLog = JSON.parse(readFileSync('research/data/frozen-log.json', 'utf8'));
const btcW = new Array(19).fill(0);
for (const r of btcLog) {
  if (r.t >= START && r.t < END) btcW[Math.floor((r.t - START) / WEEK)] += r.profit;
}
const solW = allEval.base.weekly;
const mB = sum(btcW) / 19, mS = sum(solW) / 19;
let num = 0, dB = 0, dS = 0;
for (let i = 0; i < 19; i++) {
  num += (btcW[i] - mB) * (solW[i] - mS);
  dB += (btcW[i] - mB) ** 2;
  dS += (solW[i] - mS) ** 2;
}
const weeklyCorr = dB > 0 && dS > 0 ? num / Math.sqrt(dB * dS) : null;

console.log('Stage 2 (untouched 75%):', {
  windows: s2.windows, withQuotes: s2.withQuotes, signals: s2.rows.length,
  trades: s2Eval.base.trades, wins: s2Eval.base.wins,
  wr: s2Eval.base.trades ? (s2Eval.base.wins / s2Eval.base.trades * 100).toFixed(1) + '%' : 'n/a',
  baseMean: s2Eval.base.mean, stressMean: s2Eval.stress.mean, slowMean: s2Eval.slow.mean,
  fullMean: s2Eval.full.mean, ex5: s2Eval.base.ex5, dd: s2Eval.base.drawdown,
  stressT: s2Eval.stress.t, signP: s2Eval.stress.signP, pass: s2Eval.pass
});
console.log('Full 19-week SOL15M:', {
  trades: allEval.base.trades, wins: allEval.base.wins, net: allEval.base.net,
  mean: allEval.base.mean, stressMean: allEval.stress.mean, slowMean: allEval.slow.mean,
  fullMean: allEval.full.mean, dd: allEval.base.drawdown, weeklyCorr
});

writeFileSync('research/ideas/sol15/stage2-results.json', serialize({
  prereg: 'research/ideas/sol15/PREREG.md',
  stage2Coverage: { windows: s2.windows, labeled: s2.labeled, withQuotes: s2.withQuotes },
  stage2: { ...s2Eval, baseLog: undefined },
  full19w: { ...allEval, baseLog: undefined },
  weeklyCorrWithFrozenBtc: weeklyCorr
}));
