// Live overview of every World 15-minute up/down market, for display only.
// Reads public market snapshots; never quotes, signs or trades.
import {tickerAt} from './world-quotes.mjs';

export const BOARD_SERIES = ['WXBTC15M','WXETH15M','WXSOL15M','WXXRP15M','WXHYPE15M'];
export const eventUrl = series => 'https://world.xyz/event/' + encodeURIComponent(series);
const STALE_MS = 15000;
const prob = v => { const x = Number(v); return v != null && v !== '' && Number.isFinite(x) && x >= 0 && x <= 1 ? x : null; };

// "Price to beat: $45,288.15" -> 45288.15
export function priceToBeat(m) {
  const text = String(m?.yesSubTitle ?? m?.noSubTitle ?? '');
  const hit = /\$\s*([0-9][0-9,]*(?:\.[0-9]+)?)/.exec(text);
  const v = hit ? Number(hit[1].replace(/,/g, '')) : NaN;
  return Number.isFinite(v) && v > 0 ? v : null;
}

export function readMarket(series, m, at, expected) {
  if (!m || m.ticker !== expected.ticker || m.openTime * 1000 !== expected.open || m.closeTime * 1000 !== expected.close) return null;
  return {
    series, asset: series.slice(2, -3), ticker: m.ticker, url: eventUrl(series), title: String(m.title || ''),
    open: expected.open, close: expected.close, status: String(m.status || ''), priceToBeat: priceToBeat(m),
    yesBid: prob(m.yesBid), yesAsk: prob(m.yesAsk), noBid: prob(m.noBid), noAsk: prob(m.noAsk), at,
  };
}

export function createBoard({ fetchMarket, clock = Date.now, series = BOARD_SERIES }) {
  if (typeof fetchMarket !== 'function') throw Error('Board needs a market fetcher');
  const rows = new Map();
  let busy = false;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      await Promise.all(series.map(async s => {
        const now = clock(), expected = tickerAt(s, now);
        try {
          const row = readMarket(s, await fetchMarket(expected.ticker), clock(), expected);
          if (row) rows.set(s, row);
        } catch { /* keep the last good row; it ages into stale */ }
      }));
    } finally { busy = false; }
  }
  function snapshot() {
    const now = clock();
    return series.map(s => {
      const expected = tickerAt(s, now), r = rows.get(s);
      const current = r && r.ticker === expected.ticker;
      return current
        ? { ...r, stale: now - r.at > STALE_MS }
        : { series: s, asset: s.slice(2, -3), ticker: expected.ticker, url: eventUrl(s), open: expected.open, close: expected.close, stale: true };
    });
  }
  return { tick, snapshot };
}
