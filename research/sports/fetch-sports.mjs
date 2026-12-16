// Public, read-only: World game-winner books around tip-off plus ESPN DraftKings closing moneylines. No credential or order.
// node research/sports/fetch-sports.mjs
import {existsSync,mkdirSync,writeFileSync,readFileSync,renameSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
const W='https://markets-api-proxy.world-xyz.workers.dev/api/v1/',DIR='research/data/sports';
const headers={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
const LEAGUES={WXNBA:'basketball/nba',WXNHL:'hockey/nhl',WXNFL:'football/nfl'};
mkdirSync(DIR,{recursive:true});
let next=0;
async function get(url,opts={}){
  for(let i=0;i<6;i++){
    while(next>Date.now())await delay(next-Date.now());
    next=Date.now()+250;
    try{const r=await fetch(url,{...opts,signal:AbortSignal.timeout(25000)});if(r.ok)return await r.json();if(r.status===404)return null;}
    catch(e){if(i===5)throw e;}
    await delay(1000*2**i);
  }
  throw Error('unavailable '+url);
}
const now=Date.now()/1000;
for(const [series,path] of Object.entries(LEAGUES)){
  const events=[];let cursor=null;
  do{const j=await get(W+'events?seriesTicker='+series+'&limit=200'+(cursor?'&cursor='+encodeURIComponent(cursor):''),{headers});events.push(...j.events);cursor=j.events.length?j.cursor:null;}while(cursor);
  const done=events.filter(e=>e.strikeDate&&e.strikeDate<now-6*3600);
  console.log(series,'events',events.length,'started',done.length);
  // World books around the start.
  for(const e of done){
    const file=DIR+'/'+e.ticker+'.json';if(existsSync(file))continue;
    const {markets}=await get(W+'markets?eventTicker='+e.ticker+'&limit=10',{headers});
    const out=[];
    for(const m of markets){
      const h=await get(W+'market/'+m.ticker+'/price-history?startTs='+(e.strikeDate-3*3600)+'&endTs='+(e.strikeDate+15*60)+'&resolution=60',{headers});
      out.push({ticker:m.ticker,title:m.title,side:m.metadata?.home_or_away??null,status:m.status,result:m.result,volume:m.volume,yes:h?.yes??null});
    }
    writeFileSync(file+'.part',JSON.stringify({event:e.ticker,series,start:e.strikeDate,title:e.title,markets:out}));renameSync(file+'.part',file);
  }
  // ESPN scoreboards for every US date touched, then summaries for DraftKings lines.
  const dates=new Set();
  for(const e of done)for(const d of [-1,0])dates.add(new Date((e.strikeDate+d*86400-5*3600)*1000).toISOString().slice(0,10).replaceAll('-',''));
  const espnFile=DIR+'/espn-'+series+'.json',espn=existsSync(espnFile)?JSON.parse(readFileSync(espnFile)):{};
  for(const d of [...dates].sort()){
    if(espn['d'+d])continue;
    const sb=await get('https://site.api.espn.com/apis/site/v2/sports/'+path+'/scoreboard?dates='+d+'&limit=300');
    const games=[];
    for(const ev of sb?.events??[]){
      const c=ev.competitions[0],home=c.competitors.find(x=>x.homeAway==='home'),away=c.competitors.find(x=>x.homeAway==='away');
      const s=await get('https://site.api.espn.com/apis/site/v2/sports/'+path+'/summary?event='+ev.id);
      const pc=(s?.pickcenter??[]).find(p=>/draft ?kings/i.test(p.provider?.name??''))??null;
      games.push({id:ev.id,start:Date.parse(ev.date)/1000,status:c.status?.type?.name,
        home:{name:home.team.displayName,short:home.team.shortDisplayName,abbr:home.team.abbreviation,winner:home.winner??null},
        away:{name:away.team.displayName,short:away.team.shortDisplayName,abbr:away.team.abbreviation,winner:away.winner??null},
        ml:pc?{home:pc.homeTeamOdds?.moneyLine??null,away:pc.awayTeamOdds?.moneyLine??null,provider:pc.provider?.name}:null});
    }
    espn['d'+d]=games;writeFileSync(espnFile,JSON.stringify(espn));
  }
  console.log(series,'espn dates',dates.size);
}
console.log('done');
