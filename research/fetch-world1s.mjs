// Per-second World YES percentage for seconds 0..600 of every WXBTC15M window (public endpoint).
// Stored as base64 Int16 (round(p·10000), -1 = no point) per window. Resumable.
// node research/fetch-world1s.mjs <startUnix> <endUnix> <out.json>
import {writeFileSync,existsSync,readFileSync} from 'node:fs';
import {tickerFor} from '../world-shadow.mjs';
const [start,end,out]=[+process.argv[2],+process.argv[3],process.argv[4]];
const B='https://markets-api-proxy.world-xyz.workers.dev/api/v1';
const H={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const data=existsSync(out)?JSON.parse(readFileSync(out)):{};
const wins=[];for(let t=start;t<end;t+=900)if(!(t in data))wins.push(t);
async function get(url){
  for(let i=0;i<7;i++){
    try{const r=await fetch(url,{headers:H,signal:AbortSignal.timeout(20000)});if(r.status===404)return null;if(r.ok)return await r.json();}catch{}
    await sleep(500*2**i);
  }
  throw Error('fetch failed '+url);
}
let n=0;
async function worker(){
  while(wins.length){
    const t=wins.shift(),ticker=tickerFor(t/900),event=ticker.replace(/-15$/,'');
    const h=await get(`${B}/event/${event}/percentage-history?startTs=${t}&endTs=${t+600}&resolution=1`);
    const a=new Int16Array(601).fill(-1);
    for(const p of h?.markets?.find(x=>x.ticker===ticker)?.points||[]){
      const i=p.ts-t;if(i>=0&&i<=600&&p.percentage>0&&p.percentage<1)a[i]=Math.round(p.percentage*10000);
    }
    data[t]=Buffer.from(a.buffer).toString('base64');
    if(++n%1000===0){writeFileSync(out,JSON.stringify(data));console.log(n,new Date(t*1000).toISOString());}
  }
}
await Promise.all(Array.from({length:8},worker));
writeFileSync(out,JSON.stringify(data));
console.log('done',Object.keys(data).length);
