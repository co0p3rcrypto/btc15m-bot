// Public, read-only history. No credential, account, order, or live-service dependency.
// From repository root: node research/books/fetch.mjs [15|60|...] [start-seconds end-seconds]
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { tickerAt } from '../../world-quotes.mjs';

const BASE = 'https://markets-api-proxy.world-xyz.workers.dev/api/v1';
const headers = {Origin:'https://world.xyz', Referer:'https://world.xyz/', Accept:'application/json'};
const ROOT = 'research/data/history';
export const fileFor = (series, t) => ROOT + '/' + series + '/' + t + '.json.gz';
const defaults = {5:[1783931400,1797237000],15:[1781512200,1797237000],60:[1783468800,1797206400]};
let next = 0;
export async function request(url) {
  for (let i = 0; i < 7; i++) {
    while (next > Date.now()) await delay(next - Date.now());
    next = Date.now() + 240;
    let res;
    try {
      res = await fetch(url, {headers,signal:AbortSignal.timeout(25000)});
      if (res.ok) return await res.json();
      if (res.status === 404) return null;
    } catch (err) {
      if (i === 6) throw err;
    }
    if ([400,401,403].includes(res?.status)) throw Error('HTTP ' + res.status + ' ' + url);
    const wait = res?.status === 429 ? Math.max(30000, Number(res.headers.get('retry-after'))*1000 || 0) : 1200;
    if (res?.status === 429) next = Date.now() + wait;
    await res?.body?.cancel().catch(()=>{});
    await delay(wait * 2**Math.min(i,4));
  }
  throw Error('History temporarily unavailable ' + url);
}
export function validateHistory(hist, start, end) {
  if (!hist || !hist.yesMint || !hist.noMint || hist.yesMint === hist.noMint) throw Error('bad market identity');
  for (const side of ['yes','no']) {
    if (!Array.isArray(hist[side])) throw Error('missing book');
    let last = -1;
    for (const p of hist[side]) {
      if (!Number.isSafeInteger(p.ts) || p.ts < start || p.ts > end || p.ts <= last ||
          !Number.isSafeInteger(p.slotId)) throw Error('bad snapshot timestamp or slot');
      last = p.ts;
    }
  }
}
export async function collect(series, start, end) {
  const mins = Number(/^WX[A-Z]+(\d+)M$/.exec(series)?.[1]);
  const step = mins*60;
  if ((series==='WXBTC5M'&&(start%900||end%900)) || !step || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      start%step || end%step || start >= end || end > Date.now()/1000) throw Error('bad history bounds');
  mkdirSync(ROOT+'/'+series,{recursive:true});
  const todo = [];
  // For BTC5M only collect the common openings specified in MATURITY.md.
  const stride=series==='WXBTC5M'?900:step;
  for (let t=start; t<end; t+=stride) if (!existsSync(fileFor(series,t))) todo.push(t);
  let n=0, empty=0, failed=0;
  console.log(series, 'start',todo.length,'missing of',(end-start)/stride);
  async function worker() {
    while (todo.length) {
      const t=todo.shift(), file=fileFor(series,t), ticker=tickerAt(series,t*1000).ticker;
      const lo=mins===60 ? t+2690 : t, hi=t+step-1;
      try {
        const book=await request(BASE+'/market/'+ticker+'/price-history?startTs='+lo+'&endTs='+hi+'&resolution=1');
        if (book) validateHistory(book,lo,hi);
        if (!book || (!book.yes.length && !book.no.length)) empty++;
        const record = {ticker,t,lo,hi,book};
        writeFileSync(file+'.part',gzipSync(JSON.stringify(record),{level:3}));
        renameSync(file+'.part',file);
      } catch (err) {
        console.error(ticker,err.message);
        if (String(err.message).match(/^HTTP 40[013]/) || ++failed>=10) throw err;
      }
      if (++n%250===0) console.log(series, n, new Date(t*1000).toISOString(), 'empty',empty,'failed',failed);
    }
  }
  await Promise.all(Array.from({length:6},worker));
  if (failed) throw Error('Incomplete, rerun to resume');
  console.log(series,'done',n,'empty',empty);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [s='15',a,b]=process.argv.slice(2);
  const series=/^\d+$/.test(s)?'WXBTC'+s+'M':s;
  const [lo,hi]=defaults[s]??[];
  await collect(series,Number(a??lo), Number(b??hi));
}
