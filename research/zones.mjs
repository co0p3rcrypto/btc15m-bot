// Mechanical version of a YouTube "4 triggers" supply/demand method for BTC 15m up/down markets:
// break above supply, rejection off supply, break below demand, bounce off demand.
// Pre-registered on 2026-12-15 before any result was seen:
//  - zones = confirmed pivot highs (supply) / lows (demand) on 1m, 5m, 15m Coinbase bars, last 4 hours,
//    band = level ± w·ATR(14, 1m); pivot strength k bars each side
//  - trigger on the last closed 1m bar at minutes 2, 3, 4, 6; skip conflicts and candles with body > 2·ATR
//  - buy the trigger side at the World chart price 8s later, (mid + 1¢ + extra)/0.97, cap 70¢,
//    first trigger per window, $1 stake, $1.25 daily limit (one loss)
//  - choose k ∈ {2,3} and w ∈ {0.25,0.5} on 15 Jun–14 Sep only (best +1¢ result); score once on 14 Sep–14 Dec.
// node research/zones.mjs
import {readFileSync,writeFileSync} from 'node:fs';
import zlib from 'node:zlib';
import {account} from '../p61.mjs';
const LIMIT=1.25,W=604800000;
const gz=f=>JSON.parse(zlib.gunzipSync(readFileSync(f))).rows;
const raw=new Map();
for(const f of ['research/data/coinbase-summer.json.gz','../Spotter-T3/research/audit/data/coinbase-btcusd-1m.json.gz'])
  for(const [t,low,high,open,close] of gz(f))raw.set(t,{time:t,open,high,low,close});
const bars=[...raw.values()].sort((a,b)=>a.time-b.time);
const at=new Map(bars.map((b,i)=>[b.time,i]));
function resample(tf){
  const out=new Map();
  for(const b of bars){
    const s=b.time-b.time%(tf*60);let x=out.get(s);
    if(!x)out.set(s,x={time:s,open:b.open,high:b.high,low:b.low,close:b.close,n:0});
    x.high=Math.max(x.high,b.high);x.low=Math.min(x.low,b.low);x.close=b.close;x.n++;
  }
  return [...out.values()].filter(x=>x.n===tf).sort((a,b)=>a.time-b.time);
}
const frames={1:bars,5:resample(5),15:resample(15)};
// Pivots with the time they become known (close of the k-th bar after the pivot).
function pivots(k){
  const out=[];
  for(const [tf,list] of Object.entries(frames)){
    for(let i=k;i<list.length-k;i++){
      const h=list[i].high,l=list[i].low;let hi=true,lo=true;
      for(let j=1;j<=k;j++){
        if(!(h>list[i-j].high&&h>=list[i+j].high))hi=false;
        if(!(l<list[i-j].low&&l<=list[i+j].low))lo=false;
      }
      const known=list[i+k].time+tf*60;
      if(hi)out.push({type:'S',level:h,time:list[i].time,known});
      if(lo)out.push({type:'D',level:l,time:list[i].time,known});
    }
  }
  return out.sort((a,b)=>a.known-b.known);
}
const pivotCache={2:pivots(2),3:pivots(3)};
function atr(i){
  let s=0;for(let j=i-14;j<i;j++)s+=Math.max(bars[j].high-bars[j].low,Math.abs(bars[j].high-bars[j-1].close),Math.abs(bars[j].low-bars[j-1].close));
  return s/14;
}
const OFF=[2,3,4,6].flatMap(m=>[m*60+7,m*60+7-60]);
export function trigger(k,w,t0){
  const i=at.get(t0-60);if(i===undefined||i<20)return null;
  const b=bars[i],p=bars[i-1],a=atr(i);if(!(a>0)||p.time!==b.time-60)return null;
  if(Math.abs(b.close-b.open)>2*a)return {skip:'chase'};
  const band=w*a;
  // Zones known before the trigger bar opened, formed within the last 4 hours.
  const zs=pivotCache[k].filter(z=>z.known<=b.time&&z.time>=b.time-14400);
  const S=zs.filter(z=>z.type==='S'&&z.level+band>=p.close).reduce((m,z)=>!m||z.level<m.level?z:m,null);
  const D=zs.filter(z=>z.type==='D'&&z.level-band<=p.close).reduce((m,z)=>!m||z.level>m.level?z:m,null);
  const hits=[];
  if(S&&p.close<=S.level+band&&b.close>S.level+band)hits.push(['Break above supply','UP']);
  if(S&&b.high>=S.level-band&&b.close<S.level-band&&b.close<b.open)hits.push(['Rejection off supply','DOWN']);
  if(D&&p.close>=D.level-band&&b.close<D.level-band)hits.push(['Break below demand','DOWN']);
  if(D&&b.low<=D.level+band&&b.close>D.level+band&&b.close>b.open)hits.push(['Bounce off demand','UP']);
  if(!hits.length)return null;
  if(new Set(hits.map(h=>h[1])).size>1)return {skip:'conflict'};
  return {name:hits[0][0],side:hits[0][1]};
}
const periods=[
  {key:'oos',label:'15 Jun – 14 Sep 2026 (design)',start:Date.UTC(2026,5,15,8,30)/1000,file:'research/data/world-oos.json'},
  {key:'is',label:'14 Sep – 14 Dec 2026 (one-shot test)',start:1789374600,file:'research/data/world-is.json'}];
function rows(p,k,w,extra){
  const world=JSON.parse(readFileSync(p.file)),out=[];
  for(let t=p.start;t<p.start+13*604800;t+=900){
    const d=world[t];if(!d)continue;
    for(const m of [2,3,4,6]){
      const g=trigger(k,w,t+m*60);if(!g||g.skip)continue;
      const yes=d.p[OFF.indexOf(m*60+7)];if(!(yes>0&&yes<1))continue;
      const price=((g.side==='UP'?yes:1-yes)+.01+extra/100)/.97;
      if(price>.70)continue;
      out.push({at:(t+m*60+8)*1000,win:t*1000,price,side:g.side,trigger:g.name,reason:'eligible',
        label:{side:d.up?'UP':'DOWN',finalized:true,settledAt:d.settled*1000}});
    }
  }
  return out;
}
const sum=x=>x.reduce((a,b)=>a+b,0);
function score(p,k,w){
  const start=p.start*1000,end=start+13*W,base=rows(p,k,w,0),entries=[];
  const {recent,...a}=account(base,start,end,Infinity,LIMIT,(r,x)=>entries.push({trigger:r.trigger,x}));
  const mean=a.pnl/13,ci=2.179*Math.sqrt(sum(a.weekly.map(v=>(v-mean)**2))/156);
  const top=entries.map(e=>e.x).filter(x=>x>0).sort((x,y)=>y-x);
  const by=Object.entries(Object.groupBy(entries,e=>e.trigger)).map(([name,g])=>({name,n:g.length,wins:g.filter(e=>e.x>0).length,pnl:sum(g.map(e=>e.x))}));
  // Unfiltered hit rate vs price paid, before account limits.
  const hit=base.filter(r=>r.side===r.label.side).length/Math.max(1,base.length),paid=sum(base.map(r=>r.price))/Math.max(1,base.length);
  return {k,w,wins:a.wins,losses:a.losses,trades:a.trades,mean,ci:[mean-ci,mean+ci],weekly:a.weekly,drawdown:a.drawdown,low:a.low,
    c1:account(rows(p,k,w,1),start,end,Infinity,LIMIT).pnl/13,five:account(base,start,end,Infinity,5).pnl/13,
    ex5:(a.pnl-sum(top.slice(0,5)))/13,losing:a.weekly.filter(x=>x<0).length,triggers:by,signals:base.length,hit,paid};
}
const grid=[[2,.25],[2,.5],[3,.25],[3,.5]];
const design=grid.map(([k,w])=>score(periods[0],k,w));
const chosen=design.reduce((b,x)=>x.c1>b.c1?x:b);
const test=score(periods[1],chosen.k,chosen.w);
const fmt=a=>`k${a.k} w${a.w} ${a.wins}W/${a.losses}L wk ${a.mean.toFixed(2)} +1c ${a.c1.toFixed(2)} dd ${a.drawdown.toFixed(2)} lose ${a.losing} ex5 ${a.ex5.toFixed(2)} | hit ${(a.hit*100).toFixed(1)}% vs paid ${(a.paid*100).toFixed(1)}¢ on ${a.signals} signals`;
console.log('DESIGN (Jun–Sep)');design.forEach(a=>console.log(' ',fmt(a)));
console.log('CHOSEN k',chosen.k,'w',chosen.w);
console.log('TEST (Sep–Dec, one shot)\n ',fmt(test));
console.log(' triggers',JSON.stringify(test.triggers.map(t=>[t.name,t.wins+'/'+t.n,t.pnl.toFixed(2)])));
writeFileSync('backtestzones.json',JSON.stringify({tier:'chart_proxy',source:'https://www.youtube.com/watch?v=pVQI2F4oF-Q',limit:LIMIT,
  periods:periods.map(p=>p.label),design,chosen:{k:chosen.k,w:chosen.w},test},(_,v)=>typeof v==='number'?+v.toFixed(5):v)+'\n');
