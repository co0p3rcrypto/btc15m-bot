// Read-only sampler: Vest public WS book+ticker vs Binance USDT-M bookTicker WS and Hyperliquid l2Book WS.
// No auth, no orders. One WS connection per host (streams, not polling) + one Vest REST call per 60 s.
// Writes one JSON line per second to data/samples_<start>.jsonl.
// Usage: node sampler.mjs <minutes>
import fs from 'node:fs';

const MIN = Number(process.argv[2] || 35);
const ASSETS = ['BTC', 'ETH', 'SOL', 'HYPE'];
const SIZES = [10_000, 50_000]; // USD notional for VWAP
const out = `data/samples_${Date.now()}.jsonl`;
fs.mkdirSync('data', { recursive: true });
const w = fs.createWriteStream(out);

const st = {}; for (const a of ASSETS) st[a] = { vest: null, vtick: null, bin: null, hl: null };

function vwap(levels, usd) { // levels [[px,qty],...] best first
  let rem = usd, cost = 0, qty = 0;
  for (const [p, q] of levels) {
    const px = +p, val = px * +q;
    if (val >= rem) { qty += rem / px; cost += rem; rem = 0; break; }
    qty += +q; cost += val; rem -= val;
  }
  return rem > 0 ? null : cost / qty;
}

function connect(name, url, onOpen, onMsg) {
  let ws;
  const go = () => {
    ws = new WebSocket(url);
    ws.onopen = () => onOpen(ws);
    ws.onmessage = (m) => { try { onMsg(JSON.parse(m.data), Date.now()); } catch {} };
    ws.onclose = () => { console.error(name, 'closed; reconnect in 5s'); setTimeout(go, 5000); };
    ws.onerror = (e) => console.error(name, 'err', e.message);
  };
  go();
  return () => ws;
}

// Vest
const vestWs = connect('vest', 'wss://ws.hz.vestmarkets.com/ws?version=1.0&xwebsocketserver=restserver0',
  (ws) => {
    ws.send(JSON.stringify({ method: 'SUBSCRIBE', params: ASSETS.flatMap((a) => [`${a}-PERP@depth`, `${a}-PERP@ticker`]), id: 1 }));
    setInterval(() => { try { ws.send(JSON.stringify({ method: 'PING', params: [], id: 2 })); } catch {} }, 20000);
  },
  (m, t) => {
    if (!m.channel) return;
    const [sym, ch] = m.channel.split('@'); const a = sym.replace('-PERP', '');
    if (!st[a]) return;
    if (ch.startsWith('depth')) st[a].vest = { t, bids: m.data.bids, asks: m.data.asks };
    else if (ch === 'ticker') st[a].vtick = { t, ts: m.tsMs, f: +m.data.oneHrFundingRate, cum: +m.data.cumFunding, idx: +m.data.indexPrice, mark: +m.data.markPrice };
  });

// Binance USDT-M futures bookTicker (combined stream)
connect('binance', `wss://fstream.binance.com/stream?streams=${ASSETS.map((a) => a.toLowerCase() + 'usdt@bookTicker').join('/')}`,
  () => {},
  (m, t) => { const d = m.data; if (!d?.s) return; const a = d.s.replace('USDT', ''); if (st[a]) st[a].bin = { t, bid: +d.b, ask: +d.a, E: d.E }; });

// Hyperliquid l2Book
connect('hl', 'wss://api.hyperliquid.xyz/ws',
  (ws) => {
    // bbo streams per block; l2Book is pushed only every ~10-18 s on this connection, so it is used for depth/impact only
    for (const a of ASSETS) {
      ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'bbo', coin: a } }));
      ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'l2Book', coin: a } }));
    }
    setInterval(() => { try { ws.send(JSON.stringify({ method: 'ping' })); } catch {} }, 30000);
  },
  (m, t) => {
    if (m.channel === 'bbo') { const d = m.data; if (st[d.coin] && d.bbo[0] && d.bbo[1]) st[d.coin].hbbo = { t, bid: +d.bbo[0].px, ask: +d.bbo[1].px }; return; }
    if (m.channel !== 'l2Book') return; const d = m.data; if (!st[d.coin]) return;
    const [b, k] = d.levels; st[d.coin].hl = { t, time: d.time, bids: b.map((l) => [l.px, l.sz]), asks: k.map((l) => [l.px, l.sz]) };
  });

// Vest REST funding snapshot every 60 s (1 req/min)
const fund = async () => {
  try {
    const r = await fetch(`https://api-gateway.hz.vestmarkets.com/v3/ticker/latest?symbols=${ASSETS.map((a) => a + '-PERP').join(',')}`);
    const j = await r.json(); w.write(JSON.stringify({ kind: 'vest_ticker', t: Date.now(), tickers: j.tickers }) + '\n');
  } catch (e) { console.error('rest', e.message); }
};
fund(); setInterval(fund, 60000);

setInterval(() => {
  const t = Date.now(); const row = { kind: 's', t };
  for (const a of ASSETS) {
    const s = st[a]; const r = {};
    if (s.vest?.bids?.length && s.vest?.asks?.length) {
      r.vb = +s.vest.bids[0][0]; r.va = +s.vest.asks[0][0]; r.vage = t - s.vest.t;
      for (const u of SIZES) { r[`vbuy${u / 1000}k`] = vwap(s.vest.asks, u); r[`vsell${u / 1000}k`] = vwap(s.vest.bids, u); }
    }
    if (s.vtick) { r.vf = s.vtick.f; r.vcum = s.vtick.cum; r.vidx = s.vtick.idx; r.vmark = s.vtick.mark; }
    if (s.bin) { r.bb = s.bin.bid; r.ba = s.bin.ask; r.bage = t - s.bin.t; }
    if (s.hbbo) { r.hb = s.hbbo.bid; r.ha = s.hbbo.ask; r.hage = t - s.hbbo.t; }
    if (s.hl?.bids?.length) {
      for (const u of SIZES) { r[`hbuy${u / 1000}k`] = vwap(s.hl.asks, u); r[`hsell${u / 1000}k`] = vwap(s.hl.bids, u); }
    }
    row[a] = r;
  }
  w.write(JSON.stringify(row) + '\n');
}, 1000);

console.error('writing', out, 'for', MIN, 'min');
setTimeout(() => { w.end(); process.exit(0); }, MIN * 60000);
