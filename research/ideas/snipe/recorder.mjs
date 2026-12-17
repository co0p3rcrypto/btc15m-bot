// Live forward recorder for the funding-snipe test (read-only, no keys, no trading).
// For each funding hour T (UTC hh:00) up to LAST_T:
//   T-170s  select candidates: |predicted funding| >= 0.8 bp/h (predictedFundings HlPerp or assetCtx funding), max 70
//   T-150s  open one websocket: l2Book + trades for candidates and 4 liquid controls
//   T-120s..T+90s every 10 s: allMids (main + HIP-3 dexes) and predictedFundings; every 30 s: metaAndAssetCtxs
//   book snapshots (latest websocket book) at T-60,-30,-10,-5,+5,+10,+30,+60 s; REST l2Book fallback at -30/+30
//   T+95s   mechanics check: users who took the receiving side in the last 2 minutes before T -> their fills and funding
//   T+100s  fundingHistory for candidates (realised rate at T)
// Background (outside windows): every 120 s metaAndAssetCtxs + predictedFundings -> bg.jsonl
// Stops by itself after LAST_T's cycle, hard stop at LAST_T + 20 min.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Limiter, info, sleep } from './hl.mjs';

const TEST = process.env.TEST === '1';
const OUT = '/Users/cooperthorne/Downloads/btc15m-bot/research/data/snipe/live' + (TEST ? '/test' : '');
fs.mkdirSync(OUT, { recursive: true });
const LOG = `${OUT}/recorder.log`;
const log = (m) => fs.appendFileSync(LOG, `${new Date().toISOString()} ${m}\n`);
const lim = new Limiter({ perMin: 600, rps: 2, log });
const DEXES = ['', 'xyz', 'para', 'mkts', 'io'];
const H = 3600000;
const LAST_T = Date.parse(process.env.LAST_T || '2026-12-17T11:00:00Z');
const HARD_STOP = LAST_T + 20 * 60000;
const CAND_MIN = 0.00008;
const CAND_MAX = 70;
const CONTROLS = ['BTC', 'ETH', 'SOL', 'HYPE'];
const BOOK_OFFS = TEST ? [-30, -10, 10] : [-60, -30, -10, -5, 5, 10, 30, 60];
const TICK_FROM = TEST ? -30 : -120;
const TICK_TO = TEST ? 20 : 90;
const iso = (t) => new Date(t).toISOString();
const tag = (t) => iso(t).slice(0, 13).replace(/[-:T]/g, '');
const num = (x) => (x === null || x === undefined ? null : Number(x));
const sleepUntil = async (t) => { const d = t - Date.now(); if (d > 0) await sleep(d); };

function compactCtx(meta, ctx) {
  const o = {};
  meta.universe.forEach((u, i) => {
    if (u.isDelisted) return;
    const c = ctx[i];
    if (!c) return;
    o[u.name] = [num(c.funding), num(c.premium), num(c.oraclePx), num(c.markPx), num(c.midPx),
      c.impactPxs ? num(c.impactPxs[0]) : null, c.impactPxs ? num(c.impactPxs[1]) : null, num(c.openInterest), num(c.dayNtlVlm)];
  });
  return o;
}
async function fetchCtxAll() {
  const res = await Promise.all(DEXES.map((dex) => info(lim, dex ? { type: 'metaAndAssetCtxs', dex } : { type: 'metaAndAssetCtxs' }, { burst: true })));
  const out = {};
  res.forEach(([meta, ctx], i) => { out[DEXES[i] || 'main'] = compactCtx(meta, ctx); });
  return out;
}
async function fetchPf() {
  const pf = await info(lim, { type: 'predictedFundings' }, { burst: true });
  const o = {};
  for (const [coin, venues] of pf) {
    const v = Object.fromEntries((venues || []).map(([name, d]) => [name, d]));
    o[coin] = [num(v.HlPerp?.fundingRate), v.HlPerp?.nextFundingTime ?? null, num(v.BinPerp?.fundingRate), num(v.BybitPerp?.fundingRate)];
  }
  return o;
}
async function fetchMidsAll() {
  const res = await Promise.all(DEXES.map((dex) => info(lim, dex ? { type: 'allMids', dex } : { type: 'allMids' }, { burst: true })));
  const out = {};
  res.forEach((m, i) => {
    const o = {};
    for (const [k, v] of Object.entries(m)) if (!k.startsWith('@') && !k.startsWith('#')) o[k] = Number(v);
    out[DEXES[i] || 'main'] = o;
  });
  return out;
}

function inWindow(now) { const m = ((now % H) + H) % H; return m >= H - 200000 || m < 110000; }
let stopping = false;
async function bgLoop() {
  while (!stopping) {
    const t = Date.now();
    if (!inWindow(t)) {
      try {
        const [ctx, pf] = await Promise.all([fetchCtxAll(), fetchPf()]);
        fs.appendFileSync(`${OUT}/bg.jsonl`, JSON.stringify({ t, tr: Date.now(), ctx, pf }) + '\n');
      } catch (e) { log(`bg ERR ${e.message}`); }
    }
    await sleep(Math.max(1000, 120000 - (Date.now() - t)));
  }
}

function selectCandidates(ctx, pf) {
  const out = [];
  for (const [dex, m] of Object.entries(ctx)) {
    for (const [coin, a] of Object.entries(m)) {
      const ctxF = a[0];
      const pfF = dex === 'main' && pf[coin] ? pf[coin][0] : null;
      const absMax = Math.max(Math.abs(ctxF ?? 0), Math.abs(pfF ?? 0));
      if (absMax >= CAND_MIN) out.push({ coin, dex, ctxF, pfF, absMax, vlm: a[8] });
    }
  }
  out.sort((a, b) => b.absMax - a.absMax);
  return out.slice(0, CAND_MAX);
}

function openWs(coins, sink) {
  const st = { latest: {}, bbo: {}, bboLog: [], trades: [], nMsg: 0, open: false, closed: false, errors: 0 };
  let ws; let pinger;
  const connect = (attempt) => {
    try { ws = new WebSocket('wss://api.hyperliquid.xyz/ws'); } catch (e) { log(`ws ctor ERR ${e.message}`); return; }
    ws.addEventListener('open', () => {
      st.open = true;
      for (const coin of coins) {
        ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'l2Book', coin } }));
        ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'bbo', coin } }));
        ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'trades', coin } }));
      }
      pinger = setInterval(() => { try { ws.send(JSON.stringify({ method: 'ping' })); } catch {} }, 20000);
    });
    ws.addEventListener('message', (ev) => {
      st.nMsg += 1;
      let m; try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString()); } catch { return; }
      const recv = Date.now();
      if (m.channel === 'l2Book' && m.data) {
        const d = m.data;
        st.latest[d.coin] = { time: d.time, recv,
          bids: d.levels[0].slice(0, 20).map((l) => [Number(l.px), Number(l.sz), l.n]),
          asks: d.levels[1].slice(0, 20).map((l) => [Number(l.px), Number(l.sz), l.n]) };
      } else if (m.channel === 'bbo' && m.data && Array.isArray(m.data.bbo)) {
        const d = m.data; const b = d.bbo[0]; const a = d.bbo[1];
        const x = { time: d.time, recv, b: b ? [Number(b.px), Number(b.sz), b.n] : null, a: a ? [Number(a.px), Number(a.sz), a.n] : null };
        st.bbo[d.coin] = x;
        st.bboLog.push([d.coin, d.time, x.b ? x.b[0] : null, x.b ? x.b[1] : null, x.a ? x.a[0] : null, x.a ? x.a[1] : null]);
      } else if (m.channel === 'trades' && Array.isArray(m.data)) {
        for (const t of m.data) st.trades.push({ coin: t.coin, side: t.side, px: Number(t.px), sz: Number(t.sz), time: t.time, tid: t.tid, users: t.users, recv });
      }
    });
    ws.addEventListener('error', (e) => { if (st.closed) return; st.errors += 1; log(`ws error ${e.message || ''}`); });
    ws.addEventListener('close', () => {
      clearInterval(pinger);
      if (!st.closed && attempt < 3) { log(`ws closed early, reconnect ${attempt + 1}`); setTimeout(() => connect(attempt + 1), 1000); }
    });
  };
  connect(0);
  st.close = () => { st.closed = true; clearInterval(pinger); try { ws.close(); } catch {} };
  return st;
}

async function snapBooks(rec, ws, off, candCoins) {
  const snap = {};
  for (const [coin, b] of Object.entries(ws.latest)) snap[coin] = { ...b, bids: b.bids.slice(0, 20), asks: b.asks.slice(0, 20) };
  rec.books[off] = { t: Date.now(), books: snap };
  rec.bbos[off] = { t: Date.now(), bbo: JSON.parse(JSON.stringify(ws.bbo)) };
  if (off === -30 || off === 30) {
    // REST depth at the exact offset for the 15 most extreme candidates, plus any candidate without a websocket book
    const want = [...new Set(candCoins.slice(0, 15).concat(candCoins.filter((c) => !ws.latest[c])))];
    rec.restBooks[off] = {};
    for (const coin of want.slice(0, 45)) {
      try {
        const d = await info(lim, { type: 'l2Book', coin }, { burst: true });
        rec.restBooks[off][coin] = { time: d.time, recv: Date.now(),
          bids: d.levels[0].map((l) => [Number(l.px), Number(l.sz), l.n]), asks: d.levels[1].map((l) => [Number(l.px), Number(l.sz), l.n]) };
      } catch (e) { rec.notes.push(`restBook ${coin} ${e.message}`); }
    }
  }
}

async function doTick(rec, off) {
  const t = Date.now();
  try {
    const wantCtx = off % 30 === 0;
    const [mids, pf, ctx] = await Promise.all([fetchMidsAll(), fetchPf(), wantCtx ? fetchCtxAll() : Promise.resolve(null)]);
    rec.ticks.push({ off, t, tr: Date.now(), mids, pf });
    if (ctx) rec.ctxTicks.push({ off, t, tr: Date.now(), ctx });
  } catch (e) { rec.notes.push(`tick ${off} ${e.message}`); }
}

async function mechCheck(rec, T, trades, cands) {
  const rate = Object.fromEntries(cands.map((c) => [c.coin, c.dex === 'main' && c.pfF !== null ? c.pfF : c.ctxF]));
  const users = new Map();
  for (const tr of trades) {
    if (tr.time < T - 120000 || tr.time >= T) continue;
    const r = rate[tr.coin];
    if (r === undefined || Math.abs(r) < 1.5e-4 || !Array.isArray(tr.users)) continue;
    // taker on the receiving side: r<0 longs receive (aggressive buy, side B); r>0 shorts receive (aggressive sell, side A)
    if (r < 0 && tr.side === 'B' && !users.has(tr.users[0])) users.set(tr.users[0], { coin: tr.coin, t: tr.time, r });
    if (r > 0 && tr.side === 'A' && !users.has(tr.users[1])) users.set(tr.users[1], { coin: tr.coin, t: tr.time, r });
  }
  const list = [...users.entries()].slice(0, TEST ? 2 : 6);
  await sleepUntil(T + (TEST ? 25000 : 95000));
  for (const [user, x] of list) {
    try {
      const fills = await info(lim, { type: 'userFillsByTime', user, startTime: T - 180000, endTime: T + 1000 }, { estExtra: 1 });
      const fund = fills.length <= 400
        ? await info(lim, { type: 'userFunding', user, startTime: T - 1000, endTime: T + 95000 }, { estExtra: 1 }) : null;
      rec.mech.push({ user, coin: x.coin, r: x.r, tradeT: x.t, nFills: fills.length,
        fills: fills.filter((f) => f.coin === x.coin), funding: fund ? fund.filter((f) => f.delta?.coin === x.coin) : null });
    } catch (e) { rec.notes.push(`mech ${e.message}`); }
  }
}

async function fetchRealised(rec, T, coins) {
  for (const coin of coins) {
    try { rec.realised[coin] = await info(lim, { type: 'fundingHistory', coin, startTime: T - 2 * H + 1, endTime: T + 300000 }); }
    catch (e) { rec.notes.push(`realised ${coin} ${e.message}`); }
    await sleep(4500);
  }
}

function writeRec(rec, final) {
  const f = `${OUT}/cycle_${tag(rec.T)}.json.gz`;
  fs.writeFileSync(f, zlib.gzipSync(JSON.stringify(rec)));
  if (final) log(`cycle ${rec.iso} written ticks=${rec.ticks.length} ctxTicks=${rec.ctxTicks.length} books=${Object.keys(rec.books).length} realised=${Object.keys(rec.realised).length} mech=${rec.mech.length} notes=${rec.notes.length}`);
}

async function runCycle(T) {
  const rec = { T, iso: iso(T), ticks: [], ctxTicks: [], books: {}, bbos: {}, restBooks: {}, realised: {}, mech: [], notes: [] };
  await sleepUntil(T - 170000);
  const [ctx, pf] = await Promise.all([fetchCtxAll(), fetchPf()]);
  rec.sel = { t: Date.now(), ctx, pf };
  const cands = selectCandidates(ctx, pf);
  rec.candidates = cands;
  const coins = [...new Set(cands.map((c) => c.coin).concat(CONTROLS))];
  log(`cycle ${rec.iso} candidates=${cands.length} top=${cands.slice(0, 6).map((c) => `${c.coin}:${(c.absMax * 1e4).toFixed(1)}bp`).join(',')}`);
  await sleepUntil(T - 150000);
  const ws = openWs(coins, rec);
  const tasks = [];
  for (let o = TICK_FROM; o <= TICK_TO; o += 10) tasks.push(sleepUntil(T + o * 1000).then(() => doTick(rec, o)));
  for (const o of BOOK_OFFS) tasks.push(sleepUntil(T + o * 1000).then(() => snapBooks(rec, ws, o, cands.map((c) => c.coin))));
  await Promise.all(tasks);
  ws.close();
  rec.ws = { nMsg: ws.nMsg, nTrades: ws.trades.length, errors: ws.errors, open: ws.open };
  fs.writeFileSync(`${OUT}/trades_${tag(T)}.jsonl.gz`, zlib.gzipSync(ws.trades.map((t) => JSON.stringify(t)).join('\n')));
  fs.writeFileSync(`${OUT}/bbo_${tag(T)}.json.gz`, zlib.gzipSync(JSON.stringify(ws.bboLog)));
  rec.ws.nBbo = ws.bboLog.length;
  writeRec(rec, false);
  await mechCheck(rec, T, ws.trades, cands);
  await fetchRealised(rec, T, TEST ? coins.slice(0, 3) : coins);
  writeRec(rec, true);
  fs.writeFileSync(`${OUT}/status.json`, JSON.stringify({ lastCycle: rec.iso, at: iso(Date.now()), weight: lim.totalWeight, req: lim.totalReq, n429: lim.n429 }));
}

async function main() {
  log(`start pid=${process.pid} LAST_T=${iso(LAST_T)}`);
  setTimeout(() => { log('hard stop'); process.exit(0); }, Math.max(1000, HARD_STOP - Date.now()));
  let T = Math.ceil((Date.now() + 175000) / H) * H;
  if (TEST) { T = Math.ceil((Date.now() + 185000) / 10000) * 10000; await runCycle(T); log('test done'); process.exit(0); }
  bgLoop();
  while (T <= LAST_T) {
    try { await runCycle(T); } catch (e) { log(`cycle ${iso(T)} ERR ${e.stack}`); }
    T += H;
  }
  stopping = true;
  log(`done all cycles weight=${lim.totalWeight} req=${lim.totalReq} 429s=${lim.n429}`);
  process.exit(0);
}
main();
