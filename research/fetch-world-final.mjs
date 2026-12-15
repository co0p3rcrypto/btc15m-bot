// Final 35 seconds of WXBTC5M / WXETH5M (every 3rd window) and WXBTC60M (every window), plus result.
// Pre-registration 5. Public endpoints. node research/fetch-world-final.mjs <startUnix> <endUnix> <out.json>
import {writeFileSync,existsSync,readFileSync} from 'node:fs';
const [start,end,out]=[+process.argv[2],+process.argv[3],process.argv[4]];
const B='https://markets-api-proxy.world-xyz.workers.dev/api/v1',H={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
const M=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'],pad=n=>String(n).padStart(2,'0');
const tk=(s,t,len)=>{const d=new Date(t*1000);return s+'-'+pad(d.getUTCFullYear()%100)+M[d.getUTCMonth()]+pad(d.getUTCDate())+pad(d.getUTCHours())+pad(d.getUTCMinutes())+'-'+len;};
const SERIES=[['WXBTC5M',5,900],['WXETH5M',5,900],['WXBTC60M',60,3600]];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function get(url){for(let i=0;i<6;i++){try{const r=await fetch(url,{headers:H,signal:AbortSignal.timeout(15000)});if(r.status===404)return null;if(r.ok)return await r.json();}catch{}await sleep(500*2**i);}throw Error('fetch failed '+url);}
const data=existsSync(out)?JSON.parse(readFileSync(out)):{},jobs=[];
for(const [s,len,step] of SERIES){data[s]??={};for(let t=Math.ceil(start/step)*step;t<end;t+=step)if(!(t in data[s]))jobs.push([s,len,t]);}
let n=0;
async function worker(){
  while(jobs.length){
    const [s,len,t]=jobs.shift(),ticker=tk(s,t,len),close=t+len*60;
    const [m,h]=await Promise.all([get(`${B}/market/${ticker}`),get(`${B}/event/${ticker.replace(/-\d+$/,'')}/percentage-history?startTs=${close-35}&endTs=${close}&resolution=1`)]);
    if(!m||m.status!=='finalized'||!['yes','no'].includes(m.result)){data[s][t]=null;continue;}
    const pts=new Map((h?.markets?.find(x=>x.ticker===ticker)?.points||[]).map(p=>[p.ts,p.percentage]));
    const at=sec=>{for(let k=0;k<=2;k++){const v=pts.get(close-sec-k);if(v>0&&v<1)return +v.toFixed(5);}return null;};
    data[s][t]={up:m.result==='yes',p30:at(30),p25:at(25)};
    if(++n%2000===0){writeFileSync(out,JSON.stringify(data));console.log(n,s,new Date(t*1000).toISOString());}
  }
}
await Promise.all(Array.from({length:6},worker));
writeFileSync(out,JSON.stringify(data));
console.log('done',Object.entries(data).map(([s,v])=>s+':'+Object.values(v).filter(Boolean).length).join(' '));
