// Cap70 live calls: World's 5, 15 and 60-minute coin markets, only while World shows 70 cents or less.
// Reads public prices and results. An optional quote function may ask what World would charge right then; it never carries a wallet or an order.
import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {COINS, LENGTHS, CAP, DEL, Tape, Market, read, openModel, payPrice} from './cap70-engine.mjs';
import {createBtc70} from './btc70.mjs';
import {openBtc} from './btc70-engine.mjs';
import {tickerAt} from './world-quotes.mjs';
const WARM = 31000, MARK = 300, IDLE = 10000, BLANK = 2000, NEAR = 5000, CLOSE = 1000, ROW = 390, FRESH = 1900, WHOLE = 1200, AFTER = [1, 2, 3, 5, 10], DAY = 86400, KEEP = 20000, BTC_RULE = 2, MAX_PER_SECOND = 15, FEE = .09;
const nameOf = (coin, H) => `WX${coin}${H / 60}M`, tickerOf = (coin, H, open) => tickerAt(nameOf(coin, H), open * 1000).ticker, num = x => typeof x === 'number' && Number.isFinite(x);

// ---- Counting, the same for live and past calls. Every call counts, right or wrong, at the price World showed when it was made. had: the part a buyer with a
// 70 cent limit (72.4 with World's fee) could really have got a moment later: by World's own price for a $1 order when it was asked, otherwise by the price on
// show one second after the call. seen: calls for which that is known. net: what those would have made a share.
// World's price questions to this server carry a 9% fee (x one minus the price), its own page charges 11%. So a real quote is first turned back into the price on World's page.
export const askOf = real => (1 - FEE) * real / (1 - FEE * real);
const costOf = c => num(c.real) ? payPrice(askOf(c.real)) : num(c.after?.[0]) ? payPrice(c.after[0]) : c.after ? null : undefined;
export const gone = c => num(c.real) ? askOf(c.real) > CAP + 5e-4 : Boolean(c.after) && !(num(c.after[0]) && c.after[0] <= CAP + 1e-6);
export function tally(list) {
  const o = {n: 0, w: 0, paid: 0, seen: 0, had: 0, hadW: 0, cost: 0, net: 0};
  for (const c of list) {
    const won = c.won ? 1 : 0, v = costOf(c); o.n++; o.w += won; o.paid += c.ask; if (v === undefined) continue;
    o.seen++; if (!gone(c)) { o.had++; o.hadW += won; o.cost += v; o.net += won - v; }
  }
  return o;
}
// The price on World's page that costs this much with the fee: the opposite of payPrice.
const shownFor = v => 0.89 * v / (1 - 0.11 * v);
const perLength = (list, lengths) => Object.fromEntries(lengths.map(k => [k, tally(list.filter(c => c.H === k))]));
const groups = (list, coins = COINS, lengths = LENGTHS) => ({all: tally(list), len: perLength(list, lengths), by: Object.fromEntries(coins.map(k => { const l = list.filter(c => c.coin === k); return [k, {...tally(l), len: perLength(l, lengths)}]; }))});
function pageOf(all, page, size) {
  const t = tally(all.filter(c => typeof c.won === 'boolean'));
  return {total: all.length, n: t.n, w: t.w, from: all.at(-1)?.at ?? null, to: all[0]?.at ?? null, rows: all.slice(page * size, (page + 1) * size).map(c => [c.at, c.coin, c.side, c.H / 60, c.p, c.ask, c.won ?? null, num(costOf(c)) ? +shownFor(costOf(c)).toFixed(3) : null, gone(c)])};
}
// Every call of the one final test, written once by research/cap70: {from, to, days, rows: [[second, coin, length, up, chance, ask, right, [asks 1, 2, 3, 5, 10 s later]], ...]}
export function openPast(file) {
  const j = JSON.parse(fs.readFileSync(file, 'utf8')), rows = j.rows.map(([at, coin, H, up, p, ask, won, after]) => ({at, coin, H, side: up ? 'UP' : 'DOWN', p, ask, won: Boolean(won), after})).sort((a, b) => b.at - a.at);
  return {tested: {...groups(rows), from: j.from, to: j.to, days: j.days}, list: (page = 0, size = 20, coin = null) => pageOf(coin ? rows.filter(r => r.coin === coin) : rows, page, size)};
}

// klines(coin, from, to) -> [[second, close], ...] closed one-second candles in [from, to)
// starts(coin) -> [[mark, official price], ...] recent 5-minute marks in time order
// prices(ticker, from, to) -> [[second, yesBid, yesAsk, noBid, noAsk], ...]
// market(ticker) -> {start: official starting price or null, result: true (up) | false (down) | null}
// quote(ticker, side) -> what one share really costs right now, or null
// apart: {coin: f(second)} coins whose calls are made elsewhere and handed in with put(). rules: {coin: number} which version of a coin's rule counts; calls by an older one are left out.
export function createCap70({model, cuts = model.cuts, klines, starts, prices, market, quote = null, record = () => {}, past = [], clock = Date.now, wait = (ms, f) => setTimeout(f, ms), coins = COINS, lengths = LENGTHS, idle = IDLE, near = NEAR, apart = {}, rules = {}, askNow = () => null}) {
  const tapes = Object.fromEntries(coins.map(c => [c, new Tape()])), feed = Object.fromEntries(coins.map(c => [c, {ready: false, busy: false, queue: [], error: 'Starting', wait: 0, fails: 0, whole: Infinity}]));
  const live = new Map(), calls = new Map(), done = []; let sent = [], sum = 0, stats = {asked: 0, read: 0, failed: 0};
  for (const e of past) apply(e);

  // Nothing that goes wrong here may reach the rest of the server.
  const failed = e => { stats.failed++; stats.why = String(e?.message || e).slice(0, 80); }, safely = f => { try { f(); } catch (e) { failed(e); } };
  // ---- Binance trades, for what happens inside a second. whole(coin, ms): nothing has been missed since then (Infinity: the stream is down).
  function trade(coin, ms, price) { tapes[coin]?.trade(ms, price); }
  function whole(coin, ms) { if (feed[coin]) feed[coin].whole = ms; }
  const seen = (coin, at) => coins.every(c => (c === 'HYPE' && coin !== 'HYPE') || feed[c].whole <= at * 1000 - WHOLE);
  // ---- Binance seconds. In order, no holes: a gap is filled from the closed candles before anything newer is used.
  function second(coin, t, close) {
    const f = feed[coin], tp = tapes[coin]; if (!f) return;
    if (!f.ready || f.busy || t > tp.last + 1) { f.queue.push([t, close]); if (f.queue.length > 5000) f.queue.splice(0, 2500); if (f.ready && !f.busy) heal(coin); return; }
    if (t === tp.last + 1 && tp.second(t, close)) safely(() => turn(coin, t + 1));
  }
  function drain(coin) { const f = feed[coin], tp = tapes[coin]; f.queue.sort((a, b) => a[0] - b[0]); for (const [t, c] of f.queue) if (t === tp.last + 1) tp.second(t, c); f.queue = f.queue.filter(q => q[0] > tp.last); return !f.queue.length; }
  async function heal(coin) {
    const f = feed[coin], tp = tapes[coin]; if (f.busy || clock() / 1000 < f.wait) return; f.busy = true; let fresh = false;
    try {
      if (!f.ready || clock() / 1000 - tp.last > 900) {
        const now = Math.floor(clock() / 1000) - 3, next = new Tape(), rows = await klines(coin, now - WARM, now), marks = await starts(coin); let last = NaN, at = 0; const due = marks.filter(m => m[0] > now - WARM + 120);
        for (const [t, c] of rows) { if (next.first !== null && t > next.last + 1) throw Error('hole in the price history'); next.second(t, c); while (at < due.length && due[at][0] <= t + 1) next.mark(...due[at++]); last = t; }
        if (!(next.span(last) > 10900) || next.marks.size < 30) throw Error('not enough history');
        next.tt = tp.tt; next.tp = tp.tp; next.tn = tp.tn; tapes[coin] = next; f.ready = fresh = true;
      } else if (!drain(coin)) { const to = f.queue[0][0]; for (const [t, c] of await klines(coin, tp.last + 1, to)) if (t === tp.last + 1) tp.second(t, c); }
      drain(coin); f.error = null; f.fails = 0; if (fresh) { const now = Math.floor(clock() / 1000 / MARK) * MARK; mark(coin, now - MARK).then(() => mark(coin, now)); }   // starting prices too new for the list
    } catch (e) { f.error = e?.message || 'price feed unavailable'; f.fails++; f.wait = clock() / 1000 + Math.min(60, 2 ** f.fails); }
    finally { f.busy = false; }
  }
  // ---- World's official starting price for each new 5-minute mark (shown about 3 seconds after the open).
  async function mark(coin, t, tries = 40) {
    const tp = tapes[coin]; if (!feed[coin].ready || tp.marks.has(t)) return;
    try { const m = await market(tickerOf(coin, 300, t)); if (num(m?.start) && m.start > 0 && tp.mark(t, m.start)) return; } catch { /* ask again */ }
    if (tries > 0 && clock() / 1000 < t + 90) wait(700, () => mark(coin, t, tries - 1));
  }
  // ---- One coin's second has closed. World's price for the new second, and the first trades in it, are there 0.39 s in: look at its three markets then.
  function turn(coin, t) {
    if (t % MARK === 0) wait(1300, () => mark(coin, t));
    const due = t * 1000 + ROW - clock(); if (due < ROW - 2500) return;              // catching up: too old to call
    const go = apart[coin] ? () => apart[coin](t) : () => scan(coin, t); if (due > 5) wait(due, () => safely(go)); else go();
  }
  function scan(coin, t) {
    for (const H of lengths) {
      const open = Math.floor(t / H) * H, s = t - open, key = coin + H; let w = live.get(key);
      if (!w || w.mk.open !== open) live.set(key, w = {mk: new Market(coin, H, open), ticker: tickerOf(coin, H, open), asked: 0, rows: -1, busy: false});
      if (s < Math.max(w.mk.off, 8) || s >= H - 4) continue;
      const called = calls.has(w.ticker), look1 = called ? false : glance(tapes[coin], w.mk, s, near), eager = look1 === true || (typeof look1 === 'number' && clock() - w.asked >= look1 - 50);
      if (w.busy || !(eager || clock() - w.asked >= (called ? (t - calls.get(w.ticker).at < 45 ? 900 : 2500) : idle)) || !allowed(eager)) continue;
      w.busy = true; look(coin, w, t);
    }
  }
  function allowed(eager) { const now = clock(); sent = sent.filter(x => now - x < 1000); if (sent.length >= (eager ? MAX_PER_SECOND : 5)) return false; sent.push(now); return true; }
  async function look(coin, w, t) {
    const mk = w.mk; w.asked = clock(); stats.asked++;
    try {
      const from = Math.max(mk.open + mk.off, w.rows < 0 ? mk.open + mk.off : w.rows - 2), got = await prices(w.ticker, from, Math.floor(clock() / 1000) + 1); let newest = -1;
      for (const r of got) { mk.set(...r); if (r[0] > newest) newest = r[0]; } if (newest > w.rows) w.rows = newest;
      const at = Math.min(newest, tapes[coin].last + 1, Math.floor((clock() - ROW) / 1000)); if (at < t || clock() - at * 1000 > FRESH || calls.has(w.ticker) || !seen(coin, at)) return;
      const r = read(tapes, mk, at - mk.open, model); if (!r) return; stats.read++;
      const best = r.alive ? r.sides.filter(x => x.p >= cuts[mk.H]).sort((a, b) => b.p - a.p)[0] : null; if (best) call(coin, w, at, r.s, best);
    } catch (e) { failed(e); } finally { w.busy = false; }
  }
  // ---- A call. Made once per market, never revised. World is asked straight away what a share really costs, to know whether the call could have been bought.
  const call = (coin, w, at, s, side) => put({id: w.ticker, coin, H: w.mk.H, open: w.mk.open, side: side.side, at, s, p: +side.p.toFixed(4), ask: +side.ask.toFixed(4), ms: Math.round(clock() - at * 1000)});
  function put(c) {
    if (calls.has(c.id)) return; save({e: 'call', ...c, ...(rules[c.coin] ? {rule: rules[c.coin]} : {})}); if (!calls.has(c.id)) return;
    if (quote) for (const [k, ms] of [['real', 0], ['real5', 5000]]) wait(ms, async () => { let v = null; const from = clock(); try { v = await quote(c.id, c.side); } catch { /* no quote */ } if (num(v)) save({e: 'quote', id: c.id, k, v: +v.toFixed(4), ms: Math.round((from + clock()) / 2 - c.at * 1000)}); });
    wait(13500, () => later(c.id));
  }
  async function later(id, tries = 3) {
    const c = calls.get(id); if (!c || c.after) return;
    try { const mk = new Market(c.coin, c.H, c.open); for (const r of await prices(id, c.at, c.at + 11)) mk.set(...r); const x = c.side === 'UP' ? mk.up : mk.dn, k = c.at - c.open - mk.off; save({e: 'after', id, after: AFTER.map(n => { const v = x[k + n]; return num(v) ? +v.toFixed(4) : null; })}); }
    catch { if (tries) wait(4000, () => later(id, tries - 1)); }
  }
  let settling = false;
  async function settle() {
    if (settling) return; settling = true;
    try {
      const now = clock() / 1000;
      for (const c of calls.values()) {
        if (typeof c.up === 'boolean' || now < c.open + c.H + 15) continue; if (now > c.open + c.H + 12 * 3600) { calls.delete(c.id); continue; }
        try { const m = await market(c.id); if (typeof m?.result === 'boolean') save({e: 'result', id: c.id, up: m.result}); } catch { /* next time */ }
        if (!c.after && now > c.at + 60) await later(c.id, 0);
      }
    } finally { settling = false; }
  }
  // ---- The record: every event is written once and replayed the same way after a restart.
  function apply(e) {
    if (e?.e === 'call') { if (!calls.has(e.id) && COINS.includes(e.coin) && LENGTHS.includes(e.H) && ['UP', 'DOWN'].includes(e.side) && e.ask > 0 && e.ask <= .7001 && (e.rule ?? 1) === (rules[e.coin] ?? 1)) { const {e: _, ...c} = e; calls.set(c.id, c); } return; }
    const c = calls.get(e?.id); if (!c) return; sum++;
    if (e.e === 'quote' && ['real', 'real5'].includes(e.k)) c[e.k] = e.v; else if (e.e === 'after' && Array.isArray(e.after)) c.after ||= e.after;
    else if (e.e === 'result' && typeof e.up === 'boolean' && typeof c.up !== 'boolean') { c.up = e.up; c.won = (c.side === 'UP') === e.up; done.push(c); if (done.length > KEEP) calls.delete(done.shift().id); }
  }
  function save(e) { apply(e); try { record(e); } catch { /* recording must never stop the calls */ } }
  const counted = {at: -1, value: null};
  function snapshot() {
    const now = clock() / 1000, all = [...calls.values()], open = all.filter(c => typeof c.up !== 'boolean').sort((a, b) => b.at - a.at), day = all.filter(c => c.at >= now - DAY);
    if (counted.at !== done.length + sum) { counted.at = done.length + sum; counted.value = groups(done, coins, lengths); }
    const shown = c => {
      const w = live.get(c.coin + c.H), mk = w?.mk.open === c.open ? w.mk : null, v = mk && mk.seen >= 0 ? mk.held(c.side === 'UP' ? mk.up : mk.dn, mk.seen) : NaN;
      return {...c, gone: gone(c), close: c.open + c.H, nowAsk: apart[c.coin] ? askNow(c.id, c.side) : num(v) && now - (mk.open + mk.off + mk.seen) < 12 ? +v.toFixed(3) : null};
    };
    return {cuts, cap: CAP, now: Math.round(clock()), ready: coins.filter(c => feed[c].ready && now - tapes[c].last < 20), waiting: Object.fromEntries(coins.filter(c => !feed[c].ready || now - tapes[c].last >= 20).map(c => [c, feed[c].error || 'No fresh prices'])),
      open: open.map(shown), record: {...counted.value, day: {made: day.length, by: Object.fromEntries(coins.map(k => [k, day.filter(c => c.coin === k).length])), ...tally(day.filter(c => typeof c.up === 'boolean'))}}, since: all.length ? Math.min(...all.map(c => c.at)) : null, stats: {...stats}};
  }
  // Open and finished calls, newest first, for one coin or all.
  const list = (page = 0, size = 20, coin = null) => pageOf([...calls.values()].filter(c => !coin || c.coin === coin).sort((a, b) => b.at - a.at), page, size);
  const after = (id, list) => { if (calls.get(id) && !calls.get(id).after) save({e: 'after', id, after: list}); };
  return {second, trade, whole, settle, snapshot, list, tapes, put, after, called: id => calls.has(id), start: () => Promise.all(coins.map(c => heal(c))), tick: () => { for (const c of coins) if (!feed[c].ready || feed[c].queue.length) heal(c); }, ready: c => feed[c].ready, intact: seen};
}
// Quick look at one market with the last price World showed: true when the coin has moved ahead of it on a side that may be cheap, so a fresh
// price is worth asking for. A number is how many milliseconds to leave between asks: BLANK when no price is known, NEAR when only World's price has to move, CLOSE when it only has to move a little.
// False when there is nothing to see.
export function glance(tape, mk, s, near = NEAR) {
  const H = mk.H, i = mk.open + s - 1, fresh = tape.tenth(mk.open + s, DEL); if (!tape.has(i) || tape.span(i) < 10806) return null;
  const z = n => { const j = i - n, e = s - n; if (e < 1) return NaN; const v = Math.max(.5 * tape.var(j, 300) + .3 * tape.var(j, 1800) + .2 * tape.var(j, 10800), 1e-12), late = e >= H - 60, r = H - e, cur = n ? tape.px[j & 32767] : fresh, M = late ? (tape.sum[j & 32767] - tape.sum[(mk.open + H - 61) & 32767] + r * cur) / 60 : cur, w = late ? (r / 60) ** 2 * v * r / 3 : v * (H - 40 - e); return Math.max(-5, Math.min(5, Math.log(M / tape.mean(mk.open)) / Math.sqrt(w + 36e-10))); };
  const now = z(0), before = z(5), b = tape.marks.get(mk.open), shift = b === undefined ? 0 : (() => { const v = Math.max(.5 * tape.var(i, 300) + .3 * tape.var(i, 1800) + .2 * tape.var(i, 10800), 1e-12), r = H - s, w = s >= H - 60 ? (r / 60) ** 2 * v * r / 3 : v * (H - 40 - s), d = .8 * (tape.usual(mk.open + s - 10) - b); return Number.isFinite(d) ? d / Math.sqrt(w + 1e-8) : 0; })();
  let k = mk.seen, w = NaN, kept = 0; for (let j = 0; j < 40 && k - j >= 0 && Number.isNaN(w); j++) { w = mk.zw(k - j); kept = j; } if (Number.isNaN(w)) return Math.abs(now) > 2.5 ? false : BLANK;      // no price known: ask now and then, unless the coin has all but settled it
  let gap = 0, n = 0; for (let j = Math.max(3, s - mk.off - k); j <= 30; j += 3) { const q = mk.zw(s - mk.off - j), v = z(j); if (!Number.isNaN(q) && !Number.isNaN(v)) { gap += v - q; n++; } } gap = n ? gap / n : 0;
  // World's last known price may be some seconds old: also look at where it should be by now, had it followed the coin up to a second ago.
  const old = s - mk.off - k + kept, carried = old > 1 ? w + z(1) - z(old) : w;
  for (const g of [1, -1]) { const own = Math.max(g * now, g * (now + shift), g * (now - gap)), low = Number.isNaN(carried) ? g * w : Math.min(g * w, g * carried), ahead = Math.max(g * now - low, g * (now + shift) - low, g * (now - gap) - low, Number.isNaN(before) ? -9 : g * (now - before)); if (own >= .44 && ahead >= .3 && low <= .9) return true; }
  // A drop in World's own price can make a call too: one side is likelier than two in three and World asks no more than about 84 cents for it, so look often.
  // With the price within a few cents of the line and the chance close to a call, look every second. One-hour markets are called from a lower chance, mostly on small dips like that.
  let pace = false; for (const g of [1, -1]) { const own = Math.max(g * now, g * (now + shift), g * (now - gap)); if (own >= (H === 3600 ? .44 : .6) && g * w <= (H === 3600 ? 1 : .7)) return Math.min(CLOSE, near); if (own >= .44 && g * w <= 1) pace = near; }
  return pace;
}
// What one share really costs at World right now, for a $1 order and with its fee. A price question only: no wallet is named, and an answer that
// carries a transaction is refused. The key stays on the server.
export function worldQuote({get, key, cash, headers = {}, base = 'https://quote-api.world.xyz'}) {
  return async (market, side) => {
    const mint = market.accounts?.[cash]?.[side === 'UP' ? 'yesMint' : 'noMint']; if (!mint) throw Error('No such side');
    const q = await get(`${base}/order?${new URLSearchParams({inputMint: cash, outputMint: mint, amount: '1000000', slippageBps: '300', predictionMarketSlippageBps: '300'})}`, {timeoutMs: 5000, headers: {...headers, 'x-api-key': key}});
    if (q?.transaction) throw Error('Unexpected transaction'); const price = Number(q?.inAmount) / Number(q?.outAmount); return price > 0 && price < 1.2 ? price : null;
  };
}
// ---- Server wiring: Binance's one-second stream, World's public prices and results, and an append-only record that starts empty.
// ask(market, side) may return what one share would really cost right now. It is a price question only: no wallet, no order.
// btcFile: where Bitcoin's own calls (btc70.mjs) remember how sure each market got. Without it Bitcoin is looked at once a second like the rest.
export function openCap70({file, btcFile = null, btcModel = new URL('./btc70-model.bin.gz', import.meta.url), modelFile = new URL('./cap70-model.bin.gz', import.meta.url), pastFile = new URL('./cap70-past.json', import.meta.url), get, worldBase, worldHeaders = {}, binanceBase = 'https://data-api.binance.vision', stream = 'wss://data-stream.binance.vision', Socket = globalThis.WebSocket, ask = null, coins = COINS, clock = Date.now}) {
  const tests = openPast(pastFile), lines = f => { try { return fs.readFileSync(f, 'utf8').split('\n').flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } }); } catch { return []; /* first run */ } };
  const world = (path, timeoutMs) => get(worldBase + path, {timeoutMs, headers: worldHeaders}), q = encodeURIComponent, raw = new Map(), price = v => Number(v) / 1e11;
  async function rawMarket(ticker) { const m = await world('market/' + q(ticker), 4500); if (m?.ticker !== ticker) throw Error('Unexpected market'); raw.delete(ticker); raw.set(ticker, m); if (raw.size > 60) raw.delete(raw.keys().next().value); return m; }
  async function prices(ticker, from, to) {
    const j = await world(`market/${q(ticker)}/price-history?startTs=${from}&endTs=${to}&resolution=1`, 2500), by = new Map(), real = (p, n) => num(p) && num(n) && p * n >= 1 ? p : null;      // at least $1 on offer
    if (!Array.isArray(j?.yes) || !Array.isArray(j?.no)) throw Error('Unexpected reply');
    for (const [k, side] of [[1, j.yes], [3, j.no]]) for (const x of side) { let r = by.get(x.ts); if (!r) by.set(x.ts, r = [x.ts, null, null, null, null]); r[k] = real(x.bid, x.bidQty); r[k + 1] = real(x.ask, x.askQty); }
    return [...by.values()].sort((a, b) => a[0] - b[0]);
  }
  let btc = null; const takers = [];
  const svc = createCap70({
    model: openModel(gunzipSync(fs.readFileSync(modelFile))), past: lines(file), clock, coins, prices, ...(btcFile ? {apart: {BTC: () => void btc?.poll()}, rules: {BTC: BTC_RULE}, askNow: (id, side) => btc?.askNow(id, side) ?? null} : {}), record: e => fs.appendFileSync(file, JSON.stringify(e) + '\n'),
    // Closed one-second candles. The newest can still change for about 1.5 s, so a candle counts 2 s after its close.
    async klines(coin, from, to) {
      const starts = [], out = []; for (let a = from; a < to; a += 1000) starts.push(a);
      for (let i = 0; i < starts.length; i += 6) for (const part of await Promise.all(starts.slice(i, i + 6).map(a => get(`${binanceBase}/api/v3/klines?symbol=${coin}USDT&interval=1s&startTime=${a * 1000}&endTime=${Math.min(to, a + 1000) * 1000 - 1}&limit=1000`, {timeoutMs: 8000}))))
        for (const k of Array.isArray(part) ? part : []) if (k[6] + 2000 < clock() && Number(k[4]) > 0) out.push([k[0] / 1000, Number(k[4])]);
      return out;
    },
    async starts(coin) {
      const j = await world(`events?seriesTicker=WX${coin}5M&limit=200&status=finalized&withNestedMarkets=true`, 9000), at = new Map(); if (!Array.isArray(j?.events)) throw Error('Unexpected reply');
      for (const e of j.events) for (const m of e.markets ?? []) { const t = m.openTime, a = price(m.metadata?.open_price), b = price(m.metadata?.close_price); if (m.closeTime - t !== MARK || t % MARK) continue; if (a > 0) at.set(t, a); if (b > 0 && !at.has(t + MARK)) at.set(t + MARK, b); }
      return [...at].sort((a, b) => a[0] - b[0]);
    },
    async market(ticker) { const m = await rawMarket(ticker), start = price(m.metadata?.open_price); return {start: start > 0 ? start : null, result: m.status === 'finalized' && ['yes', 'no'].includes(m.result) ? m.result === 'yes' : null}; },
    quote: ask && (async (ticker, side) => ask(raw.get(ticker) ?? await rawMarket(ticker), side)),
  });
  if (btcFile) btc = createBtc70({tapes: svc.tapes, intact: at => svc.intact('BTC', at), model: openBtc(gunzipSync(fs.readFileSync(btcModel))), called: svc.called, onCall: c => { for (const f of takers) f(c); svc.put(c); }, onAfter: svc.after, record: prices, clock,
    past: lines(btcFile).filter(m => m.end > clock() / 1000 - 2 * DAY), keep: m => fs.appendFileSync(btcFile, JSON.stringify(m) + '\n')});
  // The stream sends every trade, and every coin's second as it closes. If it goes quiet or drops, connect again; missing seconds are filled from the candles.
  let ws = null, heard = 0, tries = 0, due = 0; const ears = [];
  function connect() {
    let mine; heard = clock(); try { mine = ws = new Socket(`${stream}/stream?streams=${coins.flatMap(c => ['kline_1s', 'aggTrade'].map(k => c.toLowerCase() + 'usdt@' + k)).join('/')}`); } catch { drop(); return; } let first = true;
    mine.onmessage = e => {
      if (mine !== ws) return; let d = null; try { d = JSON.parse(e.data)?.data; } catch { return; } if (!d?.s) return;
      heard = clock(); tries = 0; if (first) { first = false; for (const c of coins) svc.whole(c, d.E); }
      const coin = String(d.s).slice(0, -4), k = d.k; if (!coins.includes(coin)) return;
      if (d.e === 'aggTrade') { svc.trade(coin, d.T, Number(d.p)); btc?.trade(coin, d.T, Number(d.p)); for (const f of ears) f(coin, d.T); } else if (k?.x === true && Number(k.c) > 0) svc.second(coin, k.t / 1000, Number(k.c));
    };
    mine.onclose = mine.onerror = () => { if (mine === ws) drop(); };
  }
  function drop() { const old = ws; ws = null; for (const c of coins) svc.whole(c, Infinity); btc?.missed(); due = clock() + Math.min(30000, 1000 * 2 ** tries++); if (old) { old.onmessage = old.onclose = null; old.onerror = () => {}; try { old.close(); } catch { /* already gone */ } } }
  return {
    start() { connect(); return svc.start(); },
    tick() { if (ws && clock() - heard > 6000) drop(); if (!ws && clock() >= due) connect(); svc.tick(); btc?.watch(); },
    // hear(f): f(coin, ms) after every Binance trade, for the automatic buyer. own: coins with a rule of their own. hearOwn(f): f(call) the moment one of those makes a call.
    // price(market, row) and before(market, rows): World's prices for Bitcoin's own calls, from whoever listens to its stream.
    hear: f => ears.push(f), own: btcFile ? ['BTC'] : [], hearOwn: f => takers.push(f), price: (id, row) => btc?.price(id, row), before: (id, rows) => btc?.before(id, rows), settle: svc.settle, snapshot: () => ({...svc.snapshot(), btc: btc?.snapshot() ?? null, tested: tests.tested}), service: svc, stop() { const old = ws; ws = null; due = Infinity; if (old) { old.onmessage = old.onclose = null; old.onerror = () => {}; try { old.close(); } catch { /* already gone */ } } },
    // One page of live or past calls for the history list, for one coin or all. Null when the request makes no sense.
    calls(list, page, coin = null) {
      if (!['live', 'past'].includes(list) || !Number.isInteger(page) || page < 0 || page > 1e5 || (coin !== null && !coins.includes(coin))) return null;
      return {list, page, coin, ...(list === 'past' ? tests : svc).list(page, 20, coin)};
    },
  };
}
