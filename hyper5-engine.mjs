// Hyper5 engine: live or replayed one-second closes in, one confident direction per market out.
// Pure maths. No network, wallet or order code. Mirrors feat.py exactly.
export const GRID = {from: 30, to: 600, step: 5}, WINDOW = 900;
export const CUTS = {strict: 0.92, main: 0.85, max: 0.80};
const FLOOR = 7e-6, NSEC = 4096, NMIN = 12288, WEEK_MIN = 7 * 1440 + 1;
const sig = v => Math.max(FLOOR, Math.sqrt(Math.max(v, 0)));

export function createModel(json) {
  const n = json.trees.reduce((s, t) => s + t.length, 0), roots = [], F = new Int32Array(n), T = new Float64Array(n), L = new Int32Array(n), R = new Int32Array(n), V = new Float64Array(n);
  let k = 0;
  for (const tree of json.trees) {
    const base = k; roots.push(base);
    for (const [f, thr, l, r, leaf, v] of tree) { F[k] = leaf ? -1 : f; T[k] = thr; L[k] = base + l; R[k] = base + r; V[k] = v; k++; }
  }
  return {
    features: json.features,
    score(x) { let raw = json.intercept; for (const r of roots) { let i = r; while (F[i] >= 0) i = x[F[i]] <= T[i] ? L[i] : R[i]; raw += V[i]; } return 1 / (1 + Math.exp(-raw)); },
  };
}

// One coin's price history: about 68 minutes of seconds and 8.5 days of minute closes.
export class Tape {
  constructor() { this.st = new Float64Array(NSEC).fill(-1); this.lp = new Float64Array(NSEC); this.px = new Float64Array(NSEC); this.mt = new Float64Array(NMIN).fill(-1); this.ml = new Float64Array(NMIN); this.last = -1; this.ctx = null; }
  second(t, close) {
    if (!(close > 0) || !Number.isInteger(t)) return false;
    const i = t % NSEC; if (this.st[i] > t) return false;
    this.st[i] = t; this.px[i] = close; this.lp[i] = Math.log(close); if (t > this.last) this.last = t;
    if (t % 60 === 59) this.minute((t + 1) / 60, close);
    return true;
  }
  minute(k, close) { const i = k % NMIN; if (close > 0 && this.mt[i] <= k) { this.mt[i] = k; this.ml[i] = Math.log(close); } }   // k = boundary (end of the minute)
  has(t) { return this.st[((t % NSEC) + NSEC) % NSEC] === t; }
  missing(from, to) { const out = []; for (let t = from; t <= to; t++) if (!this.has(t)) out.push(t); return out; }
  // Everything known at the open. Null until the full history is present.
  context(t) {
    if (this.ctx?.t === t) return this.ctx;
    const k = t / 60, M = j => { const i = j % NMIN; return this.mt[i] === j ? this.ml[i] : NaN; };
    let a = 0; for (let j = t - 60; j < t; j++) { if (!this.has(j)) return null; a += this.px[j % NSEC]; }
    const sum = (end, n) => { let s = 0; for (let j = end - n + 1; j <= end; j++) { const d = M(j) - M(j - 1); s += d * d; } return s; };
    const v30 = sum(k, 30) / 1800, v3 = sum(k, 180) / 10800, v24 = sum(k, 1440) / 86400; let slot = 0;
    for (let d = 1; d <= 7; d++) slot += sum(k - 1440 * d + 15, 15) / 900;
    const c = {t, anchor: a / 60, sb: sig((v30 + v3) / 2), s30: sig(v30), s3: sig(v3), s24: sig(v24), slot: sig(slot / 7), pre15: M(k) - M(k - 15), pre60: M(k) - M(k - 60),
      tod: (t % 86400) / 86400, wk: (Math.floor(t / 86400) + 3) % 7 >= 5 ? 1 : 0};
    if (![v30, v3, v24, slot, c.pre15, c.pre60].every(Number.isFinite)) return null;
    return this.ctx = c;
  }
  // State s seconds after the open, from closes up to second t+s-1. Null if any second is missing.
  read(t, s, model) {
    const c = this.context(t); if (!c) return null;
    const i = t + s - 1, st = this.st, lp = this.lp, m = x => x % NSEC;
    for (let j = i - 904; j <= i; j++) if (st[m(j)] !== j) return null;
    let v60 = 0, v300 = 0, v900 = 0, jump = 0;
    for (let u = i; u > i - 900; u--) { const d = lp[m(u)] - lp[m(u - 5)], q = d * d; v900 += q; if (u > i - 300) { v300 += q; const z = Math.abs(d); if (z > jump) jump = z; } if (u > i - 60) v60 += q; }
    let cur = 0; for (let j = i - 4; j <= i; j++) cur += this.px[m(j)]; cur /= 5;
    const mv = Math.log(cur / c.anchor), g = Math.sign(mv); if (!g) return {side: 0, p: 0.5, price: this.px[m(i)], anchor: c.anchor};
    const la = Math.log(c.anchor); let hi = -Infinity, lo = Infinity, on = 0;
    for (let j = t; j <= i; j++) { const d = Math.log(this.px[m(j)] / c.anchor); if (d > hi) hi = d; if (d < lo) lo = d; if (g > 0 ? d > 0 : d < 0) on++; }
    const am = Math.abs(mv), left = Math.sqrt(860 - s), s5 = sig(v300 / 1500), s15 = sig(v900 / 4500), s1 = sig(v60 / 300), sb = c.sb, L = lp[m(i)], rs = sb * Math.sqrt(s);
    const ret = n => g * (L - lp[m(i - n)]) / (sb * Math.sqrt(n)), best = g > 0 ? hi : -lo, worst = g > 0 ? -lo : hi;
    const x = Float32Array.of(s, am / (sb * left), am / (s5 * left), am / (s15 * left), c.s30 / c.s3, c.s3 / c.s24, s5 / c.s30, s1 / s5, c.slot / c.s24,
      g * (L - Math.log(cur)) / sb, ret(10), ret(30), ret(60), ret(180), g * c.pre15 / (sb * 30), g * c.pre60 / (sb * 60), jump / (s5 * Math.sqrt(5)), on / s, Math.max(best, 0) / rs, Math.max(worst, 0) / rs, c.tod, c.wk);
    return {side: g, p: model.score(x), price: this.px[m(i)], anchor: c.anchor, x};
  }
}
// First 5-second check at or above the cut-off. Never revised.
export function createCaller(cut) {
  let open = -1, call = null;
  return (t, s, r) => {
    if (t !== open) { open = t; call = null; }
    if (call || !r || !r.side || s < GRID.from || s > GRID.to || s % GRID.step || Math.fround(r.p) < Math.fround(cut)) return null;
    return call = {t, s, side: r.side > 0 ? 'UP' : 'DOWN', p: r.p, price: r.price, anchor: r.anchor};
  };
}
// What a share really costs at World's displayed ask. World keeps 11% x (1 - ask) of the stake inside the fill price
// (measured 22 Dec 2026 on 7,492 public purchases made while the ask was steady).
export const FEE = 0.11, payPrice = ask => ask / (1 - FEE * (1 - ask));
// Highest displayed ask at which a call this confident still breaks even after that fee.
export const breakEvenAsk = p => Math.max(0, (1 - FEE) * p / (1 - FEE * p));
export const warmMinutes = WEEK_MIN;
