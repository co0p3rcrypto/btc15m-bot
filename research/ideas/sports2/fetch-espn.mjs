// Public, read-only: ESPN scoreboards + summaries (DraftKings pickcenter open/close, ESPN pre-game win prob) for World college games.
// node research/ideas/sports2/fetch-espn.mjs   (run from repo root; needs research/data/sports2/events-index.json)
import {existsSync,writeFileSync,readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {matchGame} from './match.mjs';
const DIR='research/data/sports2';
const CFG={WXNCAAMBB:{path:'basketball/mens-college-basketball',groups:['50']},WXNCAAFB:{path:'football/college-football',groups:['80','81']}};
let next=0;
async function get(url){
  for(let i=0;i<7;i++){
    while(next>Date.now())await delay(next-Date.now());
    next=Date.now()+400;
    try{const r=await fetch(url,{signal:AbortSignal.timeout(25000)});if(r.ok)return await r.json();if(r.status===404)return null;}
    catch(e){if(i===6)throw e;}
    await delay(1000*2**i);
  }
  throw Error('unavailable '+url);
}
const idx=JSON.parse(readFileSync(DIR+'/events-index.json'));
const now=Date.now()/1000;
for(const [series,{path,groups}] of Object.entries(CFG)){
  const evs=idx[series].filter(e=>e.strikeDate&&e.strikeDate<now-6*3600);
  const file=DIR+'/espn-'+series+'.json',db=existsSync(file)?JSON.parse(readFileSync(file)):{sb:{},sum:{}};
  const dates=new Set();
  for(const e of evs)for(const d of [-1,0])dates.add(new Date((e.strikeDate+d*86400-5*3600)*1000).toISOString().slice(0,10).replaceAll('-',''));
  for(const d of [...dates].sort())for(const g of groups){
    const k=d+'-'+g;if(db.sb[k])continue;
    const sb=await get(`https://site.api.espn.com/apis/site/v2/sports/${path}/scoreboard?dates=${d}&groups=${g}&limit=400`);
    db.sb[k]=(sb?.events??[]).map(ev=>{const c=ev.competitions[0],t=x=>({name:x.team.displayName,loc:x.team.location,short:x.team.shortDisplayName,abbr:x.team.abbreviation,winner:x.winner??null,score:x.score});
      const h=c.competitors.find(x=>x.homeAway==='home'),a=c.competitors.find(x=>x.homeAway==='away');
      return {id:ev.id,start:Date.parse(ev.date)/1000,neutral:c.neutralSite,status:c.status?.type?.name,home:t(h),away:t(a)};});
  }
  writeFileSync(file,JSON.stringify(db));
  const games=Object.values(db.sb).flat();
  console.log(series,'dates',dates.size,'espn games',games.length);
  let m=0;
  for(const e of evs){
    const g=matchGame(e,games);if(!g)continue;m++;
    if(db.sum[g.id])continue;
    const s=await get(`https://site.api.espn.com/apis/site/v2/sports/${path}/summary?event=${g.id}`);
    const pc=(s?.pickcenter??[]).map(p=>({provider:p.provider?.name,spread:p.spread,details:p.details,
      mlHome:p.homeTeamOdds?.moneyLine??null,mlAway:p.awayTeamOdds?.moneyLine??null,ml:p.moneyline??null,ps:p.pointSpread??null}));
    const wp=s?.winprobability??[];
    const pred=s?.predictor??null;
    db.sum[g.id]={pc,wp0:wp[0]??null,nwp:wp.length,predictor:pred?{home:pred.homeTeam?.gameProjection,away:pred.awayTeam?.gameProjection}:null};
    if(m%100===0){writeFileSync(file,JSON.stringify(db));console.log(series,'matched so far',m);}
  }
  writeFileSync(file,JSON.stringify(db));
  console.log(series,'world past',evs.length,'matched',m);
}
console.log('done');
