// Trade recorder for HIP-4 BTC/ETH outcomes (companion to hip4_ws.mjs). Read-only websocket.
// Logs every public trade (side = aggressor: B buy / A sell, px, sz, users) for later markout
// analysis: do HIP-4 takers pay more than the Deribit-smile fair (i.e. is passive quoting paid)?
// Usage: node hip4_trades.mjs data/trades.jsonl [hours]
import { appendFileSync } from 'node:fs';
import { classify } from './analyze_snap.mjs';

const OUT = process.argv[2] || 'data/trades.jsonl';
const HOURS = +(process.argv[3] || 24);
const API = 'https://api.hyperliquid.xyz/info';
const log = (o) => appendFileSync(OUT, JSON.stringify(o) + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (b) => { const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };

const subscribed = new Set();
const seen = new Set();
let ws = null, alive = true;
const send = (o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

async function refresh() {
  const meta = await post({ type: 'outcomeMeta' });
  const now = Date.now();
  for (const o of meta.outcomes) {
    const c = classify(o);
    if (c.kind === 'other' || !['BTC', 'ETH', 'SOL', 'HYPE'].includes(c.asset) || !(c.t > now)) continue;
    for (const side of [0, 1]) {
      const coin = '#' + (o.outcome * 10 + side);
      if (!subscribed.has(coin)) { subscribed.add(coin); send({ method: 'subscribe', subscription: { type: 'trades', coin } }); }
    }
  }
}

function connect() {
  ws = new WebSocket('wss://api.hyperliquid.xyz/ws');
  ws.onopen = () => { log({ t: Date.now(), ev: 'open' }); for (const coin of subscribed) send({ method: 'subscribe', subscription: { type: 'trades', coin } }); };
  ws.onmessage = (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.channel !== 'trades') return;
    for (const x of m.data) {
      const k = x.coin + ':' + x.tid; if (seen.has(k)) continue; seen.add(k); // snapshot on subscribe repeats recent trades
      log({ t: x.time, c: x.coin, s: x.side, px: +x.px, sz: +x.sz, u: x.users, tid: x.tid });
    }
  };
  ws.onclose = () => { log({ t: Date.now(), ev: 'close' }); if (alive) setTimeout(connect, 2000); };
  ws.onerror = () => { try { ws.close(); } catch {} };
}

async function main() {
  const end = Date.now() + HOURS * 36e5;
  connect(); await sleep(1500); await refresh();
  setInterval(() => send({ method: 'ping' }), 30e3);
  while (Date.now() < end) { await sleep(60e3); try { await refresh(); } catch (e) { log({ t: Date.now(), err: String(e) }); } }
  alive = false; ws.close(); await sleep(500); process.exit(0);
}
main().catch((e) => { log({ t: Date.now(), err: 'fatal ' + e }); process.exit(1); });
