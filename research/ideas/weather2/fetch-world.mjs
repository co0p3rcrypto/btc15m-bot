// Fetch settled WXHIGHTEMP events not already saved in research/data/weather into research/data/weather2/world.
// Same format as research/weather/fetch-weather.mjs (1-minute books, close-40h..close). Read-only.
// node research/ideas/weather2/fetch-world.mjs [--unsettled]
import {existsSync,mkdirSync,writeFileSync,renameSync} from 'node:fs';
import {get} from './world.mjs';
const UNS=process.argv.includes('--unsettled');
const DIR='research/data/weather2/'+(UNS?'world_unsettled':'world');mkdirSync(DIR,{recursive:true});
const events=[];let cursor=null;
do{const j=await get('events?seriesTicker=WXHIGHTEMP&limit=200'+(cursor?'&cursor='+encodeURIComponent(cursor):''));events.push(...j.events);cursor=j.events.length?j.cursor:null;}while(cursor);
let saved=0,skipped=0;
for(const e of events){
  if(existsSync('research/data/weather/'+e.ticker+'.json')||existsSync(DIR+'/'+e.ticker+'.json'))continue;
  const {markets}=await get('markets?eventTicker='+e.ticker+'&limit=100');
  const close=Math.max(...markets.map(m=>m.closeTime));const fin=markets.length&&markets.every(m=>m.status==='finalized');
  // --unsettled: closed events whose markets are not finalized (outcome later taken from METAR, flagged).
  if(UNS?(fin||close>Date.now()/1000):!fin){skipped++;continue;}const out=[];
  for(const m of markets){
    const h=await get('market/'+m.ticker+'/price-history?startTs='+(close-40*3600)+'&endTs='+close+'&resolution=60');
    out.push({ticker:m.ticker,title:m.title,result:m.result,status:m.status,closeTime:m.closeTime,volume:m.volume,yes:h?.yes??null,no:h?.no??null});
  }
  const f=DIR+'/'+e.ticker+'.json';writeFileSync(f+'.part',JSON.stringify({event:e.ticker,metadata:e.metadata,close,markets:out}));renameSync(f+'.part',f);saved++;
  process.stdout.write('.');
}
console.log('\nevents',events.length,'saved',saved,'not finalized',skipped);
