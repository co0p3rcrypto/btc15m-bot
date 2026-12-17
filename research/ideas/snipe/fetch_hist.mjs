// Historical pull for the funding-snipe study (read-only).
// Phase A: fundingHistory for every active main perp and HIP-3 perp over the candle window.
// Phase B: last 5000 one-minute candles per coin, most extreme funding first.
// Pauses from hh:57 to hh:03 so the live recorder has the IP budget at the funding timestamp.
// Usage: node fetch_hist.mjs   (resumable; skips files that exist)
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Limiter, info, sleep } from './hl.mjs';

const OUT = '/Users/cooperthorne/Downloads/btc15m-bot/research/data/snipe/hist';
fs.mkdirSync(`${OUT}/funding`, { recursive: true });
fs.mkdirSync(`${OUT}/candles`, { recursive: true });
const logf = `${OUT}/progress.log`;
const log = (m) => fs.appendFileSync(logf, `${new Date().toISOString()} ${m}\n`);
const lim = new Limiter({ perMin: Number(process.env.PERMIN || 550), rps: 2, log });
const DEXES = ['', 'xyz', 'para', 'mkts', 'io']; // dexes with active markets on 2026-12-17 (others had 0 active)
const fname = (c) => c.replace(/[:/]/g, '_');

async function quietWindow() {
  for (;;) {
    const d = new Date();
    const m = d.getUTCMinutes();
    if (m >= 57 || m < 3) { await sleep(5000); continue; }
    return;
  }
}

async function main() {
  const t0 = Date.now();
  // Fixed window: candles cover the last 5000 minutes; funding the same span plus 2 h.
  const endMs = Math.floor(t0 / 60000) * 60000;
  const candleStart = endMs - 5000 * 60000;
  const fundStart = candleStart - 2 * 3600000;
  log(`start endMs=${endMs} candleStart=${candleStart}`);

  // Universe and contexts
  const coins = [];
  for (const dex of DEXES) {
    await quietWindow();
    const body = dex ? { type: 'metaAndAssetCtxs', dex } : { type: 'metaAndAssetCtxs' };
    const [meta, ctx] = await info(lim, body);
    fs.writeFileSync(`${OUT}/mac_${dex || 'main'}.json`, JSON.stringify([meta, ctx]));
    meta.universe.forEach((u, i) => {
      if (u.isDelisted) return;
      coins.push({ coin: u.name, dex: dex || 'main', vlm: Number(ctx[i].dayNtlVlm), growthMode: u.growthMode || null,
        feeScale: u.deployerFeeScale || null });
    });
  }
  fs.writeFileSync(`${OUT}/universe.json`, JSON.stringify({ endMs, candleStart, fundStart, coins }, null, 1));
  log(`universe ${coins.length} coins`);

  // Phase A: funding history
  for (const c of coins) {
    const f = `${OUT}/funding/${fname(c.coin)}.json`;
    if (fs.existsSync(f)) continue;
    await quietWindow();
    try {
      const rows = await info(lim, { type: 'fundingHistory', coin: c.coin, startTime: fundStart, endTime: endMs }, { estExtra: 4 });
      fs.writeFileSync(f, JSON.stringify(rows));
    } catch (e) { log(`ERR funding ${c.coin} ${e.message}`); }
  }
  log(`phaseA done weight=${lim.totalWeight} req=${lim.totalReq} 429s=${lim.n429}`);

  // Order for phase B: max |rate| desc, then volume desc
  for (const c of coins) {
    try {
      const rows = JSON.parse(fs.readFileSync(`${OUT}/funding/${fname(c.coin)}.json`));
      c.maxAbs = rows.reduce((m, r) => Math.max(m, Math.abs(Number(r.fundingRate))), 0);
      c.nBig = rows.filter((r) => Math.abs(Number(r.fundingRate)) >= 1e-4).length;
    } catch { c.maxAbs = -1; c.nBig = 0; }
  }
  coins.sort((a, b) => (b.nBig > 0) - (a.nBig > 0) || b.maxAbs - a.maxAbs || b.vlm - a.vlm);
  let i = 0;
  for (const c of coins) {
    i += 1;
    const f = `${OUT}/candles/${fname(c.coin)}.json.gz`;
    if (fs.existsSync(f)) continue;
    await quietWindow();
    try {
      const rows = await info(lim, { type: 'candleSnapshot', req: { coin: c.coin, interval: '1m', startTime: candleStart, endTime: endMs } }, { estExtra: 84, timeoutMs: 30000 });
      const compact = rows.map((r) => [r.t, Number(r.o), Number(r.h), Number(r.l), Number(r.c), Number(r.v), r.n]);
      fs.writeFileSync(f, zlib.gzipSync(JSON.stringify(compact)));
      if (i % 20 === 0) log(`candles ${i}/${coins.length} weight=${lim.totalWeight} 429s=${lim.n429}`);
    } catch (e) { log(`ERR candles ${c.coin} ${e.message}`); }
  }
  log(`DONE weight=${lim.totalWeight} req=${lim.totalReq} 429s=${lim.n429} secs=${Math.round((Date.now() - t0) / 1000)}`);
}

main().catch((e) => { log(`FATAL ${e.stack}`); process.exit(1); });
