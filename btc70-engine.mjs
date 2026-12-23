// Bitcoin calls at 70 cents or less, made the moment a price changes. Pure maths: no network, wallet or order code.
// The page's older 70 cent calls look once a second. This looks at every Binance trade and every change of World's price. So that each look means exactly what it meant when
// the model was taught and tested, time runs from World's newest price: "second 0" is the moment that price was true, and every older price is taken whole seconds before it.
import {CAP, LOW, ndtri} from './cap70-engine.mjs';
export const SNAP = 50;                                 // World's own record shows the price about this many ms into each second
export const USES = ['BTC', 'ETH', 'SOL', 'XRP'];         // Bitcoin, and the three coins whose moves are read beside it
const RING = 2048, RAW = 4096, NEAR = 30, HELPERS = USES.slice(1), LAG = [1, 2, 3, 5, 8, 13, 21, 34, 60], TH = 0.46769879911450823, SEEN = 0.6433454053929170, AHEAD = 0.06, ALIVE = 0.02, SLOTS = 32768;
const f32 = Math.fround, clip = (x, a, b) => x < a ? a : x > b ? b : x, fin = Number.isFinite, at15 = t => ((t % SLOTS) + SLOTS) % SLOTS;
export const CLUES = ['ask', 'spread', 'left', 'frac', 'zb', 'zb300', 'zb10800', 'zw', 'gap', 'gap12', 'gap30', 'gap60', 'now12', 'now30', 'r1', 'r2', 'r3', 'r5', 'r8', 'r13', 'r21', 'r34', 'r60', 'dzb1', 'dzb2', 'dzb3', 'dzb5', 'dzb10',
  'dzw1', 'dzw2', 'dzw3', 'dzw5', 'dzw10', 'dzw20', 'age', 'moves20', 'v60_300', 'v300_3h', 'sig', 'oth1', 'oth3', 'oth5', 'oth10', 'oth30', 'tod', 'wkend', 'horizon', 'askmin5', 'askmin15', 'zc', 'gapc', 'bdev', 'lead1', 'lead2', 'lead3',
  'lead5', 'leadc2', 'ask_lead2', 'zs', 'zcs', 'gaps', 'gapcs', 'nows12', 'nows30', 'ds3', 'ds5', 'ds8', 'ds13', 'leads1', 'leads2', 'leads3', 'leadcs2', 'ask_leads2', 'oths', 'zs900', 'zs3600', 'v900_300', 'v3600_300', 'off_low', 'off_high'];
// The normal distribution, good to about 1e-15 (Cody's error function).
export function ndtr(x) {
  const z = Math.abs(x) / Math.SQRT2; let e;
  if (z < 0.46875) { const y = z * z; e = 1 - z * ((((0.185777706184603153 * y + 3.16112374387056560) * y + 113.864154151050156) * y + 377.485237685302021) * y + 3209.37758913846947) / ((((y + 23.6012909523441209) * y + 244.024637934444173) * y + 1282.61652607737228) * y + 2844.23683343917062); }
  else if (z < 4) e = Math.exp(-z * z) * ((((((((2.15311535474403846e-8 * z + 0.564188496988670089) * z + 8.88314979438837594) * z + 66.1191906371416295) * z + 298.635138197400131) * z + 881.952221241769090) * z + 1712.04761263407058) * z + 2051.07837782607147) * z + 1230.33935479799725) /
    ((((((((z + 15.7449261107098347) * z + 117.693950891312499) * z + 537.181101862009858) * z + 1621.38957456669019) * z + 3290.79923573345963) * z + 4362.61909014324716) * z + 3439.36767414372164) * z + 1230.33935480374942);
  else { const y = 1 / (z * z); e = Math.exp(-z * z) / z * (0.564189583547756287 - y * (((((0.0163153871373020978 * y + 0.305326634961232344) * y + 0.360344899949804439) * y + 0.125781726111229246) * y + 0.0160837851487422766) * y + 0.000658749161529837803) / (((((y + 2.56852019228982242) * y + 1.87295284992346725) * y + 0.527905102951428412) * y + 0.0605183413124413191) * y + 0.00233520497626869185)); }
  return x > 0 ? 1 - e / 2 : e / 2;
}
// One coin's trades: the last price before any moment, exact for the newest three seconds and to a tenth of a second for the 200 before.
export class Fine {
  constructor() { this.end = new Float64Array(RING); this.now = -1; this.from = Infinity; this.tt = new Float64Array(RAW); this.tp = new Float64Array(RAW); this.tn = 0; this.last = NaN; }
  trade(ms, price) {
    if (!(price > 0)) return; const p = f32(price), b = Math.floor(ms / 100); if (b < this.now - 5) return;
    if (this.now < 0) this.from = b; else if (b - this.now > RING) this.from = b; else for (let j = this.now + 1; j < b; j++) this.end[j % RING] = this.last;
    if (b >= this.now) { this.now = b; this.end[b % RING] = p; } const i = this.tn++ % RAW; this.tt[i] = ms; this.tp[i] = p; this.last = p;
  }
  // The last price before x (ms). tape: the coin's closed seconds, for moments before the first trade seen.
  at(x, tape) {
    const b = Math.floor(x / 100); if (this.now >= 0 && b >= this.from) {
      if (b > this.now) return this.last;
      if (x - b * 100 > 0 && b >= this.now - NEAR) for (let k = this.tn - 1, e = Math.max(0, this.tn - RAW); k >= e; k--) { const i = k % RAW; if (this.tt[i] < b * 100) break; if (this.tt[i] < x) return this.tp[i]; }
      const c = x - b * 100 >= 50 && b < this.now - NEAR ? b : b - 1; if (c >= this.from && this.now - c < RING) return this.end[c % RING];
    }
    const t = Math.floor(x / 1000) - 1; return tape.has(t) ? tape.px[at15(t)] : NaN;
  }
}
// One market's prices on World as they changed: [moment it was true (ms), up ask, down ask], not a number when the two sides do not agree.
export class Shown {
  constructor(H, open) { this.H = H; this.open = open; this.off = H - Math.min(H, 900); this.at = []; this.up = []; this.dn = []; this.key = ''; }
  add(ms, yb, ya, nb, na) {
    const g = x => typeof x === 'number' && x > 0 && x < 1 ? f32(x) : NaN, a = g(yb), b = g(ya), c = g(nb), d = g(na), ok = f32(b + d) >= f32(0.998) && f32(Math.abs(f32(b - f32(1 - c)))) <= f32(0.01) && f32(Math.abs(f32(d - f32(1 - a)))) <= f32(0.01), u = ok ? b : NaN, v = ok ? d : NaN, n = this.at.length;
    if (n && ms < this.at[n - 1]) return; if (n && Object.is(this.up[n - 1], u) && Object.is(this.dn[n - 1], v)) return; this.at.push(ms); this.up.push(u); this.dn.push(v);
    if (n > 6000) { this.at.splice(0, 2000); this.up.splice(0, 2000); this.dn.splice(0, 2000); }
  }
  // Prices from World's own record, [ms, up bid, up ask, down bid, down ask], for the time before the first one heard.
  before(rows) { const g = new Shown(this.H, this.open), first = this.at[0] ?? Infinity; for (const r of rows) if (r[0] < first) g.add(...r); this.at = [...g.at, ...this.at]; this.up = [...g.up, ...this.up]; this.dn = [...g.dn, ...this.dn]; }
  // Prices at x, x - 1 s, ... back to n seconds, not a number before the first one known.
  rows(x, n) { const U = new Float64Array(n + 1).fill(NaN), D = new Float64Array(n + 1).fill(NaN); let i = this.at.length - 1; for (let j = 0; j <= n; j++) { const y = x - 1000 * j; while (i >= 0 && this.at[i] > y) i--; if (i < 0) break; U[j] = this.up[i]; D[j] = this.dn[i]; } return {U, D}; }
}
// One look. tapes: closed seconds by coin (cap70-engine Tape). fine: trades by coin (Fine). shown: the market's prices. x: the moment World's newest price was true (ms).
// d: tenths of a second between "second 0" and Binance's newest trade. Returns null when there is nothing to read.
export function look(tapes, fine, shown, x, d, model = null) {
  const {H, open, off} = shown, w0 = x - SNAP, s = w0 / 1000 - open, k = Math.floor(s + 1e-9) - off, tp = tapes.BTC, fb = fine.BTC; if (s < Math.max(10, off + 1) || s >= H - 4) return null;
  const whole = Math.floor(w0 / 1000 + 1e-9), i = Math.min(whole - 1, tp.last); if (whole - 1 - i > 2) return null; for (const c of ['BTC', ...HELPERS]) if (!tapes[c].has(i) || tapes[c].span(i) < 10806) return null; if (!tp.has(open - 61)) return null;
  const n61 = Math.min(61, k), {U, D} = shown.rows(x, Math.max(n61, 0) + 3), top = Math.min(U.length - 1, k), held = (A, j) => { for (let q = 0; q <= 3; q++) { if (j + q > top) return NaN; if (!Number.isNaN(A[j + q])) return A[j + q]; } return NaN; };
  const HU = [], HD = [], MID = []; for (let j = 0; j <= Math.min(61, top); j++) { HU.push(held(U, j)); HD.push(held(D, j)); MID.push(f32((HU[j] + 1 - HD[j]) / 2)); } const hu = j => j < HU.length ? HU[j] : NaN, hd = j => j < HD.length ? HD[j] : NaN, mid = j => j < MID.length ? MID[j] : NaN;
  const wz = []; const ZW = j => { if (j > k) return NaN; return wz[j] ??= Number.isNaN(mid(j)) ? NaN : f32(ndtri(clip(mid(j), 0.003, 0.997))); }, anchor = tp.mean(open), va = (n, j = 0) => tp.var(i - j, n), mixOf = j => Math.max(.5 * va(300, j) + .3 * va(1800, j) + .2 * va(10800, j), 1e-12);
  const px = j => fb.at(w0 - 1000 * j, tp), now = fb.at(w0 + 100 * d, tp);
  // Scaled distance to the starting price j seconds before second 0. Inside the last minute part of the settlement average is already known.
  const zAt = (j, v, noise, shift, cur) => { const e = s - j, late = e >= H - 60, r = H - e; let M = cur; if (late) { const y = w0 / 1000 - j, q = Math.min(Math.floor(y + 1e-9) - 1, tp.last), a = open + H - 61; M = ((q >= a ? tp.sum[at15(q)] - tp.sum[at15(a)] : 0) + Math.max(0, y - 1 - Math.max(q, a)) * px(j) + r * cur) / 60; } const w = late ? (r / 60) ** 2 * v * r / 3 : v * (H - 40 - e), den = Math.sqrt(w + noise * noise); return {z: (Math.log(M / anchor) + shift) / den, den}; };
  const zz = [], Z = j => { if (j > k) return NaN; return zz[j] ??= f32(clip(f32(zAt(j, mixOf(j), .6e-4, 0, px(j)).z), -5, 5)); }, gap = j => f32(Z(j) - ZW(j));
  const roll = (a, b) => { let sum = 0, n = 0; for (let j = b; j <= Math.min(a, k); j++) { const g = gap(j); if (!Number.isNaN(g)) { sum += g; n++; } } return k >= b && n >= (a - b + 1) / 3 ? f32(sum / Math.max(n, 1)) : NaN; };
  const z = Z(0), w = ZW(0), ua = hu(0), da = hd(0); if (!fin(z)) return null; const g12 = roll(12, 3), v = mixOf(0), b0 = tp.marks.get(open), D0 = b0 === undefined ? NaN : .8 * (tp.usual(whole - 10) - b0), shift = fin(D0) ? D0 : 0;
  const zs = f32(clip(zAt(0, v, .6e-4, 0, now).z, -5, 5)), zcs = f32(clip(zAt(0, v, 1e-4, shift, now).z, -5, 5)), zc12 = Number.isNaN(g12) ? zs : f32(zs - g12), out = [];
  for (const g of [1, -1]) { const ask = g > 0 ? U[0] : D[0]; if (ask <= f32(CAP) && ask >= f32(LOW) && (g * zs >= TH || g * zc12 >= TH || g * zcs >= TH)) out.push({g, ask}); } if (!out.length || b0 === undefined) return null;
  let hi = -Infinity, lo = Infinity; for (let j = 0; j <= 60 && j <= k; j += 2) { const m = mid(j); if (!Number.isNaN(m)) { if (m > hi) hi = m; if (m < lo) lo = m; } } const travel = hi >= lo ? f32(hi - lo) : NaN; if (!(travel >= f32(ALIVE))) return null;
  const same = j => j < k && Object.is(hu(j), hu(j + 1)) && Object.is(hd(j), hd(j + 1)); let age = 0; { let j = 0; const ends = shown.at; let q = ends.length - 1; while (q >= 0 && ends[q] > x) q--; if (q >= 0) { const long = 61; while (j < Math.min(k, long) && same(j)) j++; if (j >= long) j = Math.min(k, Math.max(long, Math.floor((x - ends[q]) / 1000))); } age = j; }
  let moves = NaN; if (k >= 20) { moves = 0; for (let j = 0; j < 20; j++) if (!same(j)) moves++; }
  const g30 = roll(30, 4), g60 = roll(60, 10), sg = Math.max(f32(Math.sqrt(v)), 2e-6), v60 = va(60), v300 = va(300), v3 = va(10800), v3s = Math.max(v300, 1e-12), z3 = f32(clip(f32(zAt(0, Math.max(v300, 1e-12), .6e-4, 0, px(0)).z), -5, 5)), z4 = f32(clip(f32(zAt(0, Math.max(v3, 1e-12), .6e-4, 0, px(0)).z), -5, 5)), raw = zAt(0, v, 1e-4, shift, px(0)), zc = clip(f32(raw.z), -5, 5), dc = f32(shift / raw.den);
  const ln = Math.log, l0 = ln(px(0)), O = HELPERS.map(c => { const t = tapes[c], f = fine[c], so = Math.sqrt(Math.max(.5 * t.var(i, 300) + .5 * t.var(i, 1800), 4e-12)), a = ln(f.at(w0, t)); return {r: n => (a - ln(f.at(w0 - 1000 * n, t))) / (so * Math.sqrt(n)), s: (ln(f.at(w0 + 100 * d, t)) - ln(f.at(w0 + 100 * (d - 5), t))) / (so * Math.sqrt(.5))}; }), oth = n => O.reduce((a, o) => a + o.r(n), 0) / O.length, othS = O.reduce((a, o) => a + o.s, 0) / O.length, othN = [1, 3, 5, 10, 30].map(oth), rN = LAG.map(n => (l0 - ln(px(n))) / (sg * Math.sqrt(n)));
  const x0 = ln(now), back = Array.from({length: 14}, (_, n) => n ? ln(fb.at(w0 + 100 * (d - n), tp)) : x0), low = Math.min(...back), high = Math.max(...back), sq = Math.sqrt(Math.max(v, 4e-12)), zWin = n => clip(zAt(0, Math.max(va(n), 1e-12), 1e-4, shift, now).z, -5, 5), z9 = zWin(900), z36 = zWin(3600), v9 = va(900), v36 = va(3600), T = w0 / 1000;
  const sides = [];
  for (const {g, ask} of out) {
    const opp = g > 0 ? da : ua, lead = n => f32(g * (w + z - Z(n))), l2 = g * (w + z - Z(2)), ls = n => g * (w + zs - Z(n)), above = (x0 - low) / sq, below = (high - x0) / sq; let am5 = Infinity, am15 = Infinity; for (let j = 0; j <= 15; j++) { const y = g > 0 ? hu(j) : hd(j); if (!Number.isNaN(y)) { if (j <= 5 && y < am5) am5 = y; if (y < am15) am15 = y; } }
    const views = [g * zs, g * zcs, ls(1), ls(2), ls(3), .5 * (ls(2) + g * zcs), g * (zs - g12)]; let best = -9; for (const y of views) if (y > best) best = y; if (!(best >= SEEN) || !(ndtr(best) - ask >= AHEAD)) continue;
    const c = Float32Array.from([ask, ask + opp - 1, H - s, s / H, g * z, g * z3, g * z4, g * w, g * gap(0), g * g12, g * g30, g * g60, g * (z - g12), g * (z - g30), ...rN.map(y => g * y), ...[1, 2, 3, 5, 10].map(n => g * (z - Z(n))), ...[1, 2, 3, 5, 10, 20].map(n => g * (w - ZW(n))),
      age, moves, Math.sqrt(v60 / Math.max(v300, 1e-14)), Math.sqrt(v300 / Math.max(v3, 1e-14)), ln(sg), ...othN.map(y => g * y), (T % 86400) / 86400, (Math.floor(T / 86400) + 3) % 7 >= 5 ? 1 : 0, H === 300 ? 0 : H === 900 ? 1 : 2, am5, am15, g * zc, g * (zc - w), g * dc, lead(1), l2, lead(3), lead(5), .5 * (l2 + g * zc), l2 - ndtri(clip(ask, .01, .99)),
      g * zs, g * zcs, g * (zs - w), g * (zcs - w), g * (zs - g12), g * (zs - g30), ...[3, 5, 8, 13].map(n => g * (x0 - back[n]) / (sg * Math.sqrt(n / 10))), ls(1), ls(2), ls(3), .5 * (ls(2) + g * zcs), ls(2) - ndtri(clip(ask, .01, .99)), g * othS, g * z9, g * z36, Math.sqrt(v9 / v3s), Math.sqrt(v36 / v3s), g > 0 ? above : below, g > 0 ? below : above]);
    sides.push({side: g > 0 ? 'UP' : 'DOWN', g, ask, c, ...(model ? model(c, d, H) : {})});
  }
  return sides.length ? {s, k, travel, sides, shift, now, v} : null;
}
// The model: a few sets of small decision trees, averaged. Each says what World's own price for the side will be 3 to 7 seconds later. That price is a far steadier thing to
// learn from than one win or loss, and it is the chance used for the calls. File: one header line, then every node: split, value (8 bytes each), clue, left, right (2 each), missing goes left (1).
export function openBtc(buf) {
  const cut = buf.indexOf(10), h = JSON.parse(buf.subarray(0, cut).toString()), n = h.nodes, b = buf.subarray(cut + 1), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (h.v !== 3 || h.kind !== 'btc70' || b.length !== n * 23 || h.clues.join() !== [...CLUES, 'tenth'].join() || !h.sets?.length || !(h.pace?.start > .5)) throw Error('Bitcoin model file is not readable');
  const T = new Float64Array(n), V = new Float64Array(n), F = new Int16Array(n), A = new Uint16Array(n), B = new Uint16Array(n), M = new Uint8Array(n), x = new Float32Array(CLUES.length + 1);
  for (let k = 0; k < n; k++) { T[k] = dv.getFloat64(8 * k, true); V[k] = dv.getFloat64(8 * (n + k), true); F[k] = dv.getInt16(16 * n + 2 * k, true); A[k] = dv.getUint16(18 * n + 2 * k, true); B[k] = dv.getUint16(20 * n + 2 * k, true); M[k] = dv.getUint8(22 * n + k); }
  // clues: the 80 numbers from look(). d: how many tenths of a second Binance is ahead of World's price.
  function score(clues, d) {
    x.set(clues); x[CLUES.length] = d; let sum = 0;
    for (const {base, roots} of h.sets) { let raw = base; for (const r of roots) { let i = r; while (F[i] >= 0) { const v = x[F[i]]; i = r + ((Number.isNaN(v) ? M[i] : v <= T[i]) ? A[i] : B[i]); } raw += V[i]; } sum += f32(clip(raw, .02, .985)); }
    return {p: f32(sum / h.sets.length)};
  }
  return {score, head: h, pace: h.pace};
}
