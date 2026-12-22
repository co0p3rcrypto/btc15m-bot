// Hyper5 live calls for World's five 15-minute markets. Reads public prices and results only.
// There is no quote, wallet, signing or order code here, and nothing here can reach any.
import fs from 'node:fs';
import {Tape, createCaller, createModel, CUTS, GRID, WINDOW, breakEvenAsk} from './hyper5-engine.mjs';
import {tickerAt} from './world-quotes.mjs';
export const COINS = ['BTC', 'ETH', 'SOL', 'XRP', 'HYPE'], MODES = Object.keys(CUTS);
const LATE = 12, FINAL = 2000, KEEP = 6000, DAY = 86400, WARM_MIN = 10100, WARM_SEC = 960;
const windowOf = u => Math.floor(u / WINDOW) * WINDOW;

// klines(coin, '1s'|'1m', fromSec, toSec) -> [[openSec, close], ...] for closed candles in [from, to)
// result(coin, openSec) -> true (up), false (down) or null (not settled yet)
// ask(coin, 'UP'|'DOWN') -> World's displayed ask right now, or null
export function createHyper5({model, klines, result, ask = () => null, clock = Date.now, coins = COINS, history = [], onSettled = () => {}}) {
  const state = new Map(), waiting = new Map(), rows = history.filter(validRow).slice(-KEEP), done = new Set(rows.map(r => r.coin + r.t));
  const fresh = () => ({tape: new Tape(), ready: false, next: 0, t: 0, read: null, calls: {}, callers: Object.fromEntries(MODES.map(m => [m, createCaller(CUTS[m])])), busy: false, stuck: 0, fails: 0, wait: 0, error: null});
  for (const c of coins) state.set(c, fresh());
  let settling = false;

  const shown = (c, price = null) => ({side: c.side, p: c.p, s: c.s, price, late: Boolean(c.late), ask: c.ask, maxAsk: breakEvenAsk(c.p)});
  const made = (coin, t, m) => { const c = waiting.get(coin + t)?.calls[m]; return c && !c.late ? c : null; };
  function evaluate(coin, st, t, s, live) {
    const r = st.tape.read(t, s, model), now = clock() / 1000;
    if (st.t !== t) { st.t = t; st.calls = {}; st.read = null; }
    if (!r) { st.error = 'Waiting for full price history'; return; }
    st.error = null; st.read = {t, s, side: r.side > 0 ? 'UP' : r.side < 0 ? 'DOWN' : null, p: r.p, price: r.price, anchor: r.anchor};
    for (const m of MODES) {
      const c = st.callers[m](t, s, r), before = made(coin, t, m); if (before) { st.calls[m] ||= shown(before); continue; } if (!c) continue;
      const late = !live || now - (t + s) > LATE, price = late ? null : ask(coin, c.side);
      st.calls[m] = shown({...c, s, late, ask: Number.isFinite(price) ? price : null}, c.price);
      const k = coin + t; if (done.has(k)) continue;
      const row = waiting.get(k) || {coin, t, calls: {}}; row.calls[m] = {side: c.side, s, p: +c.p.toFixed(4), ask: st.calls[m].ask, ...(late ? {late: 1} : {})}; waiting.set(k, row);
    }
  }
  function push(coin, st, u, close, live) {
    st.tape.second(u, close); st.next = u + 1;
    const t = windowOf(u), s = u - t + 1;
    if (s >= GRID.from && s <= GRID.to && s % GRID.step === 0) evaluate(coin, st, t, s, live);
    else if (s === 1 && st.t !== t) { st.t = t; st.calls = {}; st.read = null; }
  }
  async function warm(coin, st) {
    const now = Math.floor(clock() / 1000), t = windowOf(now), from = t - WARM_SEC;
    const [mins, secs] = await Promise.all([klines(coin, '1m', t - WARM_MIN * 60, t), klines(coin, '1s', from, now)]);
    const next = Object.assign(fresh(), {busy: true}); state.set(coin, next);
    for (const [u, c] of mins) next.tape.minute(u / 60 + 1, c);
    next.next = from;
    for (const [u, c] of secs) { if (u < next.next) continue; if (u !== next.next) break; push(coin, next, u, c, false); }
    next.ready = next.next >= now - 30; next.busy = false; next.t ||= t;
    for (const m of MODES) { const c = made(coin, next.t, m); if (c) next.calls[m] = shown(c); }   // a call already made stays as it was
    if (!next.ready) { next.error = 'Price history incomplete'; next.fails = st.fails; pause(next, now); }
  }
  const pause = (st, now) => { st.fails++; st.wait = now + Math.min(60, 2 ** st.fails); };   // 2, 4, 8 ... 60 s, so a rate limit is respected
  async function step(coin) {
    const st = state.get(coin), now = Math.floor(clock() / 1000); if (st.busy || now < st.wait) return; st.busy = true;
    try {
      if (!st.ready || now - st.next > 900) { await warm(coin, st); return; }
      if (st.next >= now) return;
      const got = await klines(coin, '1s', st.next, now), before = st.next;
      for (const [u, c] of got) { if (u < st.next) continue; if (u !== st.next) break; push(coin, st, u, c, true); }
      st.stuck = st.next > before ? 0 : st.stuck + 1; st.fails = 0;
      if (st.stuck > 20) st.ready = false;                    // a hole in the feed: start again from full history
    } catch (e) { st.error = 'Price feed: ' + (e?.message || 'unavailable'); pause(st, now); }
    finally { st.busy = false; const s2 = state.get(coin); s2.busy = false; }
  }
  async function settle() {
    if (settling) return; settling = true;
    try {
      const now = clock() / 1000;
      for (const [k, row] of waiting) {
        if (now < row.t + WINDOW + 20) continue;
        let up = null; try { up = await result(row.coin, row.t); } catch { /* try again next time */ }
        if (typeof up !== 'boolean') { if (now > row.t + 6 * 3600) waiting.delete(k); continue; }
        waiting.delete(k); if (done.has(k)) continue;
        const r = {...row, up}; done.add(k); rows.push(r); if (rows.length > KEEP) done.delete(rows[0].coin + rows.shift().t);
        try { onSettled(r); } catch { /* recording must never stop the calls */ }
      }
    } finally { settling = false; }
  }
  function tally(mode, since = 0) {
    const all = {n: 0, w: 0, priced: 0, paid: 0, net: 0}, by = Object.fromEntries(coins.map(c => [c, {n: 0, w: 0}]));
    for (const r of rows) {
      const c = r.calls[mode]; if (!c || c.late || r.t < since || !by[r.coin]) continue;   // only calls shown in time count
      const win = (c.side === 'UP') === r.up; all.n++; by[r.coin].n++; if (win) { all.w++; by[r.coin].w++; }
      if (Number.isFinite(c.ask)) { const cost = (c.ask + .005) / .97 + .01; all.priced++; all.paid += c.ask; all.net += (win ? 1 : 0) - cost; }
    }
    return {...all, by};
  }
  function snapshot() {
    const now = clock() / 1000, t = windowOf(now);
    return {
      cuts: CUTS, now: Math.floor(now * 1000),
      coins: coins.map(coin => {
        const st = state.get(coin), current = st.t === t && st.ready, lag = Math.round(now - st.next);
        return {coin, open: t, ready: st.ready, stale: !st.ready || lag > 20, error: st.error, read: current ? st.read : null, calls: current ? st.calls : {}};
      }),
      record: Object.fromEntries(MODES.map(m => [m, {all: tally(m), day: tally(m, now - DAY)}])),
      since: rows[0]?.t ?? null,
      recent: [...waiting.values()].filter(r => r.t <= t).concat(rows.slice(-60)).sort((a, b) => b.t - a.t || coins.indexOf(a.coin) - coins.indexOf(b.coin)).slice(0, 60),
    };
  }
  return {
    // One coin failing never blocks the rest.
    tick: () => Promise.all(coins.map(step)).then(() => {}),
    settle, snapshot, tape: coin => state.get(coin).tape,
    add(list) { for (const r of list) if (validRow(r) && !done.has(r.coin + r.t)) { done.add(r.coin + r.t); rows.push(r); } rows.sort((a, b) => a.t - b.t); },
  };
}
export function validRow(r) {
  return Boolean(r) && COINS.includes(r.coin) && Number.isInteger(r.t) && r.t % WINDOW === 0 && typeof r.up === 'boolean' && r.calls && typeof r.calls === 'object' &&
    Object.entries(r.calls).every(([m, c]) => MODES.includes(m) && ['UP', 'DOWN'].includes(c?.side) && c.s >= GRID.from && c.s <= GRID.to && c.p >= .5 && c.p <= 1);
}
// Binance public candles. The newest closed ones can still change for about 1.5 s (measured 22 Dec 2026), so
// a candle counts only 2 s after its close. fetchJson(url) -> parsed JSON.
export function binanceKlines(fetchJson, base = 'https://data-api.binance.vision', clock = Date.now) {
  return async (coin, interval, from, to) => {
    const step = interval === '1s' ? 1 : 60, starts = []; for (let a = from; a < to; a += 1000 * step) starts.push(a);
    const parts = await Promise.all(starts.map(a => fetchJson(`${base}/api/v3/klines?symbol=${coin}USDT&interval=${interval}&startTime=${a * 1000}&endTime=${Math.min(to, a + 1000 * step) * 1000 - 1}&limit=1000`)));
    const out = []; for (const p of parts) for (const k of Array.isArray(p) ? p : []) { const u = k[0] / 1000, c = Number(k[4]); if (k[6] + FINAL < clock() && c > 0) out.push([u, c]); }
    return out;
  };
}
// Replay a finished stretch of seconds, for the page's last-24-hours record. Settled on Binance prices.
export function replay({coin, model, minutes, seconds, from, to}) {
  const tape = new Tape(), callers = Object.fromEntries(MODES.map(m => [m, createCaller(CUTS[m])])), out = [], open = new Map(); for (const [u, c] of minutes) tape.minute(u / 60 + 1, c);
  let last = null;
  for (const [u, c] of seconds) {
    if (last !== null && u !== last + 1) open.clear(); last = u; tape.second(u, c);
    const t = windowOf(u), s = u - t + 1; if (t < from || t >= to) { if (t >= to) break; continue; }
    if (s >= GRID.from && s <= GRID.to && s % GRID.step === 0) { const r = tape.read(t, s, model); if (r) for (const m of MODES) { const k = callers[m](t, s, r); if (k) { const row = open.get(t) || {coin, t, calls: {}, anchor: r.anchor}; row.calls[m] = {side: k.side, s, p: +k.p.toFixed(4), ask: null}; open.set(t, row); } } }
    if (s === WINDOW && open.has(t)) { const row = open.get(t), end = proxyResult(tape, t); if (end !== null) { delete row.anchor; out.push({...row, up: end}); } open.delete(t); }
  }
  return out;
}
// World settles on a one-minute average, so compare the minute before the close with the minute before the open.
export function proxyResult(tape, t) {
  const avg = e => { let a = 0; for (let j = e - 60; j < e; j++) { if (!tape.has(j)) return null; a += tape.px[j % tape.px.length]; } return a / 60; };
  const a = avg(t), b = avg(t + WINDOW); return a && b ? b >= a : null;
}

// Official World results, 15 June to 21 December 2026, scored once after the rule was frozen.
// ev is the average result per $1 share when every call is bought at World's archived ask, after fees.
export const TESTED = {
  strict: {n: 37336, w: 34477, perDay: 245.0, ev: -0.064},
  main: {n: 54291, w: 46624, perDay: 357.0, ev: -0.064},
  max: {n: 63240, w: 51417, perDay: 416.0, ev: -0.067},
};
// Server wiring: World's displayed ask at the call, World's official result, and an append-only record of
// calls that were made live. The record starts empty and is never filled from a replay.
export function openHyper5({file, modelFile = new URL('./hyper5-model.json', import.meta.url), klines, fetchMarket, markets, clock = Date.now}) {
  let history = []; try { history = fs.readFileSync(file, 'utf8').split('\n').flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } }); } catch { /* first run */ }
  const h = createHyper5({
    model: createModel(JSON.parse(fs.readFileSync(modelFile, 'utf8'))), klines, clock, history,
    async result(coin, t) {
      const {ticker} = tickerAt('WX' + coin + '15M', t * 1000), m = await fetchMarket(ticker);
      return m?.ticker === ticker && m.openTime === t && m.status === 'finalized' && ['yes', 'no'].includes(m.result) ? m.result === 'yes' : null;
    },
    ask(coin, side) { const m = markets().find(x => x.asset === coin); return m && !m.stale ? (side === 'UP' ? m.yesAsk : m.noAsk) : null; },
    onSettled: row => fs.appendFileSync(file, JSON.stringify(row) + '\n'),
  });
  return {tick: h.tick, settle: h.settle, snapshot() { const {recent, ...s} = h.snapshot(); return {...s, tested: TESTED}; }};
}
