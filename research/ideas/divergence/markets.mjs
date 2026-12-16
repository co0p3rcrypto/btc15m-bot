// Step 1b: fetch all markets for events of long-dated series (series with <=15 events: futures/politics/awards/macro).
import * as L from './lib.mjs';import fs from 'fs';
const E=JSON.parse(fs.readFileSync(L.DATA+'/events.json'));
const out={};
for(const [s,evs] of Object.entries(E)){
  if(evs.length>15)continue;
  for(const e of evs){
    let cur=null,ms=[];
    for(let p=0;p<20;p++){const r=await L.world(`markets?eventTicker=${encodeURIComponent(e.ticker)}&limit=100`+(cur?`&cursor=${encodeURIComponent(cur)}`:''));
      if(r.__error){console.error(e.ticker,r.__error);break;}ms.push(...(r.markets||[]));cur=r.cursor;if(!cur)break;}
    out[e.ticker]={series:s,event:e,markets:ms};
  }
}
fs.writeFileSync(L.DATA+'/markets.json',JSON.stringify(out));
const now=Date.now()/1000;
for(const [t,o] of Object.entries(out)){const ms=o.markets;const fin=ms.filter(m=>m.status==='finalized');
  const ot=Math.min(...ms.map(m=>+new Date(m.openTime)/1000||m.openTime));
  console.log(t.padEnd(28),'mx='+(o.event.mutuallyExclusive?1:0),'n='+ms.length,'fin='+fin.length,'yes='+fin.filter(m=>m.result==='yes').length,'statuses='+[...new Set(ms.map(m=>m.status))].join('/'),'|',String(o.event.title).slice(0,50));}
