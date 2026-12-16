// Step 1a: list every event of every non-up-or-down World series (all statuses).
import * as L from './lib.mjs';import fs from 'fs';
const S=JSON.parse(fs.readFileSync(L.DATA+'/series.json'));
const out={};
for(const s of S){
  if((s.tags||[]).includes('up-or-down'))continue;
  let cur=null,evs=[];
  for(let p=0;p<50;p++){const r=await L.world(`events?seriesTicker=${s.ticker}&limit=200`+(cur?`&cursor=${encodeURIComponent(cur)}`:''));
    if(r.__error){console.error(s.ticker,r.__error);break;}
    evs.push(...(r.events||[]));cur=r.cursor;if(!cur)break;}
  out[s.ticker]=evs;console.log(s.ticker,evs.length);
}
fs.writeFileSync(L.DATA+'/events.json',JSON.stringify(out));
