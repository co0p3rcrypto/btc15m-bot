// Last 5 minutes (seconds 600..900) of every WXBTC15M window: per-second World YES percentage plus
// the settlement open/close prices (Chainlink 60 s TWAP, metadata ÷ 1e11). Public endpoints. Resumable.
// node research/fetch-world-late.mjs <startUnix> <endUnix> <out.json>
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
    const [m,h]=await Promise.all([get(`${B}/market/${ticker}`),get(`${B}/event/${event}/percentage-history?startTs=${t+600}&endTs=${t+900}&resolution=1`)]);
    if(!m||m.status!=='finalized'){data[t]=null;continue;}
    const a=new Int16Array(301).fill(-1);
    for(const p of h?.markets?.find(x=>x.ticker===ticker)?.points||[]){
      const i=p.ts-t-600;if(i>=0&&i<=300&&p.percentage>0&&p.percentage<1)a[i]=Math.round(p.percentage*10000);
    }
    data[t]={p:Buffer.from(a.buffer).toString('base64'),open:Number(m.metadata?.open_price)/1e11,close:Number(m.metadata?.close_price)/1e11,result:m.result};
    if(++n%1000===0){writeFileSync(out,JSON.stringify(data));console.log(n,new Date(t*1000).toISOString());}
  }
}
await Promise.all(Array.from({length:8},worker));
writeFileSync(out,JSON.stringify(data));
console.log('done',Object.keys(data).length);
