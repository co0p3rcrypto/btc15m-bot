import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {COINS, FEATURES, CAP, DEL, Tape, Market, read, openModel, payPrice, ndtri} from './cap70-engine.mjs';
import {createCap70, openCap70, openPast, tally, gone, askOf, worldQuote, glance} from './cap70.mjs';
import {tickerAt} from './world-quotes.mjs';
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, a + ' vs ' + b), OPEN = 1798000200, BASE = {BTC: 45000, ETH: 1500, SOL: 80, XRP: 1.2, HYPE: 25};
const cdf = z => { let s = z, t = z; for (let k = 1; k < 120; k++) { t *= z * z / (2 * k + 1); s += t; } return Math.max(0, Math.min(1, .5 + s * Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI))); };
const wobble = (c, t) => BASE[c] * (1 + 2e-5 * Math.sin(t * 1.7 + c.length) + 2e-5 * Math.sin(t / 3.1 + c.charCodeAt(0)));
const SURE = {cuts: {300: .82, 900: .82, 3600: .82}, score: x => cdf(x[FEATURES.indexOf('zs')])};                                 // a plain model for the pretend market: the fair chance itself

test('the inverse normal is right to many digits', () => { near(ndtri(.975), 1.959963984540054, 1e-12); near(ndtri(.5), 0); near(ndtri(.68), .46769879911450823, 1e-12); near(ndtri(1e-9), -5.997807015007686, 1e-9); });
test('the price tape refuses holes and gives the price at any tenth of a second', () => {
  const t = new Tape(); assert.ok(t.second(100, 10)); assert.ok(t.second(101, 11)); assert.equal(t.second(103, 12), false); assert.equal(t.second(101, 12), false); assert.equal(t.second(102, 0), false); assert.ok(t.second(102, 12));
  t.trade(103050, 13); t.trade(103299, 14); t.trade(103300, 15); t.trade(103950, 16);
  assert.equal(t.tenth(103, 0), 12, 'nothing traded yet: the last close'); assert.equal(t.tenth(103, 1), 13); assert.equal(t.tenth(103, 3), 14, 'a trade exactly on the mark is not known yet'); assert.equal(t.tenth(103, 4), 15); assert.equal(t.tenth(103, 9), 15);
  assert.equal(t.tenth(103, -3), 11, 'no trade seen in the second before: the close before that'); assert.equal(t.tenth(103, -10), 11); assert.ok(Number.isNaN(t.tenth(300, 3)));
});
test('World prices that disagree with themselves are treated as no price', () => {
  const m = new Market('BTC', 300, OPEN); m.set(OPEN + 5, .60, .62, .38, .40); near(m.up[5], .62, 1e-6); near(m.dn[5], .40, 1e-6);
  m.set(OPEN + 6, .60, .62, .30, .35); assert.ok(Number.isNaN(m.up[6]), 'up and down add to less than a dollar'); near(m.held(m.up, 6), .62, 1e-6); assert.ok(Number.isNaN(m.held(m.up, 9)), 'a price is held for 3 seconds at most');
  m.set(OPEN + 7, null, .62, .38, .40); assert.ok(Number.isNaN(m.up[7])); m.set(OPEN + 299, .60, .62, .38, .40); m.set(OPEN + 300, .60, .62, .38, .40); near(m.up[299], .62, 1e-6);
  const h = new Market('BTC', 3600, OPEN); assert.equal(h.off, 2700, 'one-hour markets are read in their last 15 minutes');
});

// A pretend Binance and World. The coin jumps at OPEN+at; World's price follows a second or so later.
function stage({coin = 'SOL', H = 300, jump = {at: 200, ms: 150, by: .0016}, ask = s => s < 201 ? .62 : .93, flat = false, model = SURE, real = () => .645, result = true, past = [], stream = true, idle, coins = COINS} = {}) {
  let now = (OPEN - 40) * 1000, seq = 0; const heap = [], less = (a, b) => a.ms - b.ms || a.n - b.n, swap = (i, j) => { [heap[i], heap[j]] = [heap[j], heap[i]]; };
  const at = (ms, f) => { let i = heap.push({ms, n: seq++, f}) - 1; for (let p; i && less(heap[i], heap[p = (i - 1) >> 1]) < 0; i = p) swap(i, p); };
  const pop = () => { const top = heap[0], end = heap.pop(); if (heap.length) { heap[0] = end; for (let i = 0, k; (k = 2 * i + 1) < heap.length; i = k) { if (k + 1 < heap.length && less(heap[k + 1], heap[k]) < 0) k++; if (less(heap[i], heap[k]) <= 0) break; swap(i, k); } } return top; };
  const wait = (ms, f) => at(now + ms, f); const log = [], asked = {prices: 0, quotes: []};
  const px = (c, ms) => wobble(c, Math.floor(ms / 1000)) * (c === coin && jump && ms >= (OPEN + jump.at) * 1000 + jump.ms ? 1 + jump.by : 1), later = f => new Promise((ok, no) => wait(60, () => { try { ok(f()); } catch (e) { no(e); } }));
  const about = Object.fromEntries(coins.flatMap(c => [300, 900, 3600].flatMap(h => [-1, 0, 1].map(k => { const o = Math.floor(OPEN / h) * h + k * h; return [tickerAt(`WX${c}${h / 60}M`, o * 1000).ticker, {c, h, o}]; }))));
  const svc = createCap70({model, past, coins, clock: () => now, wait, record: e => log.push(e), ...(idle ? {idle} : {}),
    klines: (c, a, b) => later(() => { const r = []; for (let t = a; t < b && t < now / 1000 - 1; t++) r.push([t, px(c, t * 1000 + 999)]); return r; }),
    starts: c => later(() => { const r = []; for (let t = Math.floor(now / 3e5) * 300 - 9000 * 3; t <= now / 1000 - 10; t += 300) r.push([t, BASE[c]]); return r; }),
    prices: (id, a, b) => later(() => { asked.prices++; const m = about[id], r = []; for (let t = Math.max(a, m.o); t <= Math.min(b, Math.floor((now - 300) / 1000), m.o + m.h - 1); t++) { const s = t - m.o, mine = m.c === coin && m.h === H, u = mine ? ask(s) + (flat ? 0 : .025 * (Math.floor(s / 20) % 2)) : .5 + .01 * (Math.floor(s / 20) % 2); r.push([t, u - .02, u, 1 - u, 1 - u + .02]); } return r; }),
    market: id => later(() => { const m = about[id]; return {start: now / 1000 > m.o + 3 ? BASE[m.c] : null, result: now / 1000 > m.o + m.h + 8 ? result : null}; }),
    quote: real && (async (id, side) => { asked.quotes.push([id, side, now]); await later(() => 0); return real(id, side); })});
  if (stream) for (const c of coins) svc.whole(c, now); svc.start();
  for (const c of coins) for (let t = OPEN - 40; t < OPEN + 700; t++) { at(t * 1000 + 1090, () => svc.second(c, t, px(c, t * 1000 + 999))); for (const q of [100, 250, 400, 800]) at(t * 1000 + q + 40, () => svc.trade(c, t * 1000 + q, px(c, t * 1000 + q))); }
  at(now + 1000, function f() { svc.tick(); wait(1000, f); }); at(now + 15000, function f() { svc.settle(); wait(15000, f); });
  return {svc, log, asked, calls: () => log.filter(e => e.e === 'call'), async run(to) { while (heap.length && heap[0].ms <= to * 1000) { const e = pop(); now = e.ms; e.f(); await new Promise(r => setImmediate(r)); } return this; }};
}

const END = OPEN + 330;
test('a jump inside a second is called in that second, once, at the price World shows, and settled on World\'s result', async () => {
  const g = await stage().run(END), [c, ...more] = g.calls(); assert.equal(more.length, 0); assert.deepEqual([c.coin, c.H, c.side, c.at, c.open], ['SOL', 300, 'UP', OPEN + 200, OPEN]); near(c.ask, .62, 1e-6); assert.ok(c.p >= .82); assert.ok(c.ms >= 390 && c.ms < 900, 'called ' + c.ms + ' ms into the second');
  assert.equal(g.asked.quotes[0][1], 'UP'); assert.ok(g.asked.quotes[0][2] - c.at * 1000 < 900, 'the real price is asked for at once'); assert.equal(g.asked.quotes.length, 2);
  const s = g.svc.snapshot(); assert.deepEqual([s.record.all.n, s.record.all.w, s.record.all.seen, s.record.all.had, s.record.all.hadW, s.open.length], [1, 1, 1, 1, 1, 0]); near(s.record.all.net, 1 - payPrice(askOf(.645))); assert.deepEqual([s.record.by.SOL.n, s.record.by.BTC.n, s.record.len[300].n, s.record.len[900].n, s.record.day.made], [1, 0, 1, 0, 1]);
  assert.deepEqual(g.log.map(e => e.e).sort(), ['after', 'call', 'quote', 'quote', 'result']);
});
test('an open call shows World\'s price now', async () => { const g = await stage().run(OPEN + 215), [c] = g.svc.snapshot().open; assert.equal(c.close, OPEN + 300); near(c.nowAsk, .93, 1e-6); near(c.ask, .62, 1e-6); assert.equal(c.gone, false); });
test('nothing is called over 70 cents, on a frozen price, before the market is 10 seconds old, or without an unbroken stream of trades', async () => {
  const none = async (o, why) => assert.equal((await stage(o).run(OPEN + 260)).calls().length, 0, why);
  await Promise.all([none({ask: () => .715}, 'too dear'), none({flat: true}, 'World has not moved for a minute'), none({stream: false}, 'trades may be missing'), none({jump: null}, 'nothing happened'), none({jump: {at: 4, ms: 150, by: .0016}, ask: s => s < 8 ? .55 : .95}, 'too early')]);
});
test('when World\'s real price is already over the line the call still counts, but not as one that could be bought', async () => {
  const g = await stage({real: () => .81}).run(OPEN + 210), [c] = g.svc.snapshot().open; assert.equal(c.gone, true); await g.run(END); const {all, day} = g.svc.snapshot().record, r = g.svc.list().rows[0]; assert.deepEqual([all.n, all.w, all.seen, all.had, all.net, day.made], [1, 1, 1, 0, 0, 1]); assert.equal(r[8], true); near(r[7], askOf(.81), 1e-3); assert.equal(g.svc.list().n, 1);
});
test('if the real price cannot be asked, the price on show a second later decides whether the call could be bought', async () => {
  const g = await stage({real: () => { throw Error('HTTP 500'); }, result: false}).run(END), {all} = g.svc.snapshot().record; assert.deepEqual([all.n, all.w, all.seen, all.had], [1, 0, 1, 0]);
  const h = await stage({real: null, ask: s => s < 203 ? .62 : .93}).run(END), a = h.svc.snapshot().record.all; assert.deepEqual([a.n, a.w, a.seen, a.had, a.hadW], [1, 1, 1, 1, 1]); near(a.net, 1 - payPrice(.62), 1e-4);
});
test('the record is the same after a restart, and a called market is never called twice', async () => {
  const a = await stage().run(OPEN + 230), past = a.log.map(e => JSON.parse(JSON.stringify(e))), b = await stage({past, ask: () => .62}).run(END); assert.equal(b.calls().length, 0); assert.deepEqual([b.svc.snapshot().record.all.n, b.svc.snapshot().record.all.w], [1, 1]);
  const full = [...past, ...b.log], c = stage({past: full, jump: null}); assert.deepEqual(c.svc.snapshot().record.all, b.svc.snapshot().record.all); const again = stage({past: [...full, ...full, {e: 'call', id: 'x', coin: 'DOGE', H: 300, side: 'UP', ask: .5}, {e: 'result', id: 'y', up: true}, null, {}], jump: null}); assert.deepEqual(again.svc.snapshot().record.all, c.svc.snapshot().record.all);
});
test('counting: every call counts, and the ones that could be bought are counted apart', () => {
  const c = (won, ask, real, at1) => ({won, ask, real, ...(at1 === undefined ? {} : {after: [at1, null, null, null, null]})}), t = tally([c(true, .60, .62, .65), c(false, .70, .7194, .90), c(true, .5, .9, .5), c(true, .66, undefined, null), c(false, .6, undefined, .7), c(true, .6)]);
  assert.deepEqual([t.n, t.w, t.seen, t.had, t.hadW], [6, 4, 5, 3, 1]); near(t.net, 1 - payPrice(askOf(.62)) - payPrice(askOf(.7194)) - payPrice(.7)); assert.equal(gone({after: [null, .5, .5, .5, .5]}), true); assert.equal(gone({after: [.70, .9, .9, .9, .9]}), false); near(payPrice(.70), .7239, 1e-4); assert.equal(gone({after: [.7001, .5, .5, .5, .5]}), true); assert.equal(gone({real: .7194}), false); assert.equal(gone({real: .7239}), true); assert.equal(gone({real: .73}), true); assert.equal(gone({}), false);
});
test('a real quote is turned back into the price on World\'s page (seen on 22 December: 84, 88 and 90 cents)', () => { for (const [real, ask] of [[.8523, .84], [.8896, .88], [.9082, .90]]) near(askOf(real), ask, 3e-4); near(askOf(.70 / (1 - .09 * .30)), .70); });
test('the price question names no wallet and refuses anything that could be signed', async () => {
  let url, headers; const ask = worldQuote({key: 'k', cash: 'CASH', get: async (u, o) => { url = new URL(u); headers = o.headers; return {inAmount: '1000000', outAmount: '1600000'}; }}), m = {accounts: {CASH: {yesMint: 'YES', noMint: 'NO'}}};
  near(await ask(m, 'UP'), .625); assert.equal(url.searchParams.get('outputMint'), 'YES'); assert.equal(url.searchParams.has('userPublicKey'), false); assert.equal(headers['x-api-key'], 'k'); assert.equal(url.href.includes('x-api-key'), false); await ask(m, 'DOWN'); assert.equal(url.searchParams.get('outputMint'), 'NO');
  await assert.rejects(worldQuote({cash: 'CASH', get: async () => ({inAmount: 1, outAmount: 2, transaction: 'AQ'})})(m, 'UP')); await assert.rejects(ask({accounts: {}}, 'UP')); assert.equal(await worldQuote({cash: 'CASH', get: async () => ({})})(m, 'UP'), null);
  for (const f of ['cap70.mjs', 'cap70-engine.mjs']) assert.doesNotMatch(fs.readFileSync(new URL(f, import.meta.url), 'utf8'), /userPublicKey|signTransaction|sendTransaction|secretKey|privateKey|Keypair/);
});
test('the model file loads, reads every clue and answers with a chance', () => {
  const m = openModel(gunzipSync(fs.readFileSync(new URL('cap70-model.bin.gz', import.meta.url)))); assert.deepEqual(m.features, FEATURES); assert.equal(FEATURES.length, 86); assert.ok([300, 900, 3600].every(H => m.cuts[H] > .7 && m.cuts[H] < .95)); const p = m.score(new Float32Array(86)); assert.ok(p > 0 && p < 1); assert.ok(m.score(new Float32Array(86).fill(NaN)) > 0); assert.throws(() => openModel(Buffer.from('{"v":1}\n')));
});
test('the server side: history pages, bad requests, tests kept apart from live calls', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cap70-')), past = path.join(dir, 'past.json'), file = path.join(dir, 'calls.ndjson'), row = (at, coin, won, at1) => [at, coin, 300, 1, .85, .61, won, [at1, null, null, .5, null]];
  fs.writeFileSync(past, JSON.stringify({from: 'a', to: 'b', days: 2, rows: [row(OPEN, 'BTC', 1, .66), row(OPEN + 5, 'ETH', 0, .9), row(OPEN + 9, 'BTC', 1, null)]})); fs.writeFileSync(file, [{e: 'call', id: 'WXSOL5M-1', coin: 'SOL', H: 300, open: OPEN, side: 'DOWN', at: OPEN + 60, s: 60, p: .84, ask: .66}, {e: 'result', id: 'WXSOL5M-1', up: false}].map(JSON.stringify).join('\n') + '\nhalf a li');
  const app = openCap70({file, pastFile: past, get: async () => { throw Error('offline'); }, worldBase: 'https://example.invalid/', Socket: class {}}), s = app.snapshot(); assert.deepEqual([s.tested.all.n, s.tested.all.w, s.tested.all.had, s.tested.by.BTC.n, s.tested.len[900].n, s.record.all.n, s.record.all.w, s.tested.by.BTC.len[300].n, s.tested.by.ETH.len[300].w], [3, 2, 1, 2, 0, 1, 1, 2, 0]);
  assert.deepEqual(app.calls('past', 0, 'BTC').rows.map(r => r[0]), [OPEN + 9, OPEN]); assert.equal(app.calls('live', 0).rows[0][1], 'SOL'); assert.deepEqual([app.calls('live', 0, 'BTC').total, app.calls('past', 3).rows.length], [0, 0]); for (const bad of [['all', 0], ['live', -1], ['live', .5], ['live', NaN], ['past', 0, 'DOGE']]) assert.equal(app.calls(...bad), null); fs.rmSync(dir, {recursive: true});
});
