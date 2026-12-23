// Automatic buyer for the calls at 70 cents or less.
// It reads every open market at each Binance trade and at each change of World's price, with the same frozen model and cut-offs as the calls on the page, and picks a
// side at most once per market. Bitcoin's picks are the calls of its own rule (btc70.mjs). Most of these prices last under a second, so nobody can buy them by hand.
//
// PRACTICE is how it starts and stays: no wallet, no order. It writes down what an order would have met 0.2 to 1 second later, and how the market ended, and keeps a
// pretend account that started at $20. LIVE needs four things, all of them settings on the server: an owner and a server in countries World allows (or World's yes in
// writing for the owner), a wallet used for nothing else, and the switch. Then each pick is one $1 order with a hard limit of 70 cents on World's page. Orders are kept ready beforehand, because asking for one takes
// time and these prices do not last.
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {COINS, LENGTHS, CAP, LOW, Market, read, openModel} from './cap70-engine.mjs';
import {tickerAt} from './world-quotes.mjs';

export const FEE = .09, STAKE = 1_000_000;                    // World's fee on orders made with our key; one dollar in millionths
export const costAt = ask => ask / (1 - FEE * (1 - ask));     // what a share costs when World's page shows this price
export const LEAST = Math.floor(STAKE / costAt(CAP));         // the fewest shares, in millionths, a dollar may buy: this is the 70 cent limit
// The most that can go wrong. dayLoss and allLoss are dollars; money still in open markets counts as lost until they finish, so neither can be passed. cash and sol: the least the wallet must hold.
export const RULES = {dayLoss: 5, allLoss: 10, orders: 60, errors: 4, cash: 1.05, sol: .02};
// Tenths of a second: when an order might land after the pick. FIRST is the one shown on the page. World's price stream reaches us about STREAM ms after the fact
// (measured on 23 December 2026: 380 in Stockholm, 350 in Montreal, 470 in Singapore).
export const AFTER = [200, 300, 400, 500, 600, 800, 1000], FIRST = 400, STREAM = 380;
const CASH = 'CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH', DESK = 'LanderCPY8SMqLtqft8QHJSWe1efUTo8BSsqyGM6jXA', SWAP = 'DF1ow4tspfHX9JwWJsAb9epbkA8hmpSEAtxXy1V27QBH', BUDGET = 'ComputeBudget111111111111111111111111111111', SWAP_ID = 'f8c69e91e17587c8';
const GATHER = 10, QUIET = 2000, REFRESH = 23000, GOOD = 28000, TIP = 100000, DAY = 86400, KEEP = 50000, LANDS = 90000, HOUR15 = 900, AGAIN = 1000, HUSH = 3000, AIM = 1.01;
// World's order service refuses somewhere above 60 questions a minute (seen on 23 December 2026). Keeping orders ready stops at ROOM a minute, so there is always some left for a pick that has
// none. The sides most picks come from go first: over 34 days 77% were on 5-minute markets and 21% on 15-minute ones, and three in four at 50 cents or more. The 15-minute markets get at most REST
// of the questions, so the others are never short. Hourly ones are made on the spot.
const ROOM = 50, REST = 18, worth = (H, a) => (H === 300 ? 4 : 1) * (a >= .6 ? 5 : a >= .5 ? 2.4 : a >= .4 ? 1.3 : .6);
const num = x => typeof x === 'number' && Number.isFinite(x), why = e => String(e?.message || e).slice(0, 120);

// ---- World's orders. The service sends back an unsigned one; nothing is signed before openOrder has taken it apart and checkOrder has agreed with every part that matters.
const A58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function base58(b) { let n = BigInt('0x' + (Buffer.from(b).toString('hex') || '0')), s = ''; while (n > 0n) { s = A58[Number(n % 58n)] + s; n /= 58n; } for (const x of b) { if (x) break; s = '1' + s; } return s; }
// Two formats exist. 0: signatures first, some addresses only looked up on chain. 1: every address written out, signatures last.
export function openOrder(b64) {
  const b = Buffer.from(String(b64 ?? ''), 'base64'); let i = 0;
  const take = n => { if (i + n > b.length) throw Error('order is cut short'); i += n; return b.subarray(i - n, i); }, byte = () => take(1)[0], keysOf = n => Array.from({length: n}, () => base58(take(32)));
  const short = () => { let v = 0; for (let s = 0; s < 21; s += 7) { const x = byte(); v |= (x & 127) << s; if (x < 128) return v; } throw Error('order is not readable'); };
  if (b[0] === 129) {
    byte(); const n = take(3)[0], mask = take(4).readUInt32LE(), life = base58(take(32)), count = byte(), keys = keysOf(byte()); if (mask > 31 || (mask & 3) === 1 || (mask & 3) === 2) throw Error('order is not readable');
    const tip = mask & 3 ? Number(take(8).readBigUInt64LE()) : 0; for (const bit of [4, 8, 16]) if (mask & bit) take(4);
    const heads = Array.from({length: count}, () => { const h = take(4); return [h[0], h[1], h.readUInt16LE(2)]; }), steps = heads.map(([p, a, d]) => { take(a); return {program: keys[p], data: take(d)}; }), slot = i;
    take(64 * n); if (i !== b.length) throw Error('order has something extra'); return {bytes: b, slot, message: b.subarray(0, slot), life, keys, signers: keys.slice(0, n), steps, tip};
  }
  const n = short(), slot = i; take(64 * n); const from = i; if (byte() !== 128 || take(3)[0] !== n) throw Error('order is not readable');
  const keys = keysOf(short()), life = base58(take(32)), steps = Array.from({length: short()}, () => { const p = byte(); take(short()); return {program: keys[p], data: take(short())}; });
  for (let k = short(); k > 0; k--) { take(32); take(short()); take(short()); } if (i !== b.length) throw Error('order has something extra');
  const of = k => steps.find(s => s.program === BUDGET && s.data[0] === k)?.data, units = of(2)?.readUInt32LE(1) ?? 1.4e6, price = Number(of(3)?.readBigUInt64LE(1) ?? 0n);
  return {bytes: b, slot, message: b.subarray(from), life, keys, signers: keys.slice(0, n), steps, tip: Math.ceil(price * units / 1e6)};
}
// The order must be exactly the one asked for: one swap by World's own program, one dollar in, no worse than the limit, a small tip, and only our signature and World's desk's.
export function checkOrder(q, {owner, mint, least = LEAST}) {
  const no = s => { throw Error('order refused: ' + s); };
  if (q?.inputMint !== CASH || q.outputMint !== mint || String(q.inAmount) !== String(STAKE)) no('not what was asked for');
  const o = openOrder(q.transaction), [swap, more] = o.steps.filter(s => s.program !== BUDGET);
  if (o.signers.length !== 2 || o.signers[0] !== owner || o.signers[1] !== DESK) no('unexpected signers');
  if (!swap || more || swap.program !== SWAP || swap.data.length < 60 || swap.data.subarray(0, 8).toString('hex') !== SWAP_ID) no('unexpected step');
  const end = swap.data.subarray(-25), paid = Number(end.readBigUInt64LE(0)), quoted = Number(end.readBigUInt64LE(13)), slip = end.readUInt16LE(21), extra = end.readUInt16LE(23);
  if (paid !== STAKE || extra !== 0 || String(quoted) !== String(q.outAmount) || slip !== q.slippageBps || slip > 9999) no('amounts do not match');
  const shares = Math.floor(quoted * (10000 - slip) / 10000); if (!(shares >= least * .997)) no('limit is over 70 cents');
  if (!(o.tip <= TIP)) no('tip is too big'); return {...o, shares, quoted};
}
export function signOrder(o, sign) { const s = Buffer.from(sign(o.message)); if (s.length !== 64) throw Error('bad signature'); const w = Buffer.from(o.bytes); s.copy(w, o.slot); return {wire: w.toString('base64'), id: base58(s)}; }
// How much worse than the quoted number of shares the order may do, so that the limit is 70 cents whatever the price was when the order was made.
export const slipFor = shares => Math.max(0, Math.min(9900, Math.floor(1e4 * (1 - LEAST / shares))));

// ---- Counting. Practice: a pick is bought if World still sold it at 70 cents or less when the order would have landed. Live: what really happened.
export function tally(list, i = AFTER.indexOf(FIRST)) {
  const o = {picks: 0, known: 0, in: 0, right: 0, cost: 0, made: 0};
  for (const c of list) {
    o.picks++; if (typeof c.won !== 'boolean') continue; const live = c.mode === 'live', a = c.path?.[i], got = live ? c.got > 0 : num(a) && a <= CAP + 1e-6; if (live ? !c.end : !c.path) continue; o.known++; if (!got) continue;
    const paid = live ? c.paid : 1, shares = live ? c.got : 1 / costAt(a); o.in++; o.right += c.won ? 1 : 0; o.cost += paid / shares; o.made += (c.won ? shares : 0) - paid - (live ? c.fee || 0 : 0);
  }
  return o;
}

// ---- The practice account: pretend dollars that start when the account is opened, never before. The stakes were fixed for research/bankroll on 23 December 2026, before any
// result was worked out: a quarter of the Kelly amount on the chance less 5 points, at most 10% of the balance on one pick and 30% in open markets, never more than the $10
// World shows a price for, and nothing under a dollar. A stake is tied up until its market has ended and World's result is known.
export const ACCOUNT = {start: 20, trim: .05, part: .25, one: .10, open: .30, offer: 10, least: 1, ends: 30};
export function account(list, {start = ACCOUNT.start, now = Infinity} = {}, i = AFTER.indexOf(FIRST), r = ACCOUNT) {
  let cash = start, held = [], buys = 0, right = 0, low = start; const line = [], bets = new Map(), out = () => held.reduce((a, h) => a + h.stake, 0);
  const settle = t => { for (const h of held.filter(h => h.won !== null && h.end <= t).sort((a, b) => a.end - b.end)) { held.splice(held.indexOf(h), 1); cash += h.won ? h.stake / h.cost : 0; right += h.won ? 1 : 0; buys++; const v = cash + out(); low = Math.min(low, v); line.push([h.end, +v.toFixed(4)]); } };
  for (const c of [...list].sort((a, b) => a.ms - b.ms)) {
    const a = c.path?.[i]; if (!num(a) || a > CAP + 1e-6) continue; settle(c.ms / 1000);
    const cost = costAt(a), tied = out(), bank = cash + tied, stake = Math.min(r.part * (c.p - r.trim - cost) / (1 - cost) * bank, r.one * bank, r.open * bank - tied, r.offer, cash); if (!(stake >= r.least)) continue;
    cash -= stake; held.push({end: c.open + c.H + r.ends, stake, cost, won: c.won ?? null}); bets.set(c.id, {stake, made: typeof c.won === 'boolean' ? (c.won ? stake / cost : 0) - stake : null});
  }
  settle(now); return {start, now: cash + out(), open: out(), buys, right, low, line, bets};
}
// The same line for real orders: what they have won or lost so far, in dollars, after fees.
export function earned(list) {
  let v = 0, low = 0; const line = [], bets = new Map(); for (const c of list.filter(c => c.end && (c.got > 0 ? typeof c.won === 'boolean' : c.fee > 0)).sort((a, b) => a.open + a.H - b.open - b.H)) { const made = (c.won ? c.got : 0) - c.paid - (c.fee || 0); v += made; low = Math.min(low, v); line.push([c.open + c.H + ACCOUNT.ends, +v.toFixed(4)]); if (c.got > 0) bets.set(c.id, {stake: c.paid, made}); }
  return {start: 0, now: v, open: list.filter(c => c.got > 0 && typeof c.won !== 'boolean').reduce((a, c) => a + c.paid, 0), buys: bets.size, right: list.filter(c => bets.has(c.id) && c.won).length, low, line, bets};
}

// tapes: Binance seconds and trades by coin, kept by the calls on the page. apart: coins whose picks are handed in with take(), by their own rule. intact(coin, second): no trade has been missed.
// market(id) -> {status, result: true | false | null, mints: {UP, DOWN}}. desk: order(), send(), look(), bought() (see openDesk). wallet: {address, sign(bytes)}. funds() -> {cashUsd, sol}.
export function createBuyer({tapes, intact = () => true, model, cuts = model.cuts, market, desk = null, wallet = null, funds = null, solPrice = () => 0, record = () => {}, past = [], mode = 'practice', onBuy = () => {}, clock = Date.now, wait = (ms, f) => setTimeout(f, ms), coins = COINS, lengths = LENGTHS, rules = RULES, apart = []}) {
  const live = mode === 'live', open = new Map(), calls = new Map(), ready = new Map(), making = new Set(), again = new Map(), asks = [], due = {}; let heard = -Infinity, lag = 40, stopped = null, errors = 0, hush = 0, purse = null, stats = {looks: 0, reads: 0, failed: 0}, proof = null, opened = null, rev = 0;
  if (live && !(desk && wallet && funds)) throw Error('Live buying needs a desk, a wallet and its balance');
  for (const e of past) apply(e);
  if (!live && !opened) save({e: 'account', ms: Math.round(clock()), start: ACCOUNT.start});          // the practice account opens once, with nothing in it but the pretend $20
  const safely = f => { try { return f(); } catch (e) { stats.failed++; stats.why = why(e); } };

  // ---- The markets being watched: opened a few seconds early so no price is missed, one-hour markets only for their last 15 minutes.
  function watch() {
    const now = clock() / 1000;
    for (const coin of coins) for (const H of lengths) for (const at of [Math.floor(now / H) * H, Math.floor((now + 8) / H) * H]) {
      const {ticker} = tickerAt(`WX${coin}${H / 60}M`, at * 1000); if (open.has(ticker) || now < at + H - Math.min(H, HOUR15) - 8) continue;
      open.set(ticker, {id: ticker, coin, H, open: at, mk: new Market(coin, H, at), first: new Map(), next: 0, last: null, at: 0});
    }
    for (const [id, w] of open) if (now > w.open + w.H + 5) { open.delete(id); for (const side of ['UP', 'DOWN']) { ready.delete(id + side); again.delete(id + side); } }
    return [...open.keys()];
  }
  const askOf = (w, side) => clock() - heard < QUIET && w.last ? w.last[side === 'UP' ? 1 : 3] : null;
  // ---- One price from World: [yes bid, yes ask, no bid, no ask], stamped with its second. World's own record keeps the first price of each second, and so does this.
  function price(id, second, row) { const w = open.get(id); heard = clock(); if (!w) return; const k = second - w.open; if (k >= 0 && k < w.H && !w.first.has(k)) { w.first.set(k, row); if (k < w.next) w.next = k; } w.last = row; w.at = heard; safely(() => look(w)); }
  // Prices from before the stream was listening, from World's record: [[second, yes bid, yes ask, no bid, no ask], ...]
  function fill(id, rows) { const w = open.get(id); if (w) for (const [t, ...row] of rows) { const k = t - w.open; if (k >= 0 && k < w.H && !w.first.has(k)) { w.first.set(k, row); if (k < w.next) w.next = k; } } }
  // ---- One Binance trade has been added to the tape. Trades come in bursts, so look once, a moment after the first of them.
  function trade(coin, ms) { lag += (Math.min(400, Math.max(0, clock() - ms)) - lag) * .02; if (due[coin]) return; due[coin] = true; wait(GATHER, () => { due[coin] = false; for (const w of open.values()) if (w.coin === coin) safely(() => look(w)); }); }

  function look(w) {
    const now = clock(), {mk, H, coin} = w; if (!w.last || now - heard > QUIET || calls.has(w.id) || apart.includes(coin)) return;
    let t = Infinity; for (const c of coins) if (c !== 'HYPE' || coin === 'HYPE') t = Math.min(t, tapes[c].last + 1);      // the newest second whose start every coin has reached
    let d = Math.floor((now - lag - t * 1000) / 100); if (d < 1) { t--; d += 10; }                                       // a new second with nothing in it yet: still read the one before
    const s = t - w.open; if (!(d >= 1 && d <= 13) || s < Math.max(10, mk.off) || s >= H - 4) return; stats.looks++;
    for (let k = w.next; k < s; k++) { const r = w.first.get(k); if (r) mk.set(w.open + k, ...r); } w.next = s; mk.set(t, ...w.last);
    const r = read(tapes, mk, s, model, d); if (!r) return; stats.reads++; if (!r.alive || !intact(coin, t)) return;
    const best = r.sides.filter(x => x.p >= cuts[H]).sort((a, b) => b.p - a.p)[0]; if (best) pick(w, best, now, s + d / 10);
  }
  // A call by a coin's own rule, handed over the moment it is made. It is bought like any other pick.
  function take(c) { safely(() => { const w = open.get(c?.id); if (w && apart.includes(w.coin) && !calls.has(w.id)) pick(w, c, clock(), clock() / 1000 - w.open); }); }
  function pick(w, x, now, s) {
    save({e: 'pick', id: w.id, coin: w.coin, H: w.H, open: w.open, side: x.side, ms: Math.round(now), s: +s.toFixed(1), p: +x.p.toFixed(4), ask: +x.ask.toFixed(4), mode});
    const c = calls.get(w.id), path = []; if (live) buy(w, c).catch(e => save({e: 'end', id: c.id, note: why(e)}));
    AFTER.forEach((ms, i) => wait(ms + STREAM, () => { const a = askOf(w, x.side); path[i] = num(a) ? +a.toFixed(4) : null; if (i === AFTER.length - 1) save({e: 'path', id: w.id, path}); }));
  }

  // ---- Real orders. Everything from here to settle() runs only in live mode.
  const mine = () => [...calls.values()].filter(c => c.mode === 'live'), today = () => Math.floor(clock() / 1000 / DAY), dayOf = c => Math.floor(c.ms / 1000 / DAY), result = c => !c.end ? 0 : (c.won === undefined && c.got > 0 ? 0 : (c.won ? c.got : 0) - c.paid) - (c.fee || 0);
  // Why no order may go out right now, or null. Money still in open markets counts as lost until they finish.
  function barred() {
    const all = mine().filter(c => c.sig), day = all.filter(c => dayOf(c) === today()), risk = all.filter(c => !c.end || (c.got > 0 && c.won === undefined)), held = risk.reduce((a, c) => a + (c.end ? c.paid : 1), 0), lost = l => Math.max(0, -l.reduce((a, c) => a + result(c), 0));
    if (stopped) return stopped; if (errors >= rules.errors) return 'Stopped after ' + errors + ' errors in a row'; if (day.length >= rules.orders) return rules.orders + ' orders made today';
    for (const [l, most, when] of [[day, rules.dayLoss, 'today'], [all, rules.allLoss, 'in all']]) if (lost(l) + held + 1 > most + .02) return '$' + lost(l).toFixed(2) + ' lost ' + when + ' and $' + held.toFixed(2) + ' still in open markets: the most allowed is $' + most;
    if (!purse || clock() - purse.at > 180000) return 'The wallet cannot be read'; if (purse.cash - risk.filter(c => c.ms > purse.at).length < rules.cash) return 'Not enough CASH in the wallet'; if (purse.sol < rules.sol) return 'Not enough SOL in the wallet for fees'; return null;
  }
  async function make(w, side, owner, hurry = false) {
    w.mints ??= await market(w.id).then(m => { if (m.status !== 'active') throw Error('market is not open'); return m.mints; }); const mint = w.mints[side], a = askOf(w, side); if (!mint || !(a > 0 && a <= CAP)) throw Error('not on sale at 70 cents or less');
    let slip = slipFor(STAKE / costAt(a) / AIM), at, q; for (let n = 0; n < 2; n++) {
      at = clock(); asks.push([at, w.H]); try { q = await desk.order(mint, slip, owner); } catch (e) { if (/429/.test(why(e))) hush = clock() + HUSH; throw e; }
      const out = Number(q.outAmount), least = out * (1 - slip / 1e4); if (out < LEAST * .998) throw Error('not on sale at 70 cents or less'); if (least >= LEAST * .998 && (hurry || least <= LEAST * 1.04)) break; slip = slipFor(out / AIM);      // the price has moved since: ask again with a limit that fits
    }
    return {...checkOrder(q, {owner, mint}), made: at, took: clock() - at};
  }
  // Keep orders ready for the sides that could be picked, the likeliest first, one question at a time. An order is good for about half a minute. A side World has just refused waits a second,
  // then two, then four, so it cannot hold up the others, and when World says it is asked too often nothing is asked for three seconds.
  function stock() {
    if (!live || barred()) return; const now = clock(); while (asks.length && now - asks[0][0] > 60000) asks.shift(); if (asks.length >= ROOM || making.size >= 4 || now < hush) return; const full = asks.filter(x => x[1] > 300).length >= REST; let best = null;
    for (const w of open.values()) { const s = now / 1000 - w.open; if (w.H > HOUR15 || (w.H > 300 && full) || s < 6 || s > w.H - 6 || calls.has(w.id)) continue;
      for (const side of ['UP', 'DOWN']) { const k = w.id + side, a = askOf(w, side), o = ready.get(k); if (!(a >= LOW && a <= CAP) || (o && now - o.made < REFRESH) || making.has(k) || now < again.get(k)?.at) continue; const v = worth(w.H, a); if (!best || v > best.v) best = {w, side, k, v}; } }
    if (best) { const {w, side, k} = best; making.add(k); make(w, side, wallet.address).then(x => { ready.set(k, x); again.delete(k); }).catch(e => { stats.unmade = why(e); const n = (again.get(k)?.n ?? 0) + 1; again.set(k, {n, at: clock() + Math.min(15000, AGAIN * 2 ** (n - 1))}); }).finally(() => making.delete(k)); }
  }
  async function buy(w, c) {
    const bar = barred(); if (bar) return save({e: 'end', id: c.id, note: bar}); let o = ready.get(c.id + c.side), late = false; ready.delete(c.id + c.side);
    if (!o || clock() - o.made > GOOD) { late = true; o = await make(w, c.side, wallet.address, true); if (clock() - c.ms > 900) return save({e: 'end', id: c.id, note: 'No order was ready in time'}); }
    const {wire, id: sig} = signOrder(o, wallet.sign); save({e: 'sent', id: c.id, sig, ms: Math.round(clock() - c.ms), age: Math.round(clock() - o.made), late, until: Math.round(o.made + LANDS)});
    try { const said = await desk.send(wire); if (said !== sig) save({e: 'note', id: c.id, note: 'The desk answered with another number'}); errors = 0; } catch (e) { errors++; save({e: 'note', id: c.id, note: 'Desk: ' + why(e)}); }      // it may have gone through all the same: only the chain decides
    wait(900, () => follow(c.id));
  }
  // What became of an order, from the chain only.
  async function follow(id) {
    const c = calls.get(id); if (!c?.sig || c.end) return; const over = clock() > c.until; let r = null, bad = false; try { r = await desk.look(c.sig, over); } catch { bad = true; }
    if (r?.failed) return save({e: 'end', id, note: r.moved ? 'The price had moved' : 'Failed: ' + r.failed, fee: +(r.fee * solPrice()).toFixed(5) || 0});
    if (r?.done) try { const b = await desk.bought(c.sig, wallet.address, open.get(id)?.mints?.[c.side] ?? null); if (b?.shares > 0) { save({e: 'end', id, got: b.shares / 1e6, paid: b.paid / 1e6, fee: +((b.fee || 0) * solPrice()).toFixed(5)}); safely(() => onBuy(calls.get(id))); return; } } catch { /* not readable yet */ }
    if (over && !bad && !r) return save({e: 'end', id, note: 'It never landed'}); wait(over ? 15000 : 900, () => follow(id));
  }
  async function count() { if (wallet && funds) try { const f = await funds(); if (num(f?.cashUsd) && num(f?.sol)) purse = {cash: f.cashUsd, sol: f.sol, at: clock()}; } catch { /* the old balance runs out of date by itself */ } }

  // A rehearsal for practice mode: one unsigned order for an address made up on the spot, taken apart, checked and signed with a throwaway key, then dropped. It is never sent.
  async function rehearse() {
    if (!desk || live) return; const now = clock() / 1000, w = [...open.values()].find(x => now > x.open + 20 && now < x.open + x.H - 20 && ['UP', 'DOWN'].some(s => askOf(x, s) >= .3 && askOf(x, s) <= .68)); if (!w) return;
    const {privateKey, publicKey} = crypto.generateKeyPairSync('ed25519'), side = ['UP', 'DOWN'].find(s => askOf(w, s) >= .3 && askOf(w, s) <= .68), owner = base58(publicKey.export({type: 'spki', format: 'der'}).subarray(-32));
    try { const o = await make(w, side, owner), s = signOrder(o, m => crypto.sign(null, m, privateKey)); proof = {at: Math.round(clock()), ok: Boolean(s.id), ms: o.took}; } catch (e) { proof = {at: Math.round(clock()), ok: false, why: why(e)}; }
  }

  let settling = false;
  async function settle() {
    if (settling) return; settling = true;
    try { const now = clock() / 1000; for (const c of calls.values()) { if (typeof c.won === 'boolean' || now < c.open + c.H + 15) continue; if (now > c.open + c.H + 12 * 3600) { if (!c.sig || c.end) calls.delete(c.id); continue; } try { const m = await market(c.id); if (typeof m?.result === 'boolean') save({e: 'result', id: c.id, up: m.result}); } catch { /* next time */ } } } finally { settling = false; }
  }
  // ---- The record: every event is written once, before anything acts on it, and replayed the same way after a restart.
  function apply(e) {
    rev++; if (e?.e === 'account') { if (e.ms > 0 && e.start > 0) opened = {ms: e.ms, start: e.start}; return; }
    if (e?.e === 'stop') { stopped = String(e.why || 'Stopped by you'); return; } if (e?.e === 'start') { stopped = null; errors = 0; return; }
    if (e?.e === 'pick') { if (!calls.has(e.id) && COINS.includes(e.coin) && LENGTHS.includes(e.H) && ['UP', 'DOWN'].includes(e.side)) { const {e: _, ...c} = e; calls.set(c.id, c); if (calls.size > KEEP) calls.delete(calls.keys().next().value); } return; }
    const c = calls.get(e?.id); if (!c) return;
    if (e.e === 'path' && Array.isArray(e.path)) c.path ||= e.path; else if (e.e === 'sent') { c.sig = e.sig; c.until = e.until; c.sentMs = e.ms; } else if (e.e === 'end' && !c.end) { c.end = true; c.got = e.got || 0; c.paid = e.paid || 0; c.fee = e.fee || 0; c.note = e.note ?? null; }
    else if (e.e === 'result' && typeof e.up === 'boolean' && c.won === undefined) c.won = (c.side === 'UP') === e.up;
  }
  function save(e) { apply(e); try { record(e); } catch { if (live && !stopped) stopped = 'The record cannot be written'; } }
  // Everything that has to go through all the picks, worked out again only when something new was written or a second has passed.
  const kept = {rev: -1, sec: -1, value: null};
  function counted() {
    const sec = Math.floor(clock() / 1000); if (kept.rev === rev && kept.sec === sec) return kept.value; kept.rev = rev; kept.sec = sec;
    const all = [...calls.values()].filter(c => c.mode === mode && (live || c.ms >= opened.ms)), i = AFTER.indexOf(FIRST), {bets, line, ...sums} = live ? earned(all) : account(all, {start: opened.start, now: clock() / 1000});
    return kept.value = {all: tally(all), day: tally(all.filter(c => c.ms >= clock() - DAY * 1000)), waits: AFTER.map((ms, k) => [ms / 1000, tally(all.filter(c => c.path && typeof c.won === 'boolean'), k)]), account: {...sums, since: live ? all[0]?.ms ?? null : opened.ms, most: ACCOUNT.one, line: line.slice(-3000)},
      last: all.slice(-6).reverse().map(c => ({coin: c.coin, H: c.H, side: c.side, ms: c.ms, ask: c.ask, p: c.p, won: c.won ?? null, price: live ? (c.got > 0 ? +(c.paid / c.got).toFixed(4) : null) : c.path?.[i] ?? null, in: live ? (c.end ? c.got > 0 : null) : c.path ? num(c.path[i]) && c.path[i] <= CAP + 1e-6 : null, stake: bets.get(c.id)?.stake ?? null, made: bets.get(c.id)?.made ?? null, note: c.note ?? null}))};
  }
  function snapshot() {
    return {mode, now: Math.round(clock()), stake: 1, cap: CAP, wait: FIRST / 1000, fresh: clock() - heard < QUIET, watching: open.size, stopped, held: live ? barred() : null, ready: [...ready.values()].filter(o => clock() - o.made < GOOD).length, purse: purse ? {cash: purse.cash, sol: purse.sol} : null, rules, proof, ...counted(), stats: {...stats, lag: Math.round(lag)}};
  }
  if (live) for (const c of calls.values()) if (c.sig && !c.end) wait(2000, () => follow(c.id));            // orders that were on their way when the server last stopped
  return {watch, price, fill, trade, take, stock, settle, count, rehearse, snapshot, stop: (on, note) => save(on ? {e: 'stop', why: note} : {e: 'start'}), heard: () => heard, open};
}

// ---- World's order service and desk, and a public Solana server to see what became of an order. The key stays on the server.
// Lines to World are kept open: a new one takes half a second more, which is longer than most of these prices last.
export function openLine() {
  const kinds = {'https:': [https, new https.Agent({keepAlive: true})], 'http:': [http, new http.Agent({keepAlive: true})]};
  return (url, {method = 'GET', headers = {}, body, signal} = {}) => new Promise((ok, no) => {
    const [kind, agent] = kinds[new URL(url).protocol], q = kind.request(url, {method, agent, signal, headers: body ? {...headers, 'content-length': Buffer.byteLength(body)} : headers}, r => {
      const got = []; r.on('data', b => got.push(b)); r.on('error', no); r.on('end', () => ok({ok: r.statusCode >= 200 && r.statusCode < 300, status: r.statusCode, json: async () => JSON.parse(Buffer.concat(got).toString())}));
    });
    q.on('error', e => { e.hungUp = q.reusedSocket && e.code === 'ECONNRESET'; no(e); }); q.end(body);
  });
}
export function openDesk({key, rpc = 'https://api.mainnet-beta.solana.com', service = 'https://quote-api.world.xyz', desk = 'https://lander.world.xyz', ask = openLine(), read = fetch}) {
  const H = {'x-api-key': key, 'content-type': 'application/json'};
  const json = async (url, o, ms, by = ask) => { const r = await by(url, {...o, signal: AbortSignal.timeout(ms)}), j = await r.json().catch(() => null); if (!r.ok || !j) throw Error(j?.code || j?.msg || j?.error?.message || 'HTTP ' + r.status); if (j.error) throw Error(j.error.message || 'refused'); return j; };
  const call = async (url, headers, method, params, ms, by) => (await json(url, {method: 'POST', headers, body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params})}, ms, by)).result, chain = (m, p) => call(rpc, {'content-type': 'application/json'}, m, p, 6000, read);
  return {
    // World refuses an order whose price is some way off the best one on show, just when a price is moving. The limit of 70 cents is inside the order itself, so that guard is not needed.
    order: (mint, slip, owner) => json(`${service}/order?${new URLSearchParams({userPublicKey: owner, inputMint: CASH, outputMint: mint, amount: String(STAKE), slippageBps: String(slip), priceImpactTolerancePct: '100', dynamicComputeUnitLimit: 'true', prioritizationFeeLamports: 'high', prioritizationFeeMaxLamports: String(TIP), transactionVersion: 'v1'})}`, {headers: H}, 4000),
    // Sent once and never again by itself: an order that lands late would buy after the reason for it has gone. Only if World had just closed the line does the same order go
    // straight out on a new one. The chain takes an order once, however often it is sent.
    async send(wire) { const go = () => call(desk, H, 'sendTransaction', [wire, {encoding: 'base64', skipPreflight: true, maxRetries: 0}], 5000); try { return await go(); } catch (e) { if (!e.hungUp) throw e; return go(); } },
    // World closes a line after a minute of silence. A question it has no answer to keeps a few of them open, since coins often jump together.
    warm: (lines = 3) => Promise.allSettled(Array.from({length: lines}, () => call(desk, H, 'getHealth', [], 4000))),
    async look(sig, deep) { const s = (await chain('getSignatureStatuses', [[sig], {searchTransactionHistory: Boolean(deep)}]))?.value?.[0]; if (!s) return null; if (s.err) return {failed: JSON.stringify(s.err).slice(0, 80), moved: JSON.stringify(s.err).includes('15001'), fee: 1.8e-5}; return {done: ['confirmed', 'finalized'].includes(s.confirmationStatus)}; },
    async bought(sig, owner, mint) {
      const t = await chain('getTransaction', [sig, {encoding: 'json', commitment: 'confirmed', maxSupportedTransactionVersion: 1}]), m = t?.meta; if (!m || m.err) return null;
      const sum = (l, f) => (l || []).filter(b => b.owner === owner && f(b.mint)).reduce((a, b) => a + Number(b.uiTokenAmount.amount), 0), is = x => x === CASH, out = x => mint ? x === mint : x !== CASH;
      return {paid: sum(m.preTokenBalances, is) - sum(m.postTokenBalances, is), shares: sum(m.postTokenBalances, out) - sum(m.preTokenBalances, out), fee: m.fee / 1e9};
    },
  };
}

// Places World does not allow, from both of its lists as read on 23 December 2026: docs.world.xyz/countries (36 places) and the longer world.xyz/support/which-countries-can-use-world, which also
// has Canada and New Zealand. The rule is about the person as much as the server. So no real order is made from a server in one of these places, or from one that does not say where it is, and
// none for an owner who is in one of them unless World has said yes in writing. Railway tells its servers which of its four regions they run in, and all four are listed, so there nothing else
// is believed.
export const BARRED = 'AE AF AO AU BE BF BG BI BO BR BY CA CD CF CH CI CM CN CU DE DZ ET FR GB HT HU IE IN IQ IR IT JP KE KP LA LB LY MC ML MM MT MZ NA NE NI NL NZ PL PT RU SD SG SK SO SS SY TH TR TW UA UM US VE YE ZW'.split(' ');
const REGIONS = {'asia-southeast': 'SG', 'europe-west': 'NL', 'us-': 'US'};
export const countryOf = v => { const c = String(v ?? '').trim().toUpperCase(); return /^[A-Z]{2}$/.test(c) ? c : null; };
export function placeOf(env) {
  if (env.RAILWAY_PROJECT_ID || env.RAILWAY_REPLICA_REGION) return REGIONS[Object.keys(REGIONS).find(k => String(env.RAILWAY_REPLICA_REGION).startsWith(k))] ?? null;
  return countryOf(env.SERVER_COUNTRY);
}
export const allowed = place => /^[A-Z]{2}$/.test(place ?? '') && !BARRED.includes(place);
const country = c => { try { return new Intl.DisplayNames('en', {type: 'region'}).of(c); } catch { return c; } };
// What is still missing before real orders, in order. All of it is settings on the server; nothing on the page can change it. owner: the country the owner is in. agreed: World has said yes to them.
export function needs({place, owner, agreed, wallet, purse, on}) {
  const listed = c => Boolean(c) && !allowed(c);
  return [{what: listed(owner) ? "World's yes in writing. " + country(owner) + ' is on its list of places that may not trade' : 'You are in a country World allows', done: allowed(owner) || (listed(owner) && Boolean(agreed))},
    {what: 'The bot runs in a country World allows' + (listed(place) ? ". It is in " + country(place) + " now, which is on World's list" : ''), done: allowed(place)},
    {what: 'A wallet just for the bot', done: Boolean(wallet)}, {what: 'CASH and a little SOL in that wallet' + (purse ? '. It holds $' + purse.cash.toFixed(2) + ' and ' + purse.sol + ' SOL now' : ''), done: Boolean(purse && purse.cash >= RULES.cash && purse.sol >= RULES.sol)},
    {what: 'You turn real orders on', done: Boolean(on)}];
}

// ---- Server wiring. cap70: the running calls service, whose Binance stream and tapes are shared. Socket: a WebSocket that can send headers (World's price stream needs the key).
export function openBuyer({file, cap70, key, get, worldBase, worldHeaders = {}, Socket, stream = 'wss://api.world.xyz/api/v1/ws', modelFile = new URL('./cap70-model.bin.gz', import.meta.url), want = 'practice', place = null, owner = null, agreed = false, wallet = null, funds = null, rpc, desk = key ? openDesk({key, rpc}) : null, onBuy, clock = Date.now, coins = COINS}) {
  const mode = needs({place, owner, agreed, wallet, on: want === 'live'}).every((x, i) => i === 3 || x.done) ? 'live' : 'practice', q = encodeURIComponent;
  let past = []; try { past = fs.readFileSync(file, 'utf8').split('\n').flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } }); } catch { /* first run */ }
  const world = (path, timeoutMs) => get(worldBase + path, {timeoutMs, headers: worldHeaders});
  async function market(id) { const m = await world('market/' + q(id), 4500), a = m?.accounts?.[CASH]; if (m?.ticker !== id) throw Error('unexpected market'); return {status: m.status, result: m.status === 'finalized' && ['yes', 'no'].includes(m.result) ? m.result === 'yes' : null, mints: {UP: a?.yesMint, DOWN: a?.noMint}}; }
  const svc = createBuyer({tapes: cap70.service.tapes, intact: cap70.service.intact, model: openModel(gunzipSync(fs.readFileSync(modelFile))), market, desk, wallet, funds, past, mode, onBuy, clock, coins, apart: cap70.own ?? [], record: e => fs.appendFileSync(file, JSON.stringify(e) + '\n'), solPrice: () => { const t = cap70.service.tapes.SOL; return t.last > 0 ? t.px[t.last & 32767] : 0; }});
  cap70.hear(svc.trade); cap70.hearOwn?.(svc.take);
  let ws = null, up = false, tries = 0, next = 0, since = 0, warmed = 0; const on = new Set(), send = (type, tickers) => { if (up && tickers.length) ws.send(JSON.stringify({type, channel: 'world_prices', tickers})); };
  function connect() {
    let me; since = clock(); try { me = ws = new Socket(stream, {headers: {'x-api-key': key}}); } catch { drop(); return; }
    me.onopen = () => { if (me !== ws) return; up = true; on.clear(); listen(); }; me.onclose = me.onerror = () => { if (me === ws) drop(); };
    me.onmessage = e => { if (me !== ws) return; let m; try { m = JSON.parse(String(e.data)); } catch { return; } if (m.channel !== 'world_prices' || !m.market_ticker) return; tries = 0; const f = v => v == null ? null : Number(v); const row = [f(m.yes_bid), f(m.yes_ask), f(m.no_bid), f(m.no_ask)]; cap70.price?.(m.market_ticker, row); svc.price(m.market_ticker, m.timestamp, row); };
  }
  function drop() { const old = ws; ws = null; up = false; next = clock() + Math.min(30000, 1000 * 2 ** tries++); if (old) { old.onopen = old.onmessage = old.onclose = null; old.onerror = () => {}; try { old.close(); } catch { /* already gone */ } } }
  // Listen to the markets that are open now or about to open; for one already under way, get the prices missed so far from World's record.
  function listen() {
    const ids = svc.watch(), add = ids.filter(i => !on.has(i)), gone = [...on].filter(i => !ids.includes(i)); if (!up) return; send('subscribe', add); send('unsubscribe', gone); for (const i of gone) on.delete(i);
    for (const id of add) { on.add(id); const w = svc.open.get(id), from = w.open + w.mk.off, now = Math.floor(clock() / 1000); if (now > from + 1) setTimeout(() => backfill(id, from).catch(() => {}), 1500); }
  }
  async function backfill(id, from) {
    const j = await world(`market/${q(id)}/price-history?startTs=${from}&endTs=${Math.floor(clock() / 1000)}&resolution=1`, 4000), by = new Map(), real = (p, n) => num(p) && num(n) && p * n >= 1 ? p : null;
    for (const [k, side] of [[1, j.yes], [3, j.no]]) for (const x of side ?? []) { let r = by.get(x.ts); if (!r) by.set(x.ts, r = [x.ts, null, null, null, null]); r[k] = real(x.bid, x.bidQty); r[k + 1] = real(x.ask, x.askQty); } const rows = [...by.values()].sort((a, b) => a[0] - b[0]); svc.fill(id, rows); cap70.before?.(id, rows);
  }
  return {
    service: svc, mode, start() { connect(); svc.count(); },
    tick() { if (ws && clock() - Math.max(since, svc.heard()) > 8000) drop(); if (!ws && clock() >= next) connect(); listen(); if (mode === 'live' && clock() - warmed > 25000) { warmed = clock(); desk.warm?.(); } }, stock: svc.stock, settle: svc.settle, count: svc.count, rehearse: svc.rehearse, stop: svc.stop,
    snapshot: () => { const s = svc.snapshot(); return {...s, address: wallet?.address ?? null, todo: needs({place, owner, agreed, wallet, purse: s.purse, on: want === 'live'})}; }, close() { const old = ws; ws = null; up = false; next = Infinity; if (old) { old.onopen = old.onmessage = old.onclose = null; old.onerror = () => {}; try { old.close(); } catch { /* already gone */ } } },
  };
}
