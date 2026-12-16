// Thinner World series: outcome plus the YES percentage at 20%, 40% and 60% of the window.
// Windows every 45 minutes (Pre-registration 2, section B). Public endpoints only.
// node research/fetch-world-thin.mjs <startUnix> <endUnix> <out.json> [SERIES:len,...] [stepSeconds]
// Optional series list and step (Pre-registration 7); defaults are Pre-registration 2.
import {writeFileSync,existsSync,readFileSync} from 'node:fs';
const [start,end,out]=[+process.argv[2],+process.argv[3],process.argv[4]];
const B='https://markets-api-proxy.world-xyz.workers.dev/api/v1';
const H={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
const DEFAULT_SERIES=[['WXETH15M',15],['WXSOL15M',15],['WXXRP15M',15],['WXHYPE15M',15],['WXBTC5M',5],['WXETH5M',5],['WXBTC60M',60]];
export const SERIES=process.argv[5]?process.argv[5].split(',').map(x=>{const [n,l]=x.split(':');return [n,+l];}):DEFAULT_SERIES;
const STEP=+process.argv[6]||0;
export const FRACS=[.2,.4,.6];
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
for(const [s,len] of SERIES){data[s]??={};const step=STEP||(len===60?3600:2700);
  for(let t=Math.ceil(start/step)*step;t<end;t+=step)if(!(t in data[s]))jobs.push([s,len,t]);}
let done=0;
async function worker(){
  while(jobs.length){
    const [s,len,t]=jobs.shift(),ticker=tk(s,t,len),dur=len*60;
    const [m,h]=await Promise.all([get(`${B}/market/${ticker}`),
      get(`${B}/event/${ticker.replace(/-\d+$/,'')}/percentage-history?startTs=${t}&endTs=${t+dur*.6+5}&resolution=1`)]);
    if(!m||m.status!=='finalized'||!['yes','no'].includes(m.result)||m.openTime!==t){data[s][t]=null;continue;}
    const pts=new Map((h?.markets?.find(x=>x.ticker===ticker)?.points||[]).map(p=>[p.ts,p.percentage]));
    const at=sec=>{for(let k=0;k<=2;k++){const v=pts.get(t+sec-k);if(v>0&&v<1)return +v.toFixed(5);}return null;};
    data[s][t]={up:m.result==='yes',vol:Number(m.volume)||0,p:FRACS.map(f=>at(Math.round(dur*f)))};
    if(++done%1000===0){writeFileSync(out,JSON.stringify(data));console.log(done,s,new Date(t*1000).toISOString());}
  }
}
await Promise.all(Array.from({length:6},worker));
writeFileSync(out,JSON.stringify(data));
console.log('done',Object.entries(data).map(([s,v])=>s+':'+Object.values(v).filter(Boolean).length).join(' '));
