// Read-only: log Vest crypto funding (oneHrFundingRate, cumFunding, mark, index) plus Hyperliquid and Binance
// current funding every 5 minutes, to build the funding history Vest does not publish.
// One request per host per 5 min. Usage: node funding_logger.mjs [hours]   (default 168 = 1 week)
import fs from 'node:fs';
const HOURS = Number(process.argv[2] || 168);
const COINS = ['BTC', 'ETH', 'SOL', 'HYPE'];
fs.mkdirSync('data', { recursive: true });
const out = fs.createWriteStream('data/funding_log.jsonl', { flags: 'a' });
async function tick() {
  const t = Date.now(); const row = { t };
  try {
    const v = await (await fetch(`https://api-gateway.hz.vestmarkets.com/v3/ticker/latest?symbols=${COINS.map((c) => c + '-PERP').join(',')}`)).json();
    row.vest = Object.fromEntries(v.tickers.map((x) => [x.symbol.replace('-PERP', ''), { f: +x.oneHrFundingRate, mark: +x.markPrice, idx: +x.indexPrice }]));
  } catch (e) { row.vestErr = e.message; }
  try {
    const [meta, ctx] = await (await fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"type":"metaAndAssetCtxs"}' })).json();
    row.hl = {}; meta.universe.forEach((u, i) => { if (COINS.includes(u.name)) row.hl[u.name] = { f: +ctx[i].funding, mid: +ctx[i].midPx }; });
  } catch (e) { row.hlErr = e.message; }
  try {
    const b = await (await fetch('https://fapi.binance.com/fapi/v1/premiumIndex')).json();
    row.bn = {}; for (const x of b) { const c = x.symbol.replace('USDT', ''); if (x.symbol.endsWith('USDT') && COINS.includes(c)) row.bn[c] = { f8: +x.lastFundingRate, mark: +x.markPrice }; }
  } catch (e) { row.bnErr = e.message; }
  out.write(JSON.stringify(row) + '\n');
}
tick(); const iv = setInterval(tick, 5 * 60000);
setTimeout(() => { clearInterval(iv); out.end(); }, HOURS * 3600000);
