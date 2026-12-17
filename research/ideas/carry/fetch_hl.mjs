// Hyperliquid fundingHistory backfill (public info API, read-only). Resumable.
// node fetch_hl.mjs <list.json> <startISO> [<list2.json> <startISO2> ...]
// Writes research/data/carry/hl_api/<coin>.json = [[timeMs, hourlyRate, premium], ...]
// Pacing: fundingHistory costs 20 + rows/20 weight (45 per full page) against a 1200/min IP budget shared
// with other agents, so we start at one call per 3.5 s (~770 weight/min) and slow down on any 429.
import {readFileSync,writeFileSync,existsSync,appendFileSync,mkdirSync} from 'node:fs';
const D=new URL('../../data/carry/',import.meta.url).pathname, OUT=D+'hl_api/', LOG=D+'hl_fetch.log';
mkdirSync(OUT,{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const log=s=>{const l=new Date().toISOString()+' '+s;console.log(l);appendFileSync(LOG,l+'\n');};
let gap=3500,ok=0,last=0,n429=0,calls=0;
async function post(body){
  for(let a=0;a<10;a++){
    const w=last+gap-Date.now(); if(w>0) await sleep(w); last=Date.now(); calls++;
    try{
      const r=await fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
      if(r.status===429){n429++;gap=Math.min(10000,gap*1.25);ok=0;log(`429 -> gap ${gap|0}ms, sleeping ${20*(a+1)}s`);await sleep(20000*(a+1));continue;}
      if(!r.ok){log(`HTTP ${r.status} ${JSON.stringify(body)}`);await sleep(5000*(a+1));continue;}
      const j=await r.json(); if(++ok>=200&&gap>3000){gap=Math.max(3000,gap*0.9);ok=0;} return j;
    }catch(e){log(`err ${e.message} ${body.coin}`);await sleep(5000*(a+1));}
  }
  throw Error('giving up '+JSON.stringify(body));
}
const fname=c=>OUT+c.replace(':','__')+'.json';
const args=process.argv.slice(2), jobs=[];
for(let i=0;i<args.length;i+=2){const list=JSON.parse(readFileSync(args[i],'utf8')),t0=Date.parse(args[i+1]);for(const c of list)jobs.push([c,t0]);}
log(`start: ${jobs.length} coins`);
let done=0;
for(const [coin,t0] of jobs){
  const f=fname(coin); let rows=existsSync(f)?JSON.parse(readFileSync(f,'utf8')):[];
  let t=rows.length?rows.at(-1)[0]+1:t0, pages=0;
  if(rows.length&&rows.at(-1)[2]==='DONE'){done++;continue;}
  while(true){
    const r=await post({type:'fundingHistory',coin,startTime:t}); pages++;
    if(!Array.isArray(r)){log(`bad response ${coin}: ${JSON.stringify(r).slice(0,200)}`);break;}
    for(const x of r) rows.push([x.time,+x.fundingRate,+x.premium]);
    if(r.length) t=r.at(-1).time+1;
    writeFileSync(f,JSON.stringify(rows));
    if(r.length<500) break;
  }
  done++; log(`${done}/${jobs.length} ${coin} rows=${rows.length} pages=${pages} first=${rows[0]?new Date(rows[0][0]).toISOString().slice(0,13):'-'} last=${rows.length?new Date(rows.at(-1)[0]).toISOString().slice(0,13):'-'} calls=${calls} 429s=${n429} gap=${gap|0}`);
}
log(`finished: calls=${calls} 429s=${n429}`);
