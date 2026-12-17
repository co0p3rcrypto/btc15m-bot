import { existsSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { setTimeout as delay } from 'node:timers/promises';
import { tickerAt } from '../../../world-quotes.mjs';
import { fileFor, validateHistory } from '../../books/fetch.mjs';

const BASE = 'https://markets-api-proxy.world-xyz.workers.dev/api/v1';
const headers = { Origin: 'https://world.xyz', Referer: 'https://world.xyz/', Accept: 'application/json' };
const WEEK = 604800;
const END = 1797235200;
const START = END - 19 * WEEK;

let next = 0;
async function fastReq(url) {
  for (let i = 0; i < 7; i++) {
    while (next > Date.now()) await delay(next - Date.now());
    next = Date.now() + 95;
    let res;
    try {
      res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
      if (res.ok) return await res.json();
      if (res.status === 404) return null;
    } catch (err) {
      if (i === 6) throw err;
    }
    if ([400, 401, 403].includes(res?.status)) throw Error('HTTP ' + res.status + ' ' + url);
    const wait = res?.status === 429 ? Math.max(15000, Number(res.headers.get('retry-after')) * 1000 || 0) : 1000;
    if (res?.status === 429) next = Date.now() + wait;
    await res?.body?.cancel().catch(() => {});
    await delay(wait * 2 ** Math.min(i, 4));
  }
  throw Error('Failed ' + url);
}

mkdirSync('research/data/history/WXSOL15M', { recursive: true });
const todo = [];
for (let h = START; h < END; h += 3600) {
  for (const off of [0, 900, 1800]) {
    const t = h + off;
    if (!existsSync(fileFor('WXSOL15M', t))) todo.push(t);
  }
}
console.log('WXSOL15M Stage 2 todo:', todo.length);
let done = 0, empty = 0, failed = 0;

async function worker() {
  while (todo.length) {
    const t = todo.shift();
    const file = fileFor('WXSOL15M', t);
    const ticker = tickerAt('WXSOL15M', t * 1000).ticker;
    const lo = t + 30, hi = t + 609;
    try {
      const book = await fastReq(`${BASE}/market/${ticker}/price-history?startTs=${lo}&endTs=${hi}&resolution=1`);
      if (book) validateHistory(book, lo, hi);
      if (!book || (!book.yes.length && !book.no.length)) empty++;
      writeFileSync(file + '.part', gzipSync(JSON.stringify({ ticker, t, lo, hi, book }), { level: 3 }));
      renameSync(file + '.part', file);
    } catch (err) {
      console.error(ticker, err.message);
      if (String(err.message).match(/^HTTP 40[013]/) || ++failed >= 20) throw err;
    }
    if (++done % 500 === 0) {
      console.log('Stage 2 progress:', done, new Date(t * 1000).toISOString(), 'empty:', empty, 'failed:', failed);
    }
  }
}

await Promise.all(Array.from({ length: 10 }, worker));
if (failed) throw Error('Incomplete, failed=' + failed);
console.log('Stage 2 fetch complete:', done, 'empty:', empty);
