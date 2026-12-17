// Forward recorder for HIP-4 BTC/ETH price outcomes. Read-only: public websocket + info API
// + Deribit public book summaries. Nothing is signed or sent.
// Logs JSONL: top-of-book changes for every live BTC/ETH outcome (both sides), perp BBO,
// Deribit smiles every 5 min, outcome specs when first seen, and settlements.
// Usage: node hip4_ws.mjs data/ws.jsonl [hours]
import { appendFileSync } from 'node:fs';
import { classify } from './analyze_snap.mjs';
import { buildSmiles } from './fair.mjs';

const OUT = process.argv[2] || 'data/ws.jsonl';
const HOURS = +(process.argv[3] || 24);
const API = 'https://api.hyperliquid.xyz/info';
const WS = 'wss://api.hyperliquid.xyz/ws';
const ASSETS = ['BTC', 'ETH', 'SOL', 'HYPE'];
const DERIBIT = { BTC: ['BTC', 'BTC'], ETH: ['ETH', 'ETH'], SOL: ['USDC', 'SOL_USDC'], HYPE: ['USDC', 'HYPE_USDC'] };
const HORIZON = 48 * 36e5; // subscribe to outcomes settling within 48h (plus all touch markets)
const log = (o) => appendFileSync(OUT, JSON.stringify(o) + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (b) => { const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };

const specs = new Map();      // outcome id -> classification
const subscribed = new Set(); // coins
const lastTop = new Map();    // coin -> 'b|bs|a|as'
const lastPerp = new Map();   // coin -> {t, mid}
const settled = new Set();
let ws = null, alive = true;

function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }
function sub(coin, type = 'l2Book') { send({ method: 'subscribe', subscription: { type, coin } }); }

async function refreshMeta() {
  const meta = await post({ type: 'outcomeMeta' });
  const now = Date.now();
  for (const o of meta.outcomes) {
    const c = classify(o);
    if (c.kind === 'other' || !ASSETS.includes(c.asset) || !(c.t > now)) continue;
    if (c.kind !== 'touch' && c.t - now > HORIZON) continue;
    if (!specs.has(o.outcome)) {
      specs.set(o.outcome, c);
      log({ t: now, spec: { id: o.outcome, venue: o.venue || 'canon', ...c } });
    }
    for (const side of [0, 1]) {
      const coin = '#' + (o.outcome * 10 + side);
      if (!subscribed.has(coin)) { subscribed.add(coin); sub(coin); }
    }
  }
}

async function refreshDeribit() {
  const cache = {};
  for (const a of ASSETS) {
    const [cur, prefix] = DERIBIT[a];
    try {
      if (!cache[cur]) cache[cur] = (await (await fetch(`https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=${cur}&kind=option`)).json()).result;
      const rows = cache[cur].filter((o) => o.instrument_name.startsWith(prefix + '-'));
      const sm = buildSmiles(rows).filter((e) => e.t - Date.now() < 21 * 864e5); // next 3 weeks only
      log({ t: Date.now(), smile: a, exps: sm.map((e) => ({ exp: e.exp, t: e.t, F: e.F, pts: e.pts.map((p) => [p.K, +p.iv.toFixed(4)]) })) });
    } catch (e) { log({ t: Date.now(), err: 'deribit ' + a + ' ' + e }); }
  }
}

async function checkSettlements() {
  const now = Date.now();
  for (const [id, c] of specs) {
    if (settled.has(id) || c.t > now - 90e3) continue;
    try {
      const s = await post({ type: 'settledOutcome', outcome: id });
      if (s && s.settleFraction != null) { settled.add(id); log({ t: now, settle: { id, frac: +s.settleFraction, details: s.details } }); }
      else if (now - c.t > 6 * 36e5) { settled.add(id); log({ t: now, settle: { id, frac: null, details: 'not settled after 6h' } }); }
    } catch (e) { /* retry next round */ }
    await sleep(400);
  }
}

function onMsg(raw) {
  let m; try { m = JSON.parse(raw); } catch { return; }
  const now = Date.now();
  if (m.channel === 'l2Book') {
    const d = m.data, b = d.levels[0][0], a = d.levels[1][0];
    const key = `${b?.px}|${b?.sz}|${a?.px}|${a?.sz}`;
    if (lastTop.get(d.coin) === key) return;
    lastTop.set(d.coin, key);
    log({ t: d.time || now, c: d.coin, b: b ? +b.px : null, bs: b ? +b.sz : 0, a: a ? +a.px : null, as: a ? +a.sz : 0, b2: d.levels[0][1] ? [+d.levels[0][1].px, +d.levels[0][1].sz] : null, a2: d.levels[1][1] ? [+d.levels[1][1].px, +d.levels[1][1].sz] : null });
  } else if (m.channel === 'bbo') {
    const d = m.data, [b, a] = d.bbo || [];
    if (!b || !a) return;
    const mid = (+b.px + +a.px) / 2, last = lastPerp.get(d.coin);
    if (last && now - last.t < 250 && Math.abs(mid / last.mid - 1) < 2e-4) return;
    lastPerp.set(d.coin, { t: now, mid });
    log({ t: d.time || now, p: d.coin, b: +b.px, a: +a.px });
  }
}

function connect() {
  ws = new WebSocket(WS);
  ws.onopen = () => {
    log({ t: Date.now(), ev: 'open' });
    for (const c of ASSETS) sub(c, 'bbo');
    for (const coin of subscribed) sub(coin);
    lastTop.clear();
  };
  ws.onmessage = (ev) => onMsg(ev.data);
  ws.onclose = () => { log({ t: Date.now(), ev: 'close' }); if (alive) setTimeout(connect, 2000); };
  ws.onerror = () => { try { ws.close(); } catch {} };
}

async function main() {
  const end = Date.now() + HOURS * 36e5;
  connect();
  await sleep(1500);
  await refreshMeta(); await refreshDeribit();
  setInterval(() => send({ method: 'ping' }), 30e3);
  let k = 0;
  while (Date.now() < end) {
    await sleep(60e3); k++;
    try { await refreshMeta(); } catch (e) { log({ t: Date.now(), err: 'meta ' + e }); }
    if (k % 5 === 0) await refreshDeribit();
    if (k % 2 === 0) await checkSettlements();
  }
  alive = false; ws.close();
  await sleep(1000); process.exit(0);
}
main().catch((e) => { log({ t: Date.now(), err: 'fatal ' + e }); process.exit(1); });
