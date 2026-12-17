import { existsSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { tickerAt } from '../../../world-quotes.mjs';
import { request } from '../../books/fetch.mjs';

const SOL_START = 1785542400; // 2026-08-01T00:00:00Z
const SOL_END = 1797292800;   // 2026-12-15T00:00:00Z
const WEEK = 604800;
const STAGE1_END = 1797235200;
const STAGE1_START = STAGE1_END - 19 * WEEK; // 1785744000

mkdirSync('research/data/binance1s', { recursive: true });

async function downloadFile(url, dest) {
  if (existsSync(dest)) return;
  console.log('Downloading', url);
  const res = await fetch(url);
  if (!res.ok) throw Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(dest + '.part', buf);
  renameSync(dest + '.part', dest);
}

const zips = [
  ...['08', '09', '10', '11'].map(m => [
    `https://data.binance.vision/data/spot/monthly/klines/SOLUSDT/1s/SOLUSDT-1s-2026-${m}.zip`,
    `research/data/binance1s/SOLUSDT-1s-2026-${m}.zip`
  ]),
  ...Array.from({ length: 14 }, (_, i) => String(i + 1).padStart(2, '0')).map(d => [
    `https://data.binance.vision/data/spot/daily/klines/SOLUSDT/1s/SOLUSDT-1s-2026-12-${d}.zip`,
    `research/data/binance1s/SOLUSDT-1s-2026-12-${d}.zip`
  ])
];

for (const [u, dest] of zips) await downloadFile(u, dest);

const f32Path = 'research/data/sol1s-close.f32';
if (!existsSync(f32Path)) {
  console.log('Building', f32Path);
  const len = SOL_END - SOL_START;
  const arr = new Float32Array(len);
  for (const [, dest] of zips) {
    await new Promise((resolve, reject) => {
      const p = spawn('unzip', ['-p', dest], { stdio: ['ignore', 'pipe', 'inherit'] });
      const rl = createInterface({ input: p.stdout, crlfDelay: Infinity });
      rl.on('line', line => {
        if (!line) return;
        const idx1 = line.indexOf(',');
        const t = Math.floor(Number(line.slice(0, idx1)) / 1e6);
        if (t >= SOL_START && t < SOL_END) {
          let pStart = idx1 + 1;
          for (let c = 1; c < 4; c++) pStart = line.indexOf(',', pStart) + 1;
          const pEnd = line.indexOf(',', pStart);
          arr[t - SOL_START] = Math.fround(Number(line.slice(pStart, pEnd)));
        }
      });
      p.on('close', code => code === 0 ? resolve() : reject(Error('unzip failed ' + code)));
      p.on('error', reject);
    });
  }
  let missing = 0;
  for (let i = 0; i < len; i++) if (!(arr[i] > 0)) missing++;
  console.log('SOL 1s built:', len, 'missing:', missing);
  if (missing > 0) throw Error('Missing SOL 1s seconds: ' + missing);
  writeFileSync(f32Path + '.part', Buffer.from(arr.buffer));
  renameSync(f32Path + '.part', f32Path);
}

const outStage1Path = 'research/data/sol15-stage1-outcomes.json';
const outAllPath = 'research/data/sol15-all-outcomes.json';
if (!existsSync(outStage1Path)) {
  const all = {};
  let cursor = null, pages = 0;
  while (true) {
    const url = 'https://markets-api-proxy.world-xyz.workers.dev/api/v1/events?seriesTicker=WXSOL15M&limit=100&status=finalized&withNestedMarkets=true' +
      (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
    const res = await request(url);
    const evs = res?.events || [];
    if (!evs.length) break;
    let minT = Infinity;
    for (const ev of evs) {
      for (const m of (ev.markets || [])) {
        if (!m || m.status !== 'finalized' || !['yes', 'no'].includes(m.result)) continue;
        const t = m.openTime;
        if (t < minT) minT = t;
        if (m.closeTime !== t + 900 || m.ticker !== tickerAt('WXSOL15M', t * 1000).ticker) continue;
        all[t] = {
          up: m.result === 'yes',
          settled: Math.max(t + 900, m.closedAt || 0) + 60,
          open: m.metadata?.open_price ?? null,
          close: m.metadata?.close_price ?? null,
          feed: m.metadata?.feed_id_hex ?? null
        };
      }
    }
    pages++;
    if (pages % 20 === 0) console.log('Pages fetched:', pages, 'markets:', Object.keys(all).length, 'minT:', new Date(minT * 1000).toISOString());
    cursor = res.cursor;
    if (!cursor || minT < STAGE1_START - 86400) break;
  }
  writeFileSync(outAllPath + '.part', JSON.stringify(all));
  renameSync(outAllPath + '.part', outAllPath);

  const stage1 = {};
  for (let h = STAGE1_START; h < STAGE1_END; h += 3600) {
    const t = h + 2700;
    if (all[t]) stage1[t] = all[t];
  }
  writeFileSync(outStage1Path + '.part', JSON.stringify(stage1));
  renameSync(outStage1Path + '.part', outStage1Path);
  console.log('Stage 1 outcomes saved:', Object.keys(stage1).length, 'total fetched:', Object.keys(all).length);
}
