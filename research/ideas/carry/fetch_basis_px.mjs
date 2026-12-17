// Hourly closes for the S1 basis analysis (PREREG section 6). Public, read-only.
// node fetch_basis_px.mjs  (reads research/data/carry/basis_needed.json = {hl:[coins], bn:[syms], by:[syms], okx:[instIds], start:ms})
// Output: research/data/carry/px/{hl,bn,by,ok}_<sym>_1h.json = [[openMs,o,h,l,c,vol],...]
import {readFileSync,writeFileSync,existsSync,appendFileSync} from 'node:fs';
const D=new URL('../../data/carry/',import.meta.url).pathname;
const need=JSON.parse(readFileSync(D+'basis_needed.json','utf8'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const log=s=>{const l=new Date().toISOString()+' '+s;console.log(l);appendFileSync(D+'basis_px.log',l+'\n');};
function pacer(g){let last=0;return async()=>{const w=last+g-Date.now();if(w>0)await sleep(w);last=Date.now();};}
async function getJ(url,pace,opt){for(let a=0;a<8;a++){await pace();try{const r=await fetch(url,{...opt,signal:AbortSignal.timeout(30000)});
  if(r.status===429||r.status===418){log(`429 ${url.slice(0,60)}`);await sleep(30000*(a+1));continue;}
  if(!r.ok){log(`HTTP ${r.status} ${url.slice(0,80)}`);await sleep(3000*(a+1));continue;}return await r.json();}catch(e){log('err '+e.message);await sleep(3000*(a+1));}}return null;}
const start=need.start, now=Date.now();
async function hl(){const pace=pacer(10000);for(const c of need.hl){const f=D+`px/hl_${c.replace(':','__')}_1h.json`;if(existsSync(f))continue;
  const r=await getJ('https://api.hyperliquid.xyz/info',pace,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'candleSnapshot',req:{coin:c,interval:'1h',startTime:start,endTime:now}})});
  writeFileSync(f,JSON.stringify((r||[]).map(x=>[x.t,+x.o,+x.h,+x.l,+x.c,+x.v])));}log('hl done '+need.hl.length);}
async function bn(){const pace=pacer(400);for(const s of need.bn){const f=D+`px/bn_${s}_1h.json`;if(existsSync(f))continue;const rows=[];let t=start;
  while(t<now){const j=await getJ(`https://fapi.binance.com/fapi/v1/klines?symbol=${s}&interval=1h&startTime=${t}&limit=1000`,pace);if(!Array.isArray(j)||!j.length)break;
    for(const x of j)rows.push([x[0],+x[1],+x[2],+x[3],+x[4],+x[7]]);if(j.length<1000)break;t=j.at(-1)[0]+1;}
  writeFileSync(f,JSON.stringify(rows));}log('bn done '+need.bn.length);}
async function by(){const pace=pacer(120);for(const s of need.by){const f=D+`px/by_${s}_1h.json`;if(existsSync(f))continue;const rows=[];let end=now;
  while(end>start){const j=await getJ(`https://api.bybit.com/v5/market/kline?category=linear&symbol=${s}&interval=60&limit=1000&start=${start}&end=${end}`,pace);const L=j?.result?.list;if(!L?.length)break;
    for(const x of L)rows.push([+x[0],+x[1],+x[2],+x[3],+x[4],+x[6]]);if(L.length<1000)break;end=Math.min(...L.map(x=>+x[0]))-1;}
  rows.sort((a,b)=>a[0]-b[0]);writeFileSync(f,JSON.stringify(rows.filter((r,i)=>!i||r[0]!==rows[i-1][0])));}log('by done '+need.by.length);}
async function okx(){const pace=pacer(250);for(const s of (need.okx||[])){const f=D+`px/ok_${s}_1h.json`;if(existsSync(f))continue;const rows=[];let after='';
  for(let k=0;k<60;k++){const j=await getJ(`https://www.okx.com/api/v5/market/history-candles?instId=${s}&bar=1H&limit=100${after?'&after='+after:''}`,pace);const L=j?.data;if(!L?.length)break;
    for(const x of L)rows.push([+x[0],+x[1],+x[2],+x[3],+x[4],+x[7]]);after=Math.min(...L.map(x=>+x[0]));if(after<start)break;}
  rows.sort((a,b)=>a[0]-b[0]);writeFileSync(f,JSON.stringify(rows.filter((r,i)=>!i||r[0]!==rows[i-1][0])));}log('okx done');}
await Promise.all([hl(),bn(),by(),okx()]);
