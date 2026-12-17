// Daily klines (public, read-only) for identity checks, spot listing windows and intraweek adverse moves.
// node fetch_klines.mjs [bn] [by] [bns]  -> research/data/carry/px/{bn,by,bns}_<SYM>_1d.json = [[openMs,o,h,l,c,quoteVol],...]
import {readFileSync,writeFileSync,existsSync,readdirSync,appendFileSync} from 'node:fs';
const D=new URL('../../data/carry/',import.meta.url).pathname;
const snap=JSON.parse(readFileSync(D+'ctx/snapshot.json','utf8'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const log=(v,s)=>{const l=`${new Date().toISOString()} [${v}] ${s}`;console.log(l);appendFileSync(D+'klines_fetch.log',l+'\n');};
function pacer(g){let last=0;return async()=>{const w=last+g-Date.now();if(w>0)await sleep(w);last=Date.now();};}
async function getJ(url,pace,v){for(let a=0;a<8;a++){await pace();try{const r=await fetch(url,{signal:AbortSignal.timeout(30000)});
  if(r.status===429||r.status===418){log(v,`HTTP ${r.status} backoff`);await sleep(60000*(a+1));continue;}
  if(r.status===400)return {bad:await r.text()};
  if(!r.ok){log(v,`HTTP ${r.status} ${url}`);await sleep(3000*(a+1));continue;}return await r.json();}catch(e){log(v,`err ${e.message}`);await sleep(3000*(a+1));}}
  throw Error('giving up '+url);}
const START=1567296000000;
async function bnPerp(){const v='bn',pace=pacer(300);const syms=readdirSync(D+'bn').map(f=>f.replace('.json',''));let k=0;
  for(const s of syms){k++;const f=D+`px/bn_${s}_1d.json`;if(existsSync(f))continue;const rows=[];let t=START;
    while(true){const j=await getJ(`https://fapi.binance.com/fapi/v1/klines?symbol=${s}&interval=1d&startTime=${t}&limit=1000`,pace,v);
      if(!Array.isArray(j))break;for(const x of j)rows.push([x[0],+x[1],+x[2],+x[3],+x[4],+x[7]]);if(j.length<1000)break;t=j.at(-1)[0]+1;}
    writeFileSync(f,JSON.stringify(rows));if(k%100===0)log(v,`${k}/${syms.length}`);}
  log(v,'done');}
async function byPerp(){const v='by',pace=pacer(150);const syms=readdirSync(D+'by').map(f=>f.replace('.json',''));let k=0;
  for(const s of syms){k++;const f=D+`px/by_${s}_1d.json`;if(existsSync(f))continue;const rows=[];let end=Date.now();
    while(true){const j=await getJ(`https://api.bybit.com/v5/market/kline?category=linear&symbol=${s}&interval=D&limit=1000&end=${end}`,pace,v);
      const L=j?.result?.list;if(!L?.length)break;for(const x of L)rows.push([+x[0],+x[1],+x[2],+x[3],+x[4],+x[6]]);
      if(L.length<1000)break;end=Math.min(...L.map(x=>+x[0]))-1;}
    rows.sort((a,b)=>a[0]-b[0]);writeFileSync(f,JSON.stringify(rows.filter((r,i)=>!i||r[0]!==rows[i-1][0])));if(k%100===0)log(v,`${k}/${syms.length}`);}
  log(v,'done');}
async function bnSpot(){const v='bns',pace=pacer(120);
  const syms=snap.bnSpotInfo.symbols.filter(x=>x.quoteAsset==='USDT'&&(x.status==='TRADING'||x.status==='BREAK')).map(x=>x.symbol);let k=0;
  for(const s of syms){k++;const f=D+`px/bns_${s}_1d.json`;if(existsSync(f))continue;const rows=[];let t=1500000000000;
    while(true){const j=await getJ(`https://api.binance.com/api/v3/klines?symbol=${s}&interval=1d&startTime=${t}&limit=1000`,pace,v);
      if(!Array.isArray(j))break;for(const x of j)rows.push([x[0],+x[1],+x[2],+x[3],+x[4],+x[7]]);if(j.length<1000)break;t=j.at(-1)[0]+1;}
    writeFileSync(f,JSON.stringify(rows));if(k%100===0)log(v,`${k}/${syms.length}`);}
  log(v,'done');}
const w=process.argv.slice(2),run=n=>!w.length||w.includes(n);
await Promise.all([run('bn')&&bnPerp(),run('by')&&byPerp(),run('bns')&&bnSpot()].filter(Boolean));
