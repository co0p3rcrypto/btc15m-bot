import test from 'node:test'; import assert from 'node:assert/strict'; import {readFileSync} from 'node:fs'; import {createHash} from 'node:crypto';
import {createModel, Tape, createCaller, CUTS, GRID, breakEvenAsk} from './hyper5-engine.mjs';
import {createHyper5, openHyper5, replay, validRow, proxyResult, binanceKlines, MODES, TESTED} from './hyper5.mjs';
import {tickerAt} from './world-quotes.mjs'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const raw = readFileSync(new URL('./hyper5-model.json', import.meta.url)), model = createModel(JSON.parse(raw));
const OPEN = 1797900300 - (1797900300 % 900), DAY = 86400;
// Seeded random walk: nine days of minutes, then seconds from an hour before OPEN.
function world(seed, vol = 6e-5, secs = 3 * 900) {
  let x = seed >>> 0; const rnd = () => { x = (x + 0x6D2B79F5) >>> 0; let t = Math.imul(x ^ x >>> 15, 1 | x); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const n = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(6.283185307 * rnd());
  let p = 1000; const minutes = new Map(), seconds = new Map(), start = OPEN - 9 * DAY, dense = OPEN - 3600;
  for (let u = start; u < dense; u += 60) { p *= Math.exp(vol * Math.sqrt(60) * n()); minutes.set(u, p); }
  for (let u = dense; u < OPEN + secs; u++) { p *= Math.exp(vol * n()); seconds.set(u, p); if (u % 60 === 59) minutes.set(u - 59, p); }
  return {minutes, seconds};
}
const feed = (w, clock) => async (c, iv, from, to) => { const m = iv === '1s' ? w.seconds : w.minutes, step = iv === '1s' ? 1 : 60, out = []; for (let u = from; u < to; u += step) if (m.has(u) && (u + step) * 1000 <= clock()) out.push([u, m.get(u)]); return out; };
async function live(w, from, to, {every = 2, result = async () => null, ask, hook} = {}) {
  let now = from * 1000; const clock = () => now, seen = new Map(), h = createHyper5({model, klines: feed(w, clock), result, ask, clock, coins: ['BTC']});
  for (; now < to * 1000; now += every * 1000) { hook?.(now / 1000); await h.tick(); await h.settle(); const s = h.snapshot(), c = s.coins[0]; for (const m of MODES) if (c.open >= OPEN && c.calls[m] && !seen.has(m + c.open)) seen.set(m + c.open, {...c.calls[m], t: c.open, shown: now / 1000}); }
  return {h, seen};
}
test('model file is the frozen one', () => assert.equal(createHash('sha256').update(raw).digest('hex'), '3042d528ce6713fecab73d5b562715462f67e443714ab2a31bdc2a980112cde6'));
test('live calls equal a clean replay, and appear within seconds', async () => {
  let compared = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const w = world(seed), {seen} = await live(w, OPEN - 30, OPEN + 1800);
    const past = replay({coin: 'BTC', model, minutes: [...w.minutes].filter(([u]) => u < OPEN - 3600), seconds: [...w.seconds], from: OPEN, to: OPEN + 1800});
    for (const row of past) for (const m of Object.keys(row.calls)) { const a = seen.get(m + row.t), b = row.calls[m]; assert.ok(a, m); assert.deepEqual([a.side, a.s, +a.p.toFixed(4), a.late], [b.side, b.s, b.p, false]); assert.ok(a.shown - (row.t + b.s) <= 3); compared++; }
    assert.equal(past.reduce((s, r) => s + Object.keys(r.calls).length, 0), seen.size);
  }
  assert.ok(compared >= 12, 'enough calls compared: ' + compared);
});
test('later prices cannot change a reading', () => {
  const w = world(9), mk = cutAt => { const t = new Tape(); for (const [u, c] of w.minutes) if (u < OPEN - 3600) t.minute(u / 60 + 1, c); for (const [u, c] of w.seconds) if (u < cutAt) t.second(u, c); return t; };
  for (const s of [30, 215, 600]) { const a = mk(OPEN + s).read(OPEN, s, model), b = mk(OPEN + 900).read(OPEN, s, model); assert.equal(a.p, b.p); assert.equal(a.side, b.side); }
});
test('no reading without the full minute before the open, a full tape and seven days of minutes', () => {
  const w = world(10), build = skip => { const t = new Tape(); for (const [u, c] of w.minutes) if (u < OPEN - 3600 && !skip(u, 'm')) t.minute(u / 60 + 1, c); for (const [u, c] of w.seconds) if (!skip(u, 's')) t.second(u, c); return t; };
  assert.ok(build(() => false).read(OPEN, 300, model)); assert.equal(build((u, k) => k === 's' && u === OPEN - 5).read(OPEN, 300, model), null);
  assert.equal(build((u, k) => k === 's' && u === OPEN + 120).read(OPEN, 300, model), null); assert.equal(build((u, k) => k === 'm' && u === OPEN - 3 * DAY).read(OPEN, 300, model), null);
});
test('one call per market, only on the 5-second grid between 0:30 and 10:00', () => {
  const call = createCaller(.85), r = (p, side = 1) => ({p, side, price: 1, anchor: 1});
  assert.equal(call(0, 25, r(.99)), null); assert.equal(call(0, 31, r(.99)), null); assert.equal(call(0, 30, r(.84)), null); assert.equal(call(0, 35, r(.85)).side, 'UP');
  assert.equal(call(0, 40, r(.99, -1)), null); assert.equal(call(900, 605, r(.99)), null); assert.equal(call(900, 600, r(.9, -1)).side, 'DOWN');
});
test('results come from World, wins and losses are both counted, late calls are not', async () => {
  let asked = 0; const w = world(3), res = async (c, t) => { asked++; return t === OPEN ? true : null; };
  const {h, seen} = await live(w, OPEN - 30, OPEN + 1800, {result: res, ask: () => .9}); const first = seen.get('max' + OPEN);
  assert.ok(first && asked > 0); const all = h.snapshot().record.max.all; assert.equal(all.n, 1); assert.equal(all.w, first.side === 'UP' ? 1 : 0); assert.equal(all.priced, 1);
  assert.ok(Math.abs(all.net - (all.w - ((.9 + .005) / .97 + .01))) < 1e-9);
  const b = await live(w, OPEN + 620, OPEN + 1000, {result: async () => true}); const late = b.seen.get('max' + OPEN); assert.equal(late.late, true); assert.equal(late.ask, null); assert.equal(b.h.snapshot().record.max.all.n, 0);
});
test('a feed hole stops calls until history is whole again', async () => {
  const w = world(4), cut = new Map(w.seconds); let blocked = true; for (let u = OPEN + 20; u < OPEN + 60; u++) w.seconds.delete(u);
  const {seen, h} = await live(w, OPEN - 30, OPEN + 700, {hook: now => { if (blocked && now > OPEN + 400) { for (const [u, c] of cut) w.seconds.set(u, c); blocked = false; } }});
  for (const c of seen.values()) assert.ok(c.shown > OPEN + 400 && (c.late || c.s >= 380)); assert.equal(h.snapshot().coins[0].ready, true);
});
test('a feed error is reported and does not throw', async () => {
  let now = OPEN * 1000 + 5000; const h = createHyper5({model, klines: async () => { throw Error('down'); }, result: async () => null, clock: () => now});
  await h.tick(); const s = h.snapshot(); assert.equal(s.coins.length, 5); assert.ok(s.coins.every(c => c.stale && !c.read && /down/.test(c.error)));
});
test('a call made live stays as it was after the feed drops and reloads', async () => {
  const w = world(3), gone = new Map(); let now = (OPEN - 30) * 1000, first = null, healed = false; const clock = () => now;
  const h = createHyper5({model, coins: ['BTC'], klines: feed(w, clock), result: async () => true, ask: () => .7, clock});
  for (; now < (OPEN + 890) * 1000; now += 2000) {
    await h.tick(); const c = h.snapshot().coins[0], call = c.open === OPEN ? c.calls.max : null, at = Math.floor(now / 1000);
    if (call && !first) { first = {...call}; for (let u = at - 1; u < at + 60; u++) { gone.set(u, w.seconds.get(u)); w.seconds.delete(u); } }
    if (first && !healed && at > OPEN + first.s + 90) { for (const [u, p] of gone) w.seconds.set(u, p); healed = true; }
    if (healed && c.ready && call) assert.deepEqual([call.side, call.s, call.late, call.ask], [first.side, first.s, false, .7]);
  }
  assert.ok(first && healed); assert.equal(h.snapshot().coins[0].ready, true); assert.ok(h.snapshot().coins[0].calls.max);
  now = (OPEN + 930) * 1000; await h.settle(); const all = h.snapshot().record.max.all; assert.equal(all.n, 1); assert.equal(all.priced, 1);
});
test('repeated feed errors back off, then recover', async () => {
  const w = world(5); let now = (OPEN - 400) * 1000, asked = 0, down = true; const clock = () => now, good = feed(w, clock);
  const h = createHyper5({model, coins: ['BTC'], klines: async (...a) => { asked++; if (down) throw Error('HTTP 429'); return good(...a); }, result: async () => null, clock});
  for (let i = 0; i < 150; i++, now += 2000) await h.tick(); assert.ok(asked <= 24, 'asked ' + asked); assert.match(h.snapshot().coins[0].error, /429/);
  down = false; for (let i = 0; i < 40; i++, now += 2000) await h.tick(); const c = h.snapshot().coins[0]; assert.equal(c.ready, true); assert.equal(c.stale, false);
});
test('saved rows are validated and reloaded once', () => {
  const good = {coin: 'ETH', t: OPEN, up: false, calls: {strict: {side: 'DOWN', s: 300, p: .93, ask: .95}}}; assert.equal(validRow(good), true);
  for (const bad of [null, {...good, coin: 'DOGE'}, {...good, t: OPEN + 1}, {...good, up: 'no'}, {...good, calls: {strict: {...good.calls.strict, s: 700}}}, {...good, calls: {other: good.calls.strict}}]) assert.equal(validRow(bad), false);
  const h = createHyper5({model, klines: async () => [], result: async () => null, clock: () => (OPEN + 1000) * 1000, history: [good, null, {x: 1}]}); h.add([good]); assert.equal(h.snapshot().record.strict.all.n, 1); assert.equal(h.snapshot().record.strict.all.by.ETH.w, 1);
});
test('break-even price matches the cost formula', () => { for (const p of [.8, .85, .92, .97]) { const a = breakEvenAsk(p); assert.ok(Math.abs((a + .005) / .97 + .01 - p) < 1e-12); } });
test('settlement proxy compares one-minute averages', () => { const t = new Tape(); for (let u = OPEN - 60; u < OPEN + 900; u++) t.second(u, u < OPEN ? 100 : u < OPEN + 840 ? 200 : 99); assert.equal(proxyResult(t, OPEN), false); assert.equal(proxyResult(new Tape(), OPEN), null); });
test('a candle is used only once it is final, two seconds after it closes', async () => { const rows = [1000, 1001, 1002, 1003].map(u => [u * 1000, 0, 0, 0, String(u / 10), 0, u * 1000 + 999]); let now = 1_004_000; const k = binanceKlines(async () => rows, 'http://x', () => now); assert.deepEqual(await k('BTC', '1s', 1000, 1004), [[1000, 100], [1001, 100.1]]); now = 1_006_000; assert.equal((await k('BTC', '1s', 1000, 1004)).length, 4); });
test('grid is fixed', () => assert.deepEqual([GRID, CUTS], [{from: 30, to: 600, step: 5}, {strict: .92, main: .85, max: .8}]));

test('server record: World asks and official results only, appended once, reloaded after a restart', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyper5-')), file = path.join(dir, 'calls.ndjson'), w = world(3);
  let now = (OPEN - 30) * 1000, final = false, wrong = false; const clock = () => now, asked = [];
  const market = async ticker => { asked.push(ticker); const e = tickerAt('WXBTC15M', OPEN * 1000), hit = ticker === e.ticker;
    return {ticker: wrong ? 'OTHER' : ticker, openTime: hit ? OPEN : OPEN + 900, status: final && hit ? 'finalized' : 'active', result: final && hit ? 'yes' : ''}; };
  const only = async (c, iv, a, b) => { if (c !== 'BTC') throw Error('off'); return feed(w, clock)(c, iv, a, b); };
  const make = markets => openHyper5({file, klines: only, fetchMarket: market, markets, clock});
  const h = make(() => [{asset: 'BTC', yesAsk: .91, noAsk: .12, stale: false}]);
  let call = null; for (; now < (OPEN + 930) * 1000; now += 2000) { await h.tick(); await h.settle(); const c = h.snapshot().coins[0]; if (c.open === OPEN && c.calls.max) call = c.calls.max; }
  assert.ok(call); assert.equal(call.ask, call.side === 'UP' ? .91 : .12); assert.equal(fs.existsSync(file), false);   // nothing saved before World settles
  final = true; wrong = true; await h.settle(); assert.equal(fs.existsSync(file), false);                                // another market's result is ignored
  wrong = false; await h.settle(); await h.settle(); const lines = fs.readFileSync(file, 'utf8').trim().split('\n'); assert.equal(lines.length, 1);
  const row = JSON.parse(lines[0]); assert.deepEqual([row.coin, row.t, row.up, row.calls.max.side, row.calls.max.ask], ['BTC', OPEN, true, call.side, call.ask]);
  assert.ok(asked.every(t => t.startsWith('WXBTC15M-')));
  fs.appendFileSync(file, 'broken line\n{"coin":"BTC"}\n'); const again = make(() => []); const s = again.snapshot();
  assert.equal(s.record.max.all.n, 1); assert.equal(s.record.max.all.w, call.side === 'UP' ? 1 : 0); assert.equal(s.recent, undefined); assert.equal(s.tested, TESTED); fs.rmSync(dir, {recursive: true});
});
test('a stale or missing World price is never recorded as an ask', async () => {
  const w = world(3); let now = (OPEN - 30) * 1000; const clock = () => now, only = async (c, iv, a, b) => { if (c !== 'BTC') throw Error('off'); return feed(w, clock)(c, iv, a, b); };
  const h = openHyper5({file: path.join(os.tmpdir(), 'hyper5-none.ndjson'), klines: only, fetchMarket: async () => null, markets: () => [{asset: 'BTC', yesAsk: .91, noAsk: .12, stale: true}], clock});
  let call = null; for (; now < (OPEN + 610) * 1000; now += 2000) { await h.tick(); call ||= h.snapshot().coins[0].calls.max || null; } assert.ok(call); assert.equal(call.ask, null);
});
