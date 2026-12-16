// Live World top-of-book snapshots for the half-spread cost input (Pre-registrations 2 and 7).
// node research/snap-spreads.mjs <out.json> <count> <intervalSec> SERIES:len,...
import {writeFileSync} from 'node:fs';
const [out,count,every,list]=[process.argv[2],+process.argv[3],+process.argv[4],process.argv[5]];
const B='https://markets-api-proxy.world-xyz.workers.dev/api/v1',H={Origin:'https://world.xyz',Referer:'https://world.xyz/'};
const M=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'],pad=n=>String(n).padStart(2,'0');
const tk=(s,t,len)=>{const d=new Date(t*1000);return s+'-'+pad(d.getUTCFullYear()%100)+M[d.getUTCMonth()]+pad(d.getUTCDate())+pad(d.getUTCHours())+pad(d.getUTCMinutes())+'-'+len;};
const series=list.split(',').map(x=>{const [n,l]=x.split(':');return [n,+l];}),snaps={};
for(let i=0;i<count;i++){
  const now=Date.now()/1000;
  await Promise.all(series.map(async([s,len])=>{const t=Math.floor(now/(len*60))*len*60;
    try{const m=await (await fetch(`${B}/market/${tk(s,t,len)}`,{headers:H,signal:AbortSignal.timeout(5000)})).json();
      if(m.yesBid!=null&&m.yesAsk!=null)(snaps[s]??=[]).push({frac:(now-t)/(len*60),bid:+m.yesBid,ask:+m.yesAsk});}catch{}}));
  writeFileSync(out,JSON.stringify(snaps));
  if(i<count-1)await new Promise(r=>setTimeout(r,every*1000));
}
console.log(Object.entries(snaps).map(([k,v])=>k+':'+v.length).join(' '));
