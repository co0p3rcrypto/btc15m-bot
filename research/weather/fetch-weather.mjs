// Public, read-only World history for WXHIGHTEMP (daily high temperature). No credential, order or live service.
// Saves research/data/weather/{event}.json with event metadata, markets (bucket, result) and 1-minute books.
// node research/weather/fetch-weather.mjs
import {existsSync,mkdirSync,writeFileSync,renameSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
const B='https://markets-api-proxy.world-xyz.workers.dev/api/v1/',DIR='research/data/weather';
const headers={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
mkdirSync(DIR,{recursive:true});
let next=0;
async function get(url){
  for(let i=0;i<6;i++){
    while(next>Date.now())await delay(next-Date.now());
    next=Date.now()+300;
    try{const r=await fetch(B+url,{headers,signal:AbortSignal.timeout(25000)});if(r.ok)return await r.json();if(r.status===404)return null;
      if(r.status===400)throw Error('HTTP 400 '+url+' '+(await r.text()).slice(0,120));}
    catch(e){if(String(e.message).startsWith('HTTP 400')||i===5)throw e;}
    await delay(1000*2**i);
  }
}
const events=[];let cursor=null;
do{const j=await get('events?seriesTicker=WXHIGHTEMP&limit=200'+(cursor?'&cursor='+encodeURIComponent(cursor):''));events.push(...j.events);cursor=j.events.length?j.cursor:null;}while(cursor);
console.log('events',events.length);
for(const e of events){
  const file=DIR+'/'+e.ticker+'.json';if(existsSync(file))continue;
  const {markets}=await get('markets?eventTicker='+e.ticker+'&limit=100');
  if(!markets.length||!markets.every(m=>m.status==='finalized'))continue; // only settled events
  const close=Math.max(...markets.map(m=>m.closeTime));
  const out=[];
  for(const m of markets){
    const h=await get('market/'+m.ticker+'/price-history?startTs='+(close-40*3600)+'&endTs='+close+'&resolution=60');
    out.push({ticker:m.ticker,title:m.title,result:m.result,closeTime:m.closeTime,volume:m.volume,
      yes:h?.yes??null,no:h?.no??null});
  }
  writeFileSync(file+'.part',JSON.stringify({event:e.ticker,metadata:e.metadata,close,markets:out}));renameSync(file+'.part',file);
  process.stdout.write('.');
}
console.log('\ndone');
