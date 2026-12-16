// Public, read-only: World books for college/tennis/combat game-winner markets, 6h before start to 10 min after. No credential or order.
// node research/ideas/sports2/fetch-world.mjs   (run from repo root)
import {existsSync,mkdirSync,writeFileSync,readFileSync,renameSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
const W='https://markets-api-proxy.world-xyz.workers.dev/api/v1/',DIR='research/data/sports2/world';
const headers={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
const SERIES=(process.argv[2]??'WXNCAAMBB,WXNCAAFB,WXATPMATCH,WXWTAMATCH,WXUFCFIGHT,WXBOXING').split(',');
mkdirSync(DIR,{recursive:true});
let next=0;
async function get(url){
  for(let i=0;i<7;i++){
    while(next>Date.now())await delay(next-Date.now());
    next=Date.now()+360; // <=3 req/s
    try{const r=await fetch(url,{headers,signal:AbortSignal.timeout(25000)});if(r.ok)return await r.json();if(r.status===404)return null;}
    catch(e){if(i===6)throw e;}
    await delay(1000*2**i);
  }
  throw Error('unavailable '+url);
}
const now=Date.now()/1000;let n=0;
for(const series of SERIES){
  const events=[];let cursor=null;
  do{const j=await get(W+'events?seriesTicker='+series+'&limit=200'+(cursor?'&cursor='+encodeURIComponent(cursor):''));events.push(...j.events);cursor=j.events.length?j.cursor:null;}while(cursor);
  const done=events.filter(e=>e.strikeDate&&e.strikeDate<now-6*3600);
  console.log(series,'events',events.length,'past',done.length);
  for(const e of done){
    const file=DIR+'/'+e.ticker+'.json';if(existsSync(file))continue;
    const ms=(await get(W+'markets?eventTicker='+e.ticker+'&limit=10'))?.markets??[];
    const out=[];
    for(const m of ms){
      const h=await get(W+'market/'+m.ticker+'/price-history?startTs='+(e.strikeDate-6*3600)+'&endTs='+(e.strikeDate+10*60)+'&resolution=60');
      out.push({ticker:m.ticker,title:m.title,side:m.metadata?.home_or_away??null,status:m.status,result:m.result,volume:m.volume,yes:h?.yes??null,no:h?.no??null});
    }
    writeFileSync(file+'.part',JSON.stringify({event:e.ticker,series,start:e.strikeDate,title:e.title,subtitle:e.subtitle,volume:e.volume,meta:e.metadata,markets:out}));renameSync(file+'.part',file);
    if(++n%50===0)console.log(new Date().toISOString(),n);
  }
}
console.log('done',n);
