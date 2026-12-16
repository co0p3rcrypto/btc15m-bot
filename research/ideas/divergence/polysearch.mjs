// Step 1c: find Polymarket candidate events for each finalized World event (search only; prints candidates).
import * as L from './lib.mjs';import fs from 'fs';
const M=JSON.parse(fs.readFileSync(L.DATA+'/markets.json'));
const out={};
for(const [t,o] of Object.entries(M)){
  if(!o.markets.some(m=>m.status==='finalized'))continue;
  const q=String(o.event.title).replace(/[—–-]/g,' ');
  const cands=[];
  for(const qq of [q,q+' closed']){ // second form rarely helps; keep first + events_status=closed
  }
  for(const st of ['','&events_status=closed']){
    const r=await L.gamma(`public-search?q=${encodeURIComponent(q)}&limit_per_type=10${st}`);
    for(const e of r.events||[])if(!cands.find(c=>c.id===e.id))cands.push({id:e.id,slug:e.slug,title:e.title,closed:e.closed,n:e.markets?.length,vol:e.volume,end:e.endDate});
  }
  out[t]=cands;
  console.log('\n##',t,'|',o.event.title);for(const c of cands.slice(0,12))console.log('  ',c.closed?'C':'o',c.n,Math.round(c.vol||0),c.slug,'|',c.title);
}
fs.writeFileSync(L.DATA+'/polysearch.json',JSON.stringify(out));
