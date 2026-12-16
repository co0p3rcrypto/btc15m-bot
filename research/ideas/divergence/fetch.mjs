// Step 2a: download World hourly book history and Polymarket hourly price history for every matched outcome.
// World: /market/{t}/price-history resolution=3600 (<=5000 pts/call). Poly: data-api v2 prices-history, 14-day windows, 6h buckets
// (hourly buckets are empty for markets older than ~3-4 months; a 6h bucket at T equals the hourly point at T, so no look-ahead).
// (clob.polymarket.com/prices-history now returns 410 "retired".) Raw responses cached under research/data/divergence/cache.
import * as L from './lib.mjs';import fs from 'fs';
const R=JSON.parse(fs.readFileSync(L.DATA+'/matches.json')).filter(r=>r.yesToken);
const PE=JSON.parse(fs.readFileSync(L.DATA+'/polyevents.json'));
const pmByTok={};for(const e of Object.values(PE))for(const m of e.markets){const t=JSON.parse(m.clobTokenIds||'[]')[0];if(t)pmByTok[t]=m;}
let i=0;
for(const r of R){
  i++;const start=r.openTime,end=r.closedAt;
  const W={yes:[],no:[]};
  for(let s=start;s<end;s+=4800*3600){const e=Math.min(end,s+4800*3600);
    const h=await L.world(`market/${encodeURIComponent(r.ticker)}/price-history?startTs=${s}&endTs=${e}&resolution=3600`);
    if(h.__error){console.error('W',r.ticker,h.__error);continue;}W.yes.push(...(h.yes||[]));W.no.push(...(h.no||[]));}
  const pm=pmByTok[r.yesToken];
  const pend=Math.min(end+86400,pm?.closedTime?Math.floor(new Date(pm.closedTime)/1000)+86400:end+86400);
  const P=[];
  const s0=(start-86400)-((start-86400)%21600);
  for(let s=s0;s<pend;s+=14*86400){const e=Math.min(pend,s+14*86400);
    const h=await L.get(`https://data-api.polymarket.com/v2/prices-history?token_id=${r.yesToken}&start=${s}&end=${e}&bucket_seconds=21600`);
    if(h.__error){console.error('P',r.ticker,h.__error);continue;}
    if(h.pagination?.has_more||h.pagination?.next_cursor)console.error('P paginated',r.ticker,JSON.stringify(h.pagination));
    P.push(...(h.data||[]));}
  fs.writeFileSync(`${L.DATA}/hist_${r.ticker}.json`,JSON.stringify({ticker:r.ticker,world:W,poly:P}));
  if(i%25===0)console.log(i,'/',R.length,r.ticker,W.yes.length,P.length);
}
console.log('done');
