// Pre-registration 8, family 1: inner/outer windows for the nested box.
// BTC5M windows starting at minute 10 of each 15-minute window, and every BTC60M window,
// with strike, settlement, result and the YES percentage at the listed seconds. Public endpoints only.
// node research/fetch-world-box.mjs <startUnix> <endUnix> <out.json>
import {writeFileSync,existsSync,readFileSync} from 'node:fs';
const [start,end,out]=[+process.argv[2],+process.argv[3],process.argv[4]];
const B='https://markets-api-proxy.world-xyz.workers.dev/api/v1';
const H={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
const JOBS={WXBTC5M:{len:5,step:900,offset:600,secs:[30,60,120,180]},WXBTC60M:{len:60,step:3600,offset:0,secs:[2760,2880,3000,3180]}};
const M=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'],pad=n=>String(n).padStart(2,'0');
const tk=(s,t,len)=>{const d=new Date(t*1000);return s+'-'+pad(d.getUTCFullYear()%100)+M[d.getUTCMonth()]+pad(d.getUTCDate())+pad(d.getUTCHours())+pad(d.getUTCMinutes())+'-'+len;};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function get(url){
  for(let i=0;i<6;i++){
    try{const r=await fetch(url,{headers:H,signal:AbortSignal.timeout(15000)});if(r.status===404)return null;if(r.ok)return await r.json();}catch{}
    await sleep(500*2**i);
  }
  throw Error('fetch failed '+url);
}
const data=existsSync(out)?JSON.parse(readFileSync(out)):{};
const jobs=[];
for(const [s,J] of Object.entries(JOBS)){data[s]??={};
  for(let t=Math.ceil(start/J.step)*J.step+J.offset;t<end;t+=J.step)if(!(t in data[s]))jobs.push([s,J,t]);}
let done=0;
async function worker(){
  while(jobs.length){
    const [s,J,t]=jobs.shift(),ticker=tk(s,t,J.len);
    const lo=t+Math.min(...J.secs)-5,hi=t+Math.max(...J.secs)+1;
    const [m,h]=await Promise.all([get(`${B}/market/${ticker}`),
      get(`${B}/event/${ticker.replace(/-\d+$/,'')}/percentage-history?startTs=${lo}&endTs=${hi}&resolution=1`)]);
    if(!m||m.status!=='finalized'||!['yes','no'].includes(m.result)||m.openTime!==t){data[s][t]=null;continue;}
    const pts=new Map((h?.markets?.find(x=>x.ticker===ticker)?.points||[]).map(p=>[p.ts,p.percentage]));
    const at=sec=>{for(let k=0;k<=2;k++){const v=pts.get(t+sec-k);if(v>0&&v<1)return +v.toFixed(5);}return null;};
    data[s][t]={up:m.result==='yes',open:Number(m.metadata?.open_price)/1e11,close:Number(m.metadata?.close_price)/1e11,p:J.secs.map(at)};
    if(++done%1000===0){writeFileSync(out,JSON.stringify(data));console.log(done,s,new Date(t*1000).toISOString());}
  }
}
await Promise.all(Array.from({length:6},worker));
writeFileSync(out,JSON.stringify(data));
console.log('done',Object.entries(data).map(([s,v])=>s+':'+Object.values(v).filter(Boolean).length).join(' '));
