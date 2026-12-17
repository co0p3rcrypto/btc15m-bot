// Public settlement times for all 238 markets sets, including unresolved ones.
import {request} from '../../books/fetch.mjs';
import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const root='research/data/afternoon/';
mkdirSync(root,{recursive:true});
const all={},seen=new Set();
let cursor;
do{
 const url='https://markets-api-proxy.world-xyz.workers.dev/api/v1/events?seriesTicker=WXHIGHTEMP&limit=100&withNestedMarkets=true'+(cursor?'&cursor='+encodeURIComponent(cursor):'');
 const batch=await request(url);
 for(const e of batch.events){
  const d=e.metadata?.date;
  if(!d||d<'2026-12-02'||d>'2026-12-15')continue;
  assert(!all[e.ticker]);
  const outcomes={};
  for(const m of e.markets){
   const {ticker,eventTicker,openTime,closeTime,closedAt,updatedAt,status,result}=m;
   assert(eventTicker===e.ticker&&!outcomes[ticker]);
   outcomes[ticker]={openTime,closeTime,closedAt,updatedAt,status,result};
  }
  all[e.ticker]={station:e.metadata.icao,date:d,outcomes};
 }
 cursor=batch.events.length?batch.cursor:null;
 assert(!cursor||!seen.has(cursor));
 seen.add(cursor);
}while(cursor);
const byDay={};
for(const e of Object.values(all)){
 const x=byDay[e.date]??={events:0,settled:0};
 x.events++;
 if(Object.values(e.outcomes).every(m=>m.status==='finalized'&&m.closedAt>0))x.settled++;
}
console.log(Object.keys(all).length,byDay);
assert(Object.keys(all).length===238);
writeFileSync(root+'metadata-'+Math.floor(Date.now()/1000)+'.json',JSON.stringify(all));
