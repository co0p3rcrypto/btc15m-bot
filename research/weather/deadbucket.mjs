// Pre-registration W1: weather dead buckets on World's recorded 1-minute quotes. Offline only.
// node research/weather/deadbucket.mjs
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {readMetar,toF,bucket} from './metar.mjs';

const worst=(ask,extra=0)=>(ask+.005+extra)/.97;
const met={},events=readdirSync('research/data/weather').filter(f=>f.endsWith('.json')).map(f=>JSON.parse(readFileSync('research/data/weather/'+f)));
const lag=[];
function run(margin,{extra=0,wait=0}={}){
  const trades=[];
  for(const e of events){
    const icao=e.metadata.icao,start=e.close-86400,obs=(met[icao]??=readMetar(icao));
    const unit=e.markets[0].title.includes('°C')?'C':'F';
    const reps=obs.filter(o=>o.ts>=start&&o.ts<e.close&&(unit==='C'||o.tenths))
      .map(o=>({at:o.ts+600,v:unit==='F'?Math.floor(toF(o.c)+.5):Math.round(o.c)})).sort((a,b)=>a.at-b.at);
    // Confirmed maximum: second-largest value among available reports.
    const conf=[];let a=-Infinity,b=-Infinity;
    for(const r of reps){if(r.v>a){b=a;a=r.v;}else if(r.v>b)b=r.v;conf.push({at:r.at,M:b});}
    for(const m of e.markets){
      const k=bucket(m.ticker,m.title);if(!Number.isFinite(k.hi))continue;
      const dead=conf.find(c=>c.M>=k.hi+1+margin);if(!dead)continue;
      const from=Math.ceil(dead.at/60)*60+60+wait;
      const no=(m.no??[]).filter(q=>q.ts>=from&&q.ts<e.close);
      const q=no.find(q=>Number.isFinite(q.ask)&&q.ask>0&&q.ask*q.askQty>=1&&worst(q.ask,extra)<=.97);
      if(margin===0&&!extra&&!wait){const hit=(m.no??[]).find(x=>x.ts>=dead.at&&(x.ask>=.97||x.ask==null));lag.push(hit?(hit.ts-dead.at)/60:null);}
      if(!q)continue;
      const price=worst(q.ask,extra),win=m.result==='no',profit=(win?Math.floor(1e6/price)/1e6:0)-1-.01;
      trades.push({event:e.event,bucket:m.ticker.split('-').pop(),dead:dead.at,at:q.ts,ask:q.ask,price,win,profit,date:e.metadata.date});
    }
  }
  const n=trades.length,sum=trades.reduce((s,t)=>s+t.profit,0),losses=trades.filter(t=>!t.win);
  const half=d=>trades.filter(t=>d(t.date)).reduce((s,t)=>s+t.profit,0);
  return {n,wins:n-losses.length,losses,mean:n?sum/n:0,total:sum,first:half(d=>d<='2026-12-08'),second:half(d=>d>='2026-12-09'),
    medianAsk:n?trades.map(t=>t.ask).sort((x,y)=>x-y)[n>>1]:null,trades};
}
const out={prereg:'research/weather/DEADBUCKET.md',events:events.length,variants:{}};
for(const margin of [0,1]){
  const base=run(margin),stress=run(margin,{extra:.01}),late=run(margin,{wait:600});
  const pass=base.n>=40&&base.losses.length<=1&&stress.mean>=.02&&stress.first>0&&stress.second>0;
  out.variants['margin'+margin]={base,stress,late,pass};
  for(const [k,r] of Object.entries({base,stress,late}))
    console.log('margin',margin,k.padEnd(6),'n',r.n,'lost',r.losses.length,'mean ¢',(r.mean*100).toFixed(2),'total $',r.total.toFixed(2),'halves',r.first.toFixed(2),r.second.toFixed(2),'median ask',r.medianAsk?.toFixed(3));
  for(const l of base.losses)console.log('  LOSS',l.event,l.bucket,'ask',l.ask.toFixed(3));
  console.log('margin',margin,'→',pass?'PASS':'fail');
}
const L=lag.filter(x=>x!=null).sort((a,b)=>a-b);
out.lagMinutes={n:lag.length,neverReached:lag.filter(x=>x==null).length,median:L[L.length>>1]??null,q90:L[Math.floor(L.length*.9)]??null};
console.log('minutes from dead to NO ask ≥ 0.97',out.lagMinutes,'events',events.length);
writeFileSync('research/weather/deadbucket.json',JSON.stringify(out,null,1));
