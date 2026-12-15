// Fetch finalized WXBTC15M outcomes and the World YES percentage at the seconds the
// 6.4 replay reads (minutes 2, 3, 4, 6 at +8s, and 60s earlier). Public endpoints only.
// node research/fetch-world64.mjs <startUnix> <endUnix> <out.json>
import {writeFileSync,existsSync,readFileSync} from 'node:fs';
import {tickerFor} from '../world-shadow.mjs';
const [start,end,out]=[+process.argv[2],+process.argv[3],process.argv[4]];
const B='https://markets-api-proxy.world-xyz.workers.dev/api/v1';
const H={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
export const OFFSETS=[2,3,4,6].flatMap(m=>[m*60+7,m*60+7-60]);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function get(url){
  for(let i=0;i<6;i++){
    try{
      const r=await fetch(url,{headers:H,signal:AbortSignal.timeout(15000)});
      if(r.status===404)return null;
      if(r.ok)return await r.json();
    }catch{}
    await sleep(500*2**i);
  }
  throw Error('fetch failed '+url);
}
const data=existsSync(out)?JSON.parse(readFileSync(out)):{};
const wins=[];
for(let t=start;t<end;t+=900)if(!(t in data))wins.push(t);
let done=0;
async function worker(){
  while(wins.length){
    const t=wins.shift(),ticker=tickerFor(t/900),event=ticker.replace(/-15$/,'');
    const [m,h]=await Promise.all([get(`${B}/market/${ticker}`),
      get(`${B}/event/${event}/percentage-history?startTs=${t}&endTs=${t+420}&resolution=1`)]);
    if(!m||m.status!=='finalized'||!['yes','no'].includes(m.result)||
       Number(m.yesRedemptionValue)!==(m.result==='yes'?10000:0)||m.openTime!==t){data[t]=null;continue;}
    const pts=new Map((h?.markets?.find(x=>x.ticker===ticker)?.points||[]).map(p=>[p.ts,p.percentage]));
    // Exact second, else the latest point up to 2s earlier; otherwise unavailable.
    const at=s=>{for(let k=0;k<=2;k++){const v=pts.get(t+s-k);if(v>0&&v<1)return +v.toFixed(6);}return null;};
    data[t]={up:m.result==='yes',// updatedAt was bulk-edited weeks later on older contracts; use closedAt + 60s in both periods.
      settled:Math.max(m.closeTime,m.closedAt||0)+60,
      p:OFFSETS.map(at)};
    if(++done%500===0){writeFileSync(out,JSON.stringify(data));console.log(done,'windows',new Date(t*1000).toISOString());}
  }
}
await Promise.all(Array.from({length:6},worker));
writeFileSync(out,JSON.stringify(data));
console.log('done',Object.keys(data).length,'windows',Object.values(data).filter(Boolean).length,'finalized');
