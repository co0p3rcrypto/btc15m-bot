// Cap70 engine: Binance prices, World's displayed prices and World's official starting prices in; the chance that a side on
// sale at 70 cents or less wins, out. Pure maths: no network, wallet or order code. Mirrors research/cap70 (base.py, feats.py,
// feats3.py, feats6.py, feats7.py) exactly. A reading at second s uses World's price for second s, which can be read about 0.4 s
// into it, and Binance trades up to 0.3 s into it, which have arrived by then.
export const COINS = ['BTC', 'ETH', 'SOL', 'XRP', 'HYPE'], LENGTHS = [300, 900, 3600], CAP = 0.70, LOW = 0.20;
export const FEATURES = ['ask', 'spread', 'left', 'frac', 'zb', 'zb300', 'zb10800', 'zw', 'gap', 'gap12', 'gap30', 'gap60', 'now12', 'now30',
  'r1', 'r2', 'r3', 'r5', 'r8', 'r13', 'r21', 'r34', 'r60', 'dzb1', 'dzb2', 'dzb3', 'dzb5', 'dzb10', 'dzw1', 'dzw2', 'dzw3', 'dzw5', 'dzw10', 'dzw20',
  'age', 'moves20', 'v60_300', 'v300_3h', 'sig', 'btc1', 'btc3', 'btc5', 'btc10', 'oth1', 'oth3', 'oth5', 'oth10', 'oth30', 'tod', 'wkend', 'coin', 'horizon', 'askmin5', 'askmin15',
  'zc', 'gapc', 'bdev', 'lead1', 'lead2', 'lead3', 'lead5', 'leadc2', 'ask_lead2',
  'zs', 'zcs', 'gaps', 'gapcs', 'nows12', 'nows30', 'ds3', 'ds5', 'ds8', 'ds13', 'leads1', 'leads2', 'leads3', 'leadcs2', 'ask_leads2', 'btcs', 'oths',
  'zs900', 'zs3600', 'v900_300', 'v3600_300', 'off_low', 'off_high'];
export const DEL = 3;                                   // tenths of a second of Binance trading used inside the second being read
const N = 32768, TICKS = 16384, MARKS = 512, LAG = [1, 2, 3, 5, 8, 13, 21, 34, 60], START = 10, END = 4, MARK = 300;
const TH = 0.46769879911450823;                         // inverse normal of 0.68: neither view likelier than that, no reading
const SLOW = 1 - 0.5 ** (1 / 18), STEP = 4e-4, ALIVE = 0.02;
const m = x => ((x % N) + N) % N, clip = (x, a, b) => x < a ? a : x > b ? b : x, fin = Number.isFinite;

// Inverse of the normal distribution (Wichura's AS241, about 16 digits).
export function ndtri(p) {
  if (!(p > 0 && p < 1)) return p === 0 ? -Infinity : p === 1 ? Infinity : NaN;
  const q = p - 0.5;
  if (Math.abs(q) <= 0.425) {
    const r = 0.180625 - q * q;
    return q * (((((((2509.0809287301226727 * r + 33430.575583588128105) * r + 67265.770927008700853) * r + 45921.953931549871457) * r + 13731.693765509461125) * r + 1971.5909503065514427) * r + 133.14166789178437745) * r + 3.387132872796366608) /
      (((((((5226.495278852545925 * r + 28729.085735721942674) * r + 39307.89580009271061) * r + 21213.794301586595867) * r + 5394.1960214247511077) * r + 687.1870074920579083) * r + 42.313330701600911252) * r + 1);
  }
  let r = Math.sqrt(-Math.log(q < 0 ? p : 1 - p)), v;
  if (r <= 5) {
    r -= 1.6;
    v = (((((((7.7454501427834140764e-4 * r + 0.0227238449892691845833) * r + 0.24178072517745061177) * r + 1.27045825245236838258) * r + 3.64784832476320460504) * r + 5.7694972214606914055) * r + 4.6303378461565452959) * r + 1.42343711074968357734) /
      (((((((1.05075007164441684324e-9 * r + 5.475938084995344946e-4) * r + 0.0151986665636164571966) * r + 0.14810397642748007459) * r + 0.68976733498510000455) * r + 1.6763848301838038494) * r + 2.05319162663775882187) * r + 1);
  } else {
    r -= 5;
    v = (((((((2.01033439929228813265e-7 * r + 2.71155556874348757815e-5) * r + 0.0012426609473880784381) * r + 0.026532189526576123093) * r + 0.29656057182850489123) * r + 1.7848265399172913358) * r + 5.4637849111641143699) * r + 6.6579046435011037772) /
      (((((((2.04426310338993978564e-15 * r + 1.4215117583164458887e-7) * r + 1.8463183175100546818e-5) * r + 7.868691311456132591e-4) * r + 0.0148753612908506148525) * r + 0.13692988092273580531) * r + 0.59983220655588793769) * r + 1);
  }
  return q < 0 ? -v : v;
}

// One coin's Binance closes, about nine hours of seconds, with running sums so any average or variance is one subtraction.
export class Tape {
  constructor() { this.t = new Float64Array(N).fill(-1); this.px = new Float64Array(N); this.lp = new Float64Array(N); this.sum = new Float64Array(N); this.sq = new Float64Array(N); this.first = null; this.last = -1; this.marks = new Map(); this.slow = new Map(); this.tt = new Float64Array(TICKS); this.tp = new Float64Array(TICKS); this.tn = 0; }
  // Seconds must arrive in order with no gaps; anything else is refused so a hole can never pass unnoticed.
  second(t, close) {
    const c = Math.fround(close); if (!(c > 0) || !Number.isInteger(t)) return false;
    if (this.first === null) this.first = t; else if (t !== this.last + 1) return false;
    const i = m(t), p = m(t - 1), lp = Math.log(c), d = t - this.first >= 5 ? lp - this.lp[m(t - 5)] : 0;
    this.t[i] = t; this.px[i] = c; this.lp[i] = lp; this.sum[i] = (t > this.first ? this.sum[p] : 0) + c; this.sq[i] = (t > this.first ? this.sq[p] : 0) + d * d; this.last = t; return true;
  }
  // One trade, at its exchange time in milliseconds. Only the last few seconds are ever looked at.
  trade(ms, price) { if (!(price > 0)) return; const i = this.tn++ % TICKS; this.tt[i] = ms; this.tp[i] = Math.fround(price); }
  // Price q tenths of a second after second s (q may be negative): the last trade before that moment, or the last close if the second had none yet.
  tenth(s, q) {
    const b = s + Math.floor(q / 10), from = b * 1000, to = from + (((q % 10) + 10) % 10) * 100;
    for (let k = this.tn - 1, e = Math.max(0, this.tn - TICKS); k >= e; k--) { const i = k % TICKS, t = this.tt[i]; if (t < from) break; if (t < to) return this.tp[i]; }
    return this.has(b - 1) ? this.px[m(b - 1)] : NaN;
  }
  has(t) { return this.t[m(t)] === t; }
  span(t) { return this.first === null ? 0 : Math.min(t - this.first + 1, N - 1); }       // seconds of history up to t
  var(t, n) { return (this.sq[m(t)] - this.sq[m(t - n)]) / (5 * n); }                       // per second, from 5-second returns over the last n seconds to t
  mean(end, n = 60) { return (this.sum[m(end - 1)] - this.sum[m(end - 1 - n)]) / n; }       // closes end-n .. end-1
  // World's official price at a 5-minute mark. Marks must be given in time order for the slow average.
  mark(t, official) {
    if (!(official > 0) || t % MARK || this.marks.has(t) || !this.has(t - 1) || !this.has(t - 61)) return false;
    const b = Math.log(official / this.mean(t)); if (!fin(b) || Math.abs(b) > 0.01) return false;
    let s = null; for (let k = 1; k <= 12 && s === null; k++) s = this.slow.get(t - k * MARK) ?? null;
    this.marks.set(t, b); this.slow.set(t, s === null ? b : s + SLOW * (clip(b, s - STEP, s + STEP) - s));
    if (this.marks.size > MARKS) { const k = this.marks.keys().next().value; this.marks.delete(k); this.slow.delete(k); }
    return true;
  }
  usual(t) { const j = Math.floor(t / MARK) * MARK; for (let k = 0; k <= 12; k++) { const s = this.slow.get(j - k * MARK); if (s !== undefined) return s; } return NaN; }
}

// Scaled distance to the starting price, s seconds after the open, for one volatility mix.
function zAt(tape, open, H, s, mix, noise, shift = 0, cur = tape.px[m(open + s - 1)], win = 0) {
  const i = open + s - 1, a = tape.mean(open); let v = 0; const n = [300, 1800, 10800];
  if (win) v = tape.var(i, win); else for (let k = 0; k < 3; k++) if (mix[k]) v += mix[k] * tape.var(i, n[k]); v = Math.max(v, 1e-12);
  const late = s >= H - 60, r = H - s, M = late ? (tape.sum[m(i)] - tape.sum[m(open + H - 61)] + r * cur) / 60 : cur, w = late ? (r / 60) ** 2 * v * r / 3 : v * (H - 40 - s), den = Math.sqrt(w + noise * noise);
  return {z: (Math.log(M / a) + shift) / den, den, v};
}
const MIX = [0.5, 0.3, 0.2], FAST = [1, 0, 0], SLOWV = [0, 0, 1];

// One World market: its displayed prices by second. set() takes the four prices of one second, as numbers or null.
export class Market {
  constructor(coin, H, open) { this.coin = coin; this.H = H; this.open = open; this.off = H - Math.min(H, 900); this.L = Math.min(H, 900); for (const k of ['up', 'dn', 'z']) this[k] = new Float64Array(this.L).fill(NaN); this.zAsOf = new Int32Array(this.L).fill(-1); this.seen = -1; }
  set(t, yb, ya, nb, na) {
    const k = t - this.open - this.off; if (!(k >= 0 && k < this.L)) return;
    const f = Math.fround, g = x => typeof x === 'number' && x > 0 && x < 1 ? f(x) : NaN, a = g(yb), b = g(ya), c = g(nb), d = g(na);
    const ok = f(b + d) >= f(0.998) && f(Math.abs(f(b - f(1 - c)))) <= f(0.01) && f(Math.abs(f(d - f(1 - a)))) <= f(0.01);
    this.up[k] = ok ? b : NaN; this.dn[k] = ok ? d : NaN; if (k > this.seen) this.seen = k;
  }
  held(x, k) { for (let j = 0; j <= 3; j++) { if (k - j < 0) return NaN; const v = x[k - j]; if (!Number.isNaN(v)) return v; } return NaN; }
  mid(k) { const a = this.held(this.up, k), b = this.held(this.dn, k); return Math.fround((a + 1 - b) / 2); }
  zw(k) { const v = this.mid(k); return Number.isNaN(v) ? NaN : Math.fround(ndtri(clip(v, 0.003, 0.997))); }
}

// Reads one market at one second for the side that is on sale at the cap. Returns null when there is nothing to read.
// d: how many tenths of that second have been traded. The calls on the page always read at DEL; the automatic buyer reads at any moment.
export function read(tapes, mk, s, model, d = DEL) {
  const {coin, H, open, off, L} = mk, k = s - off, t = open + s, i = t - 1, tp = tapes[coin];
  if (k < Math.max(START - off, 1) || k >= H - END - off || k >= L) return null;
  for (const c of COINS) if (c !== 'HYPE' || coin === 'HYPE') if (!tapes[c].has(i) || tapes[c].span(i) < 10806) return null;   // HYPE only matters for its own markets
  if (!tp.has(open - 61) && tp.span(i) < s + 62) return null;
  const f32 = Math.fround, zz = {}, Z = (j, mix = MIX) => { if (j < 0) return NaN; const key = mix === MIX ? j : j + (mix === FAST ? 1e4 : 2e4); if (key in zz) return zz[key]; return zz[key] = f32(clip(f32(zAt(tp, open, H, j + off, mix, 0.6e-4).z), -5, 5)); };
  const wz = {}, ZW = j => { if (j < 0) return NaN; return j in wz ? wz[j] : wz[j] = mk.zw(j); }, gap = j => f32(Z(j) - ZW(j));
  const roll = (a, b) => { let sum = 0, n = 0; for (let j = Math.max(k - a, 0); j <= k - b; j++) { const g = gap(j); if (!Number.isNaN(g)) { sum += g; n++; } } return k - b >= 0 && n >= (a - b + 1) / 3 ? f32(sum / Math.max(n, 1)) : NaN; };
  const z = Z(k), w = ZW(k), g12 = roll(12, 3), ua = mk.held(mk.up, k), da = mk.held(mk.dn, k), out = [];
  if (!fin(z)) return null;
  const b0 = tp.marks.get(open), D0 = b0 === undefined ? NaN : 0.8 * (tp.usual(t - 10) - b0), D = fin(D0) ? D0 : 0, now = tp.tenth(t, d);
  const zs = f32(clip(zAt(tp, open, H, s, MIX, 0.6e-4, 0, now).z, -5, 5)), zcs = f32(clip(zAt(tp, open, H, s, MIX, 1e-4, D, now).z, -5, 5)), zc12 = Number.isNaN(g12) ? zs : f32(zs - g12);
  for (const g of [1, -1]) {
    const ask = g > 0 ? ua : da, clean = g > 0 ? mk.up[k] : mk.dn[k];
    if (!(ask <= f32(CAP)) || !(ask >= f32(LOW)) || !(g * zs >= TH || g * zc12 >= TH || g * zcs >= TH) || Number.isNaN(clean)) continue;
    out.push({g, ask: clean});
  }
  if (!out.length) return null;
  if (b0 === undefined) return null;                    // World has not shown this market's starting price yet
  const g30 = roll(30, 4), g60 = roll(60, 10), z3 = Z(k, FAST), z4 = Z(k, SLOWV), own = zAt(tp, open, H, s, MIX, 0.6e-4), sg = Math.max(f32(Math.sqrt(own.v)), 2e-6);
  const zcRaw = zAt(tp, open, H, s, MIX, 1e-4, D), zc = clip(f32(zcRaw.z), -5, 5), dc = f32(D / zcRaw.den);
  const heldU = j => mk.held(mk.up, j), heldD = j => mk.held(mk.dn, j), same = j => j > 0 && Object.is(heldU(j), heldU(j - 1)) && Object.is(heldD(j), heldD(j - 1));
  let last = k; while (last > 0 && same(last)) last--; const age = k - last; let moves = NaN; if (k >= 20) { moves = 0; for (let j = k - 19; j <= k; j++) if (!same(j)) moves++; }
  let hi = -Infinity, lo = Infinity; for (let j = 0; j <= 60; j += 2) { if (k - j < 0) break; const v = mk.mid(k - j); if (!Number.isNaN(v)) { if (v > hi) hi = v; if (v < lo) lo = v; } }
  const travel = hi >= lo ? f32(hi - lo) : NaN, lp = tp.lp, R = {}, v60 = tp.var(i, 60), v300 = tp.var(i, 300), v3 = tp.var(i, 10800);
  for (const c of COINS) if (c !== coin && c !== 'HYPE') { const q = tapes[c], so = Math.sqrt(Math.max(0.5 * q.var(i, 300) + 0.5 * q.var(i, 1800), 4e-12)); R[c] = n => (q.lp[m(i)] - q.lp[m(i - n)]) / (so * Math.sqrt(n)); }
  const oth = n => { let a = 0, b = 0; for (const c in R) { a += R[c](n); b++; } return a / b; };
  // What happened inside the last second, in tenths: s+0.3 back to s-1.0.
  const ln = Math.log, x0 = ln(now), back = Array.from({length: 14}, (_, n) => ln(n ? tp.tenth(t, d - n) : now)), low = Math.min(...back), high = Math.max(...back), sq = Math.sqrt(Math.max(own.v, 4e-12)), v3s = Math.max(v300, 1e-12), v9 = tp.var(i, 900), v36 = tp.var(i, 3600);
  const RS = {}; for (const c in R) { const q = tapes[c], so = Math.sqrt(Math.max(0.5 * q.var(i, 300) + 0.5 * q.var(i, 1800), 4e-12)); RS[c] = (ln(q.tenth(t, d)) - ln(q.tenth(t, d - 5))) / (so * Math.sqrt(0.5)); }
  const others = Object.values(RS), othS = others.reduce((a, b) => a + b, 0) / others.length, zWin = n => clip(zAt(tp, open, H, s, MIX, 1e-4, D, now, n).z, -5, 5), z9 = zWin(900), z36 = zWin(3600);
  return {t, k, s, travel, alive: travel >= f32(ALIVE), sides: out.map(({g, ask}) => {
    const opp = g > 0 ? da : ua, lead = n => f32(g * (w + z - Z(k - n))), l2 = g * (w + z - Z(k - 2)), ls = n => g * (w + zs - Z(k - n)), above = (x0 - low) / sq, below = (high - x0) / sq; let am5 = Infinity, am15 = Infinity;
    for (let j = 0; j <= 15; j++) { const v = k - j >= 0 ? (g > 0 ? heldU(k - j) : heldD(k - j)) : NaN; if (!Number.isNaN(v)) { if (j <= 5 && v < am5) am5 = v; if (v < am15) am15 = v; } }
    const x = Float32Array.from([ask, ask + opp - 1, H - s, s / H, g * z, g * z3, g * z4, g * w, g * gap(k), g * g12, g * g30, g * g60, g * (z - g12), g * (z - g30),
      ...LAG.map(n => g * (lp[m(i)] - lp[m(i - n)]) / (sg * Math.sqrt(n))), ...[1, 2, 3, 5, 10].map(n => g * (z - Z(k - n))), ...[1, 2, 3, 5, 10, 20].map(n => g * (w - ZW(k - n))),
      age, moves, Math.sqrt(v60 / Math.max(v300, 1e-14)), Math.sqrt(v300 / Math.max(v3, 1e-14)), Math.log(sg), ...[1, 3, 5, 10].map(n => R.BTC ? g * R.BTC(n) : NaN), ...[1, 3, 5, 10, 30].map(n => g * oth(n)),
      (t % 86400) / 86400, (Math.floor(t / 86400) + 3) % 7 >= 5 ? 1 : 0, COINS.indexOf(coin), LENGTHS.indexOf(H), am5, am15,
      g * zc, g * (zc - w), g * dc, lead(1), l2, lead(3), lead(5), 0.5 * (l2 + g * zc), l2 - ndtri(clip(ask, 0.01, 0.99)),
      g * zs, g * zcs, g * (zs - w), g * (zcs - w), g * (zs - g12), g * (zs - g30), ...[3, 5, 8, 13].map(n => g * (x0 - back[n]) / (sg * Math.sqrt(n / 10))), ls(1), ls(2), ls(3), 0.5 * (ls(2) + g * zcs), ls(2) - ndtri(clip(ask, 0.01, 0.99)),
      'BTC' in RS ? g * RS.BTC : NaN, g * othS, g * z9, g * z36, Math.sqrt(v9 / v3s), Math.sqrt(v36 / v3s), g > 0 ? above : below, g > 0 ? below : above]);
    return {side: g > 0 ? 'UP' : 'DOWN', ask, x, p: model ? model.score(x) : null};
  })};
}

// The model. Two tree models read every clue. When the middle one says HOT or more, a second stage taught only on such moments reads them again, with
// the middle one's chance as one more clue. The chance is half the average of the first two and half the second stage.
// cuts: how sure it has to be before it calls, one number for each market length in seconds.
// File: one JSON header line, then for every node: threshold and value (float64), feature (int16, -1 for a leaf), left and right (uint16, within
// the tree), and whether an unknown value goes left (uint8).
export function openModel(buf) {
  const cut = buf.indexOf(10), h = JSON.parse(buf.subarray(0, cut).toString()), n = h.nodes, b = buf.subarray(cut + 1), dv = new DataView(b.buffer, b.byteOffset, b.byteLength), {small, middle, second} = h.models ?? {};
  if (h.v !== 2 || b.length !== n * 23 || h.features.join() !== FEATURES.join() || !small || !middle || !second || !LENGTHS.every(H => h.cuts?.[H] > 0.5 && h.cuts[H] < 1)) throw Error('Cap70 model file is not readable');
  const T = new Float64Array(n), V = new Float64Array(n), F = new Int16Array(n), A = new Int32Array(n), B = new Int32Array(n), U = new Uint8Array(n);
  for (let k = 0; k < n; k++) { T[k] = dv.getFloat64(8 * k, true); V[k] = dv.getFloat64(8 * (n + k), true); F[k] = dv.getInt16(16 * n + 2 * k, true); A[k] = dv.getUint16(18 * n + 2 * k, true); B[k] = dv.getUint16(20 * n + 2 * k, true); U[k] = dv.getUint8(22 * n + k); }
  const says = (m, x) => { let raw = m.base; for (const r of m.roots) { let i = r; while (F[i] >= 0) { const v = x[F[i]]; i = r + ((Number.isNaN(v) ? U[i] : v <= T[i]) ? A[i] : B[i]); } raw += V[i]; } return 1 / (1 + Math.exp(-raw)); };
  const score = x => { const a = says(small, x), m = Math.fround(says(middle, x)); if (m < h.hot) return (a + 3 * m) / 4; const y = new Float32Array(FEATURES.length + 1); y.set(x); y[FEATURES.length] = m; return ((a + m) / 2 + says(second, y)) / 2; };
  return {score, features: h.features, cuts: h.cuts, head: h};
}
// What a share really costs at World's displayed price, and the highest chance needed to break even there.
export const payPrice = ask => ask / (1 - 0.11 * (1 - ask));
