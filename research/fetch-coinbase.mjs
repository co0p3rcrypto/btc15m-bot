// Offline research helper. Downloads public Coinbase BTC-USD one-minute candles
// into data/coinbase-btcusd-1m.json.gz as [[startSec, low, high, open, close, volume], ...].
// Usage: node fetch-coinbase.mjs 2026-08-15T00:00:00Z 2026-12-15T00:00:00Z
import fs from 'node:fs';
import zlib from 'node:zlib';

const [from = '2026-08-15T00:00:00Z', to = '2026-12-15T00:00:00Z'] = process.argv.slice(2);
const start = Date.parse(from) / 1000, end = Date.parse(to) / 1000;
const step = 300 * 60;
const out = new Map();
const sleep = ms => new Promise(r => setTimeout(r, ms));
for (let a = start; a < end; a += step) {
  const b = Math.min(a + step, end);
  const url = `https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=60&start=${new Date(a * 1000).toISOString()}&end=${new Date((b - 60) * 1000).toISOString()}`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {headers: {'User-Agent': 'research-client'}});
    if (res.ok) {
      for (const c of await res.json()) if (c[0] >= a && c[0] < b) out.set(c[0], c);
      break;
    }
    if (attempt > 6) throw Error(`HTTP ${res.status} for ${url}`);
    await sleep(1000 * 2 ** attempt);
  }
  await sleep(350);
}
const rows = [...out.values()].sort((x, y) => x[0] - y[0]);
fs.mkdirSync(new URL('data/', import.meta.url), {recursive: true});
fs.writeFileSync(new URL('data/coinbase-' + (process.argv[4]||'btcusd-1m') + '.json.gz', import.meta.url), zlib.gzipSync(JSON.stringify({from, to, rows})));
console.log(`${rows.length} candles of ${(end - start) / 60} minutes`);
