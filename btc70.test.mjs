import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {Tape} from './cap70-engine.mjs';
import {USES, SNAP, CLUES, Fine, Shown, openBtc, ndtr} from './btc70-engine.mjs';
import {createBtc70, lineFrom, AFTER} from './btc70.mjs';
import {openCap70} from './cap70.mjs';
import {tickerAt} from './world-quotes.mjs';
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, a + ' vs ' + b), OPEN = 1798000200, BASE = {BTC: 45000, ETH: 1500, SOL: 80, XRP: 1.2}, id5 = tickerAt('WXBTC5M', OPEN * 1000).ticker;
const wobble = (c, t) => BASE[c] * (1 + 2e-5 * Math.sin(t * 1.7 + c.length) + 2e-5 * Math.sin(t / 3.1 + c.charCodeAt(0))), PACE = {want: 20, low: .82, high: .82, start: .82};
const SURE = {pace: PACE, score: c => ({p: ndtr(c[CLUES.indexOf('zs')])})};                                                   // a plain model for the pretend market: the fair chance itself

test('one coin\'s trades: the last price before any moment', () => {
  const f = new Fine(), t = new Tape(); for (let s = 90; s < 103; s++) t.second(s, 10 + s / 100); near(f.at(102500, t), 11.01, 1e-5);
  f.trade(103050, 13); f.trade(103299, 14); f.trade(103300, 15); f.trade(103950, 16);
  assert.equal(f.at(103100, t), 13); assert.equal(f.at(103299, t), 13, 'a trade exactly then is not known yet'); assert.equal(f.at(103300, t), 14); assert.equal(f.at(103301, t), 15); assert.equal(f.at(104900, t), 16); near(f.at(102800, t), 11.01, 1e-5);
  for (let k = 0; k < 400; k++) f.trade(104000 + 100 * k, 20 + k); assert.equal(f.at(104000 + 100 * 300, t), 319, 'older than three seconds: to a tenth of a second');
});
test('a market\'s prices: only when both sides agree, going back in whole seconds, with World\'s record before the stream', () => {
  const s = new Shown(300, OPEN); s.add(5000, .60, .62, .38, .40); s.add(6000, .60, .62, .30, .35); s.add(7000, .61, .63, .37, .39); const {U, D} = s.rows(7500, 3); near(U[0], .63, 1e-6); assert.ok(Number.isNaN(U[1]), 'up and down add to less than a dollar'); near(U[2], .62, 1e-6); near(D[2], .40, 1e-6); assert.ok(Number.isNaN(U[3]), 'nothing known yet');
  s.before([[4050, .50, .52, .48, .50], [6050, .1, .12, .88, .9]]); near(s.rows(7500, 3).U[3], .52, 1e-6); near(s.rows(7500, 3).U[0], .63, 1e-6); assert.equal(s.at.length, 4, 'the record does not write over what was heard');
});
test('the line sits where the last 24 and 12 hours would have given the wanted number of calls, within limits', () => {
  const now = 1e6, p = {want: 20, low: .7, high: .95, start: .81}, all = Array.from({length: 408}, (_, i) => [now - 86400 * (i + .5) / 408, .60 + (i * 7 % 408) / 1360]), kth = (l, k) => l.map(b => b[1]).sort((a, b) => b - a)[k - 1], half = all.slice(0, 204);
  near(lineFrom(all, now, p), (kth(all, 20) + kth(half, 10)) / 2); near(lineFrom(all, now, {...p, high: .85}), .85); near(lineFrom(all, now, {...p, low: .9}), .9); near(lineFrom(half, now, p), kth(half, 10), 1e-12); assert.equal(lineFrom(all.slice(0, 100), now, p), .81, 'too little known yet'); assert.equal(lineFrom(all, now + 90000, p), .81, 'all of it too old');
});

// A pretend Binance and World. Bitcoin jumps at OPEN + at; World's price follows a second later. Its stream is LATE behind.
function stage({jump = {at: 200.15, by: .0016}, ask = s => s < 201.2 ? .62 : .93, sway = true, stream = () => true, trades = true, record = true, called = () => false, past = [], model = SURE, extra = 0} = {}) {
  let now = (OPEN - 20) * 1000, seq = 0; const heap = [], at = (ms, f) => { heap.push({ms, n: seq++, f}); }, wait = (ms, f) => at(now + ms, f), calls = [], after = [], kept = [], asked = [];
  const tapes = Object.fromEntries(USES.map(c => [c, new Tape()])), px = (c, ms) => wobble(c, Math.floor(ms / 1000)) * (c === 'BTC' && jump && ms >= (OPEN + jump.at) * 1000 ? 1 + jump.by : 1), row = s => { const u = ask(s) + (sway ? .025 * (Math.floor(s / 20) % 2) : 0) + extra; return [u - .02, u, 1 - u, 1 - u + .02]; };
  for (const c of USES) for (let t = OPEN - 12000; t < OPEN - 20; t++) { tapes[c].second(t, px(c, t * 1000 + 999)); if ((t + 1) % 300 === 0) tapes[c].mark(t + 1, BASE[c]); }
  const btc = createBtc70({tapes, intact: () => trades, model, called, past, onCall: c => calls.push({...c, now}), onAfter: (id, a) => after.push([id, a]), keep: m => kept.push(m), clock: () => now, wait,
    record: record ? async (id, from, to) => { asked.push([id, now]); const r = []; if (id === id5) for (let t = from; t <= Math.min(to, Math.floor((now - 330) / 1000)); t++) r.push([t, ...row(t - OPEN)]); return r; } : null});
  for (const c of USES) for (let t = OPEN - 20; t < OPEN + 340; t++) { at(t * 1000 + 1090, () => { tapes[c].second(t, px(c, t * 1000 + 999)); if ((t + 1) % 300 === 0) at(t * 1000 + 4000, () => tapes[c].mark(t + 1, BASE[c])); }); for (const q of [100, 250, 400, 800]) at(t * 1000 + q + 40, () => btc.trade(c, t * 1000 + q, px(c, t * 1000 + q))); }
  for (let ms = (OPEN - 5) * 1000; ms < (OPEN + 310) * 1000; ms += 200) at(ms + 550, () => { if (stream(ms / 1000 - OPEN) && ms < (OPEN + 300) * 1000) btc.price(id5, ms < OPEN * 1000 ? [.49, .51, .49, .51] : row(ms / 1000 - OPEN)); });
  for (let ms = (OPEN - 15) * 1000; ms < (OPEN + 340) * 1000; ms += 1000) { at(ms, btc.watch); at(ms + 390, () => void btc.poll()); }
  return {btc, calls, after, kept, asked, async run(to = 330) { heap.sort((a, b) => b.ms - a.ms || b.n - a.n); while (heap.length && heap.at(-1).ms <= (OPEN + to) * 1000) { const e = heap.pop(), n = heap.length; now = e.ms; e.f(); if (heap.length > n) heap.sort((a, b) => b.ms - a.ms || b.n - a.n); await null; } return this; }};
}
test('a jump is called within a fraction of a second, once, at the price World shows then', async () => {
  const g = await stage().run(), [c, ...more] = g.calls; assert.equal(more.length, 0); assert.deepEqual([c.id, c.coin, c.H, c.side, c.open, c.at], [id5, 'BTC', 300, 'UP', OPEN, OPEN + 199]); near(c.ask, .645, 1e-6); assert.ok(c.p >= .82);
  const took = c.now - (OPEN + 200) * 1000 - 150; assert.ok(took >= 40 && took < 400, 'called ' + took + ' ms after the jump'); assert.equal(c.ms, c.now - c.at * 1000);
  const [[id, a]] = g.after; assert.equal(id, id5); assert.equal(a.length, AFTER.length); near(a[0], .62, 1e-6); near(a[1], .93, 1e-6); assert.equal(g.asked.filter(a => a[1] > OPEN * 1000 && a[1] < (OPEN + 300) * 1000).length, 0, 'World\'s record is not needed while its stream is up'); assert.equal(g.kept.length, 1); assert.ok(g.kept[0].best >= c.p - 1e-4 && g.kept[0].end === OPEN + 300);
});
test('no call over 70 cents, on a frozen price, without a jump, when trades were missed, when the market already had its call, or when World\'s stream and record are both silent', async () => {
  const none = async (o, why) => assert.equal((await stage(o).run()).calls.length, 0, why);
  await none({ask: () => .715}, 'too dear'); await none({sway: false, ask: () => .62}, 'World has not moved for a minute'); await none({jump: null}, 'nothing happened'); await none({trades: false}, 'trades were missed'); await none({called: () => true}, 'already called'); await none({stream: s => s < 150, record: false}, 'World is silent');
});
test('when World\'s stream is down its public record is read once a second instead', async () => {
  const g = await stage({stream: s => s < 100}).run(), [c, ...more] = g.calls; assert.equal(more.length, 0); assert.deepEqual([c.side, c.at], ['UP', OPEN + 200]); near(c.ask, .62, 1e-6); assert.ok(c.ms >= 380 && c.ms < 700); const n = g.asked.filter(a => a[0] === id5).length; assert.ok(n > 150 && n < 220, n + ' questions in about 200 seconds'); assert.equal(g.after.length, 0, 'the prices after it come from the record later');
});
test('the model file loads and answers exactly as when it was taught', () => {
  const m = openBtc(gunzipSync(fs.readFileSync(new URL('btc70-model.bin.gz', import.meta.url)))), {rows, p} = JSON.parse(fs.readFileSync(new URL('btc70-check.json', import.meta.url), 'utf8')); assert.equal(CLUES.length, 80); assert.ok(rows.length >= 40);
  rows.forEach((r, i) => near(m.score(Float32Array.from(r.slice(0, 80), v => v ?? NaN), r[80]).p, p[i], 2e-6)); const {want, low, high, start} = m.pace; assert.ok(want >= 20 && low > .7 && low < start && start < high && high < .95); assert.throws(() => openBtc(Buffer.from('{"v":1}\n')));
});
test('the page\'s service: Bitcoin\'s older calls are left out, its new ones are kept and never made twice', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'btc70-')), pastFile = path.join(dir, 'past.json'), file = path.join(dir, 'calls.ndjson'), call = (id, coin, more) => ({e: 'call', id, coin, H: 300, open: OPEN, side: 'UP', at: OPEN + 60, s: 60, p: .84, ask: .66, ...more});
  fs.writeFileSync(pastFile, JSON.stringify({from: 'a', to: 'b', days: 1, rows: []})); fs.writeFileSync(file, [call('old', 'BTC'), {e: 'result', id: 'old', up: false}, call('new', 'BTC', {rule: 2}), {e: 'result', id: 'new', up: true}, call('sol', 'SOL'), {e: 'result', id: 'sol', up: false}].map(JSON.stringify).join('\n') + '\n');
  const o = {file, btcFile: path.join(dir, 'markets.ndjson'), pastFile, get: async () => { throw Error('offline'); }, worldBase: 'https://example.invalid/', Socket: class {}}, app = openCap70(o), s = app.snapshot(); assert.deepEqual([s.record.by.BTC.n, s.record.by.BTC.w, s.record.by.SOL.n], [1, 1, 1]); assert.equal(s.btc.known, 0); assert.ok(s.btc.cut > .7);
  const {e: _, ...c} = call('next', 'BTC'); app.service.put(c); app.service.put(c); app.service.after('next', [.7, .9, null, null, null]); app.service.after('next', [.1]); const t = openCap70(o).snapshot(), [x] = t.open; assert.equal(t.open.length, 1); assert.deepEqual([x.id, x.rule, x.after[0], x.gone], ['next', 2, .7, false]); assert.equal(fs.readFileSync(file, 'utf8').split('"next"').length, 3);
  const plain = openCap70({...o, btcFile: null}).snapshot(); assert.equal(plain.btc, null); assert.deepEqual([plain.record.by.BTC.n, plain.record.by.BTC.w], [1, 0], 'without its own model Bitcoin keeps the older rule'); fs.rmSync(dir, {recursive: true});
});
test('the Bitcoin calls hold no wallet or order code', () => { for (const f of ['btc70.mjs', 'btc70-engine.mjs']) assert.doesNotMatch(fs.readFileSync(new URL(f, import.meta.url), 'utf8'), /userPublicKey|signTransaction|sendTransaction|secretKey|privateKey|Keypair|fetch\(/); assert.equal(SNAP, 50); });
