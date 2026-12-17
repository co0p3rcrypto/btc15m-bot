// HL candleSnapshot (public, read-only). node fetch_hl_candles.mjs <interval> <list.json|"all"> [startISO]
// "all" = every HL main coin (incl. delisted) + S3 listings. Output: research/data/carry/px/hl_<coin>_<interval>.json = [[t,o,h,l,c,vol],...]
// Weight 20 + rows/60 per call; paced at one call per 4 s and slowed on 429 (IP budget shared with other agents).
import {readFileSync,writeFileSync,existsSync,appendFileSync} from 'node:fs';
const D=new URL('../../data/carry/',import.meta.url).pathname;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const log=s=>{const l=new Date().toISOString()+' '+s;console.log(l);appendFileSync(D+'hl_candles.log',l+'\n');};
let gap=4000,last=0;
async function post(body){for(let a=0;a<10;a++){const w=last+gap-Date.now();if(w>0)await sleep(w);last=Date.now();
  try{const r=await fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
    if(r.status===429){gap=Math.min(12000,gap*1.3);log(`429 gap ${gap|0}`);await sleep(20000*(a+1));continue;}
    if(!r.ok){log(`HTTP ${r.status}`);await sleep(5000);continue;}return await r.json();}catch(e){log('err '+e.message);await sleep(5000*(a+1));}}throw Error('give up');}
const [iv,listArg,startISO]=process.argv.slice(2);
let list;
if(listArg==='all'){const snap=JSON.parse(readFileSync(D+'ctx/snapshot.json','utf8'));list=[...snap.hl.main[0].universe.map(u=>u.name),...JSON.parse(readFileSync(D+'hl/backfill_s3.json','utf8'))];}
else list=JSON.parse(readFileSync(listArg,'utf8'));
const t0=startISO?Date.parse(startISO):Date.parse('2023-01-01T00:00:00Z');
let k=0;for(const coin of list){k++;const f=D+`px/hl_${coin.replace(':','__')}_${iv}.json`;if(existsSync(f))continue;
  const r=await post({type:'candleSnapshot',req:{coin,interval:iv,startTime:t0,endTime:Date.now()}});
  const rows=Array.isArray(r)?r.map(x=>[x.t,+x.o,+x.h,+x.l,+x.c,+x.v]):[];writeFileSync(f,JSON.stringify(rows));
  if(k%20===0||k===list.length)log(`${k}/${list.length} ${coin} n=${rows.length}`);}
log('done');
