// Compare a HIP-4 book snapshot with Deribit-smile fair values (BTC/ETH outcomes).
// Usage: node analyze_snap.mjs data/snap1.json [deribitDir]
// Edge columns are per $1 share: buyYes = fair - askYes, buyNo = (1-fair) - askNo.
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { parseDesc, utcStamp } from './hip4_snap.mjs';
import { buildSmiles, digital, scalarLong, oneTouch } from './fair.mjs';

const API = 'https://api.hyperliquid.xyz/info';
const post = async (b) => (await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).json();
const getJson = async (u) => (await fetch(u)).json();

export function classify(o) {
  const d = parseDesc(o.description), name = (o.name || '').replace('template:', '');
  if (name === 'Recurring' && d.class === 'priceBinary') return { kind: 'digital', asset: d.underlying, K: +d.targetPrice, t: utcStamp(d.expiry), src: 'HL mark interp' };
  if (name === 'binaryPrice') return { kind: 'digital', asset: d.perp, K: +d.threshold, t: utcStamp(d.time), src: d.priceDescription + ' ' + d.seconds + 's' };
  if (name === 'binaryPriceExternal') return { kind: 'digital', asset: d.shortName, K: +d.threshold, t: utcStamp(d.time), src: 'Chainlink ' + d.seconds + 's' };
  if (name === 'scalarPrice') return { kind: 'scalar', asset: d.perp, L: +d.low, H: +d.high, t: utcStamp(d.time), src: d.priceDescription };
  if (name === 'priceTouch') return { kind: 'touch', asset: d.perp, K: +d.target, t: utcStamp(d.time), src: d.priceDescription };
  return { kind: 'other', name, d };
}

function top(b) { return b && !b.err ? { bid: b.bids[0]?.[0] ?? null, bidSz: b.bids[0]?.[1] ?? 0, ask: b.asks[0]?.[0] ?? null, askSz: b.asks[0]?.[1] ?? 0, t: b.t } : null; }

async function main() {
  const snap = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const dir = process.argv[3];
  const chains = {};
  for (const c of ['BTC', 'ETH']) {
    const f = dir && `${dir}/deribit_${c}.json`;
    chains[c] = buildSmiles((f && existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : await getJson(`https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=${c}&kind=option`)).result);
  }
  const times = Object.values(snap.books).map((b) => b.t).filter(Boolean);
  const t0 = Math.min(...times) - 120e3, t1 = Math.max(...times) + 120e3;
  const px = {};
  for (const c of ['BTC', 'ETH']) px[c] = await post({ type: 'candleSnapshot', req: { coin: c, interval: '1m', startTime: t0, endTime: t1 } });
  const spotAt = (c, t) => { // linear inside the minute candle
    const k = px[c].find((x) => t >= x.t && t <= x.T) || px[c][px[c].length - 1];
    const f = Math.min(1, Math.max(0, (t - k.t) / 60000)); return +k.o + (+k.c - +k.o) * f;
  };
  const rows = [];
  for (const o of snap.meta.outcomes) {
    const c = classify(o); if (c.kind === 'other' || !['BTC', 'ETH'].includes(c.asset)) continue;
    const y = top(snap.books['#' + (o.outcome * 10)]), n = top(snap.books['#' + (o.outcome * 10 + 1)]);
    if (!y || !n) continue;
    const t = y.t || snap.at, S = spotAt(c.asset, t);
    let fair, info;
    if (c.kind === 'digital') { info = digital(chains[c.asset], S, c.K, c.t, t); fair = info?.p; }
    if (c.kind === 'scalar') { fair = scalarLong(chains[c.asset], S, c.L, c.H, c.t, t); info = { tauH: (c.t - t) / 36e5 }; }
    if (c.kind === 'touch') { info = oneTouch(chains[c.asset], S, c.K, c.t, t); fair = info?.p; }
    if (fair == null || !(c.t > t)) continue;
    rows.push({ id: o.outcome, venue: o.venue || 'canon', kind: c.kind, asset: c.asset, K: c.K ?? `${c.L}-${c.H}`, hoursLeft: +((c.t - t) / 36e5).toFixed(2), S: +S.toFixed(2), fair: +fair.toFixed(4),
      yBid: y.bid, yAsk: y.ask, yAskSz: y.askSz, nBid: n.bid, nAsk: n.ask, nAskSz: n.askSz,
      buyYes: y.ask != null ? +(fair - y.ask).toFixed(4) : null, buyNo: n.ask != null ? +((1 - fair) - n.ask).toFixed(4) : null, src: c.src });
  }
  rows.sort((a, b) => Math.max(b.buyYes ?? -1, b.buyNo ?? -1) - Math.max(a.buyYes ?? -1, a.buyNo ?? -1));
  const fmt = (x) => (x == null ? '   -   ' : String(x).padEnd(7));
  console.log('id     venue kind    asset K            hrs     S          fair    yBid    yAsk    nBid    nAsk    buyYes  buyNo   (yAskSz/nAskSz)');
  for (const r of rows) console.log(String(r.id).padEnd(6), r.venue.padEnd(5), r.kind.padEnd(7), r.asset.padEnd(5), String(r.K).padEnd(12), String(r.hoursLeft).padEnd(7), String(r.S).padEnd(10), fmt(r.fair), fmt(r.yBid), fmt(r.yAsk), fmt(r.nBid), fmt(r.nAsk), fmt(r.buyYes), fmt(r.buyNo), r.yAskSz + '/' + r.nAskSz);
  if (process.argv[4]) writeFileSync(process.argv[4], JSON.stringify(rows, null, 1));
}
if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
