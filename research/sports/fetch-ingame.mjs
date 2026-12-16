// Public, read-only: World NBA in-game 1-minute books and ESPN play-by-play win probability. No credential or order.
// node research/sports/fetch-ingame.mjs
import {existsSync,mkdirSync,readdirSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
const W='https://markets-api-proxy.world-xyz.workers.dev/api/v1/',DIR='research/data/sports',OUT=DIR+'/ingame';
const headers={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
mkdirSync(OUT,{recursive:true});
let next=0;
async function get(url,opts={}){
  for(let i=0;i<6;i++){
    while(next>Date.now())await delay(next-Date.now());
    next=Date.now()+300;
    try{const r=await fetch(url,{...opts,signal:AbortSignal.timeout(25000)});if(r.ok)return await r.json();if(r.status===404)return null;}
    catch(e){if(i===5)throw e;}
    await delay(1000*2**i);
  }
  throw Error('unavailable '+url);
}
const nick=t=>t.trim().split(/\s+/).pop().toLowerCase();
const espn=Object.values(JSON.parse(readFileSync(DIR+'/espn-WXNBA.json'))).flat();
let n=0;
for(const f of readdirSync(DIR).filter(f=>/^WXNBA-.*\.json$/.test(f))){
  const e=JSON.parse(readFileSync(DIR+'/'+f)),file=OUT+'/'+e.event+'.json';
  if(existsSync(file))continue;
  const home=e.markets.find(m=>m.side==='home');if(!home||e.markets.length!==2)continue;
  const g=espn.find(x=>Math.abs(x.start-e.start)<=1800&&[x.home.short,x.home.name].some(s=>nick(s)===nick(home.title)));
  if(!g)continue;
  const s=await get('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event='+g.id);
  const wall=new Map((s?.plays??[]).map(p=>[String(p.id),Date.parse(p.wallclock)/1000]));
  const wp=(s?.winprobability??[]).map(w=>({ts:wall.get(String(w.playId)),home:w.homeWinPercentage})).filter(x=>Number.isFinite(x.ts)&&Number.isFinite(x.home));
  const books=[];
  for(const m of e.markets){
    const h=await get(W+'market/'+m.ticker+'/price-history?startTs='+e.start+'&endTs='+(e.start+4*3600)+'&resolution=60',{headers});
    books.push({ticker:m.ticker,side:m.side,result:m.result,yes:h?.yes??null});
  }
  writeFileSync(file+'.part',JSON.stringify({event:e.event,start:e.start,espn:g.id,wp,books}));renameSync(file+'.part',file);
  if(++n%50===0)console.log(n);
}
console.log('done',n);
