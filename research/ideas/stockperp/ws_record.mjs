// Read-only Hyperliquid WebSocket recorder for cross-dex stock-perp gaps (Idea 2). No REST requests, no accounts.
// usage: node ws_record.mjs <coins.json> <out.jsonl> <durationSec> [startAtIsoUtc]
// Streams per coin: bbo (every change), trades (every print), activeAssetCtx (<= every 2 s), l2Book depth summary (<= every 5 s);
// allMids per dex (<= every 2 s, overlapping coins only). Stops by itself after durationSec (hard watchdog +120 s).
import fs from 'node:fs';
const [coinsFile, outFile, durArg, startAt] = process.argv.slice(2);
const coins = JSON.parse(fs.readFileSync(coinsFile, 'utf8'));          // ["xyz:NVDA","io:NVDA",...]
const coinSet = new Set(coins);
const dexes = [...new Set(coins.map(c => c.split(':')[0]))];
const DUR = (+durArg || 7200) * 1000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
if (startAt) { const w = Date.parse(startAt) - Date.now(); if (w > 0) { console.log(`waiting ${Math.round(w / 1000)} s until ${startAt}`); await sleep(w); } }
const T0 = Date.now(), END = T0 + DUR;
setTimeout(() => { console.log('watchdog exit'); process.exit(0); }, DUR + 120e3).unref();
const out = fs.createWriteStream(outFile, { flags: 'a' });
const w = o => out.write(JSON.stringify(o) + '\n');
w({ k: 'start', t: T0, coins, dexes, end: END });
const lastCtx = {}, lastBook = {}, lastMids = {};
let ws, nMsg = 0, nConn = 0, stopping = false;
const bps = (p, m) => Math.abs(p / m - 1) * 1e4;
function depth(levels, mid) {       // cumulative notional within x bps of mid, and top-5 levels
  const o = {};
  for (const x of [5, 10, 25, 50, 100]) o['n' + x] = +levels.filter(l => bps(+l.px, mid) <= x).reduce((s, l) => s + (+l.px) * (+l.sz), 0).toFixed(0);
  o.top = levels.slice(0, 5).map(l => [+l.px, +l.sz]);
  return o;
}
function onMsg(ev) {
  nMsg++;
  let m; try { m = JSON.parse(ev.data); } catch { return; }
  const ch = m.channel, d = m.data, now = Date.now();
  if (ch === 'bbo') {
    const [b, a] = d.bbo || [];
    w({ k: 'b', t: now, st: d.time, c: d.coin, bp: b ? +b.px : null, bs: b ? +b.sz : null, ap: a ? +a.px : null, as: a ? +a.sz : null });
  } else if (ch === 'trades') {
    for (const x of d) w({ k: 't', t: now, st: x.time, c: x.coin, s: x.side, p: +x.px, z: +x.sz });
  } else if (ch === 'activeAssetCtx') {
    if (now - (lastCtx[d.coin] || 0) < 2000) return; lastCtx[d.coin] = now;
    const c = d.ctx; w({ k: 'x', t: now, c: d.coin, mark: +c.markPx, orc: +c.oraclePx, mid: c.midPx == null ? null : +c.midPx, f: +c.funding, prem: c.premium == null ? null : +c.premium, imp: c.impactPxs ? c.impactPxs.map(Number) : null, oi: +c.openInterest, vol: +c.dayNtlVlm });
  } else if (ch === 'l2Book') {
    if (now - (lastBook[d.coin] || 0) < 5000) return; lastBook[d.coin] = now;
    const [bids, asks] = d.levels; if (!bids?.length || !asks?.length) return;
    const mid = (+bids[0].px + +asks[0].px) / 2;
    w({ k: 'l', t: now, st: d.time, c: d.coin, mid, bid: depth(bids, mid), ask: depth(asks, mid) });
  } else if (ch === 'allMids') {
    const mids = d.mids || {}; const dex = d.dex || (Object.keys(mids)[0] || '').split(':')[0];
    if (now - (lastMids[dex] || 0) < 2000) return; lastMids[dex] = now;
    const sel = {}; for (const [k, v] of Object.entries(mids)) if (coinSet.has(k)) sel[k] = +v;
    w({ k: 'm', t: now, dex, mids: sel });
  } else if (ch === 'error') { w({ k: 'err', t: now, d }); }
}
async function connect() {
  nConn++;
  ws = new WebSocket('wss://api.hyperliquid.xyz/ws');
  ws.onmessage = onMsg;
  ws.onclose = e => { w({ k: 'close', t: Date.now(), code: e.code }); if (!stopping && Date.now() < END) setTimeout(connect, Math.min(30e3, 2e3 * nConn)); };
  ws.onerror = e => { w({ k: 'wserr', t: Date.now(), msg: String(e.message || e.type) }); };
  ws.onopen = async () => {
    w({ k: 'open', t: Date.now(), conn: nConn });
    const subs = [];
    for (const dex of dexes) subs.push({ type: 'allMids', dex });
    for (const c of coins) for (const type of ['bbo', 'trades', 'activeAssetCtx', 'l2Book']) subs.push({ type, coin: c });
    for (let i = 0; i < subs.length; i++) { if (ws.readyState !== 1) return; ws.send(JSON.stringify({ method: 'subscribe', subscription: subs[i] })); if (i % 10 === 9) await sleep(500); }
    w({ k: 'subscribed', t: Date.now(), n: subs.length });
  };
}
connect();
const ping = setInterval(() => { try { if (ws?.readyState === 1) ws.send(JSON.stringify({ method: 'ping' })); } catch { } }, 30e3);
const status = setInterval(() => console.log(new Date().toISOString(), 'msgs', nMsg, 'conns', nConn), 300e3);
while (Date.now() < END) await sleep(1000);
stopping = true; clearInterval(ping); clearInterval(status);
w({ k: 'stop', t: Date.now(), msgs: nMsg, conns: nConn });
try { ws.close(); } catch { }
out.end(() => { console.log('done', nMsg, 'msgs'); process.exit(0); });
