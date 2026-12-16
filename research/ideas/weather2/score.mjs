// Pre-registration W2 (PREREG.md): forecast-based EV bets on WXHIGHTEMP at 06:00 local. Offline only.
// node research/ideas/weather2/score.mjs → research/ideas/weather2/results.json
import {readFileSync,writeFileSync} from 'node:fs';
import {cities,bucket,bucketProb,localTs,addDays,omMax,nbsMax,cvt,dayMax,loadEvents,cost} from './lib.mjs';
const calib=JSON.parse(readFileSync('research/ideas/weather2/calib.json')),NU=5;
const events=loadEvents();
const code=e=>e.event.split('-')[1];
function forecast(rule,e,entry){
  const c=cities[code(e)],d=e.metadata.date;let f,cal;
  if(rule==='R1'){f=omMax(code(e),d,'temperature_2m_previous_day1');cal=calib.cities.om1[code(e)];}
  else{const r=entry==='evening'?nbsMax(c.icao,d,addDays(d,-1),18):nbsMax(c.icao,d,d,6);f=r?.txn;cal=calib.cities.nbs06[code(e)];
    if(entry==='evening')cal=calib.cities.nbs18p[code(e)];}
  if(f==null||!cal||cal.n<30)return null;
  return {mu:cvt(f,c.unit)+cal.bias,scale:Math.max(.5,cal.sd*Math.sqrt((NU-2)/NU)),raw:cvt(f,c.unit)};
}
const row=(arr,t)=>(arr??[]).find(r=>r.ts>=t&&r.ts<t+300);
function run(rule,{thr=.05,extra=0,entry='morning',settled=true}={}){
  const bets=[];
  for(const e of events){
    if(e.settled!==settled)continue;
    const c=cities[code(e)],d=e.metadata.date;
    const t=entry==='evening'?localTs(addDays(d,-1),c.tz,22):localTs(d,c.tz,6);
    const fc=forecast(rule,e,entry);if(!fc)continue;
    const truth=settled?null:dayMax(c.icao,d,c.tz,c.unit);if(!settled&&truth==null)continue;
    for(const m of e.markets){
      const k=bucket(m.ticker,m.title),p=bucketProb(k.lo,k.hi,fc.mu,fc.scale,NU);
      const cand=[];
      for(const [side,prob] of [['yes',p],['no',1-p]]){const r=row(m[side],t);if(!r||!(r.ask>0)||r.ask*r.askQty<1)continue;
        const cc=cost(r.ask,extra);cand.push({side,prob,ask:r.ask,depth:r.ask*r.askQty,c:cc,ev:prob-cc});}
      cand.sort((a,b)=>b.ev-a.ev);const b=cand[0];if(!b||b.ev<thr)continue;
      const yesWins=settled?m.result==='yes':truth>=k.lo&&truth<=k.hi;const win=b.side==='yes'?yesWins:!yesWins;
      bets.push({event:e.event,date:d,bucket:m.ticker.split('-').pop(),side:b.side,prob:+b.prob.toFixed(3),ask:+b.ask.toFixed(3),cost:+b.c.toFixed(3),ev:+b.ev.toFixed(3),depth:+b.depth.toFixed(2),win,profit:(win?1/b.c:0)-1});
    }
  }
  return summarize(bets);
}
function tstat(xs){const n=xs.length;if(n<2)return null;const m=xs.reduce((a,b)=>a+b,0)/n,sd=Math.sqrt(xs.reduce((a,b)=>a+(b-m)**2,0)/(n-1));return m/(sd/Math.sqrt(n));}
function summarize(bets){
  const n=bets.length,P=bets.map(b=>b.profit),sum=P.reduce((a,b)=>a+b,0);
  const ev={};for(const b of bets)ev[b.event]=(ev[b.event]??0)+b.profit;
  const half=f=>{const x=bets.filter(b=>f(b.date));return {n:x.length,mean:x.length?x.reduce((a,b)=>a+b.profit,0)/x.length:null};};
  const deployed={};for(const b of bets)deployed[b.date]=(deployed[b.date]??0)+b.depth;
  const dd=Object.values(deployed);
  return {n,events:Object.keys(ev).length,mean:n?sum/n:null,total:sum,winRate:n?bets.filter(b=>b.win).length/n:null,t:tstat(P),tEvent:tstat(Object.values(ev)),
    first:half(d=>d<='2026-12-08'),second:half(d=>d>='2026-12-09'),
    yes:bets.filter(b=>b.side==='yes').length,no:bets.filter(b=>b.side==='no').length,
    meanEV:n?bets.reduce((a,b)=>a+b.ev,0)/n:null,meanCost:n?bets.reduce((a,b)=>a+b.cost,0)/n:null,
    depthPerBet:n?bets.reduce((a,b)=>a+b.depth,0)/n:null,depthPerDay:dd.length?dd.reduce((a,b)=>a+b,0)/dd.length:null,days:dd.length,bets};
}
const out={prereg:'research/ideas/weather2/PREREG.md',primary:{},sensitivity:{},unsettled:{},evening:{}};
const line=(k,r)=>console.log(k.padEnd(22),'n',String(r.n).padStart(3),'ev',r.events,'mean',r.mean==null?'-':(r.mean*100).toFixed(1)+'¢','win',r.winRate==null?'-':(r.winRate*100).toFixed(0)+'%',
  't',r.t?.toFixed(2),'tEv',r.tEvent?.toFixed(2),'halves',[r.first,r.second].map(h=>h.n+':'+(h.mean==null?'-':(h.mean*100).toFixed(1))).join(' '),'Y/N',r.yes+'/'+r.no,'EV̄',r.meanEV?.toFixed(3),'cost̄',r.meanCost?.toFixed(2),'$/day',r.depthPerDay?.toFixed(0));
for(const rule of ['R1','R2']){
  const base=run(rule),stress=run(rule,{extra:.01});
  const pass=base.n>=30&&base.mean>0&&base.tEvent>=2&&base.first.mean>0&&base.second.mean>0&&stress.mean>0;
  out.primary[rule]={base,stress,pass};line(rule+' base',base);line(rule+' +1¢',stress);console.log(rule,'→',pass?'PASS':'fail');
  for(const thr of [.02,.10,.15]){const r=run(rule,{thr});out.sensitivity[rule+'_thr'+thr]=r;line(rule+' thr '+thr,r);}
  const ev=run(rule,{entry:'evening'});out.evening[rule]=ev;line(rule+' 22:00 D-1',ev);
  const un=run(rule,{settled:false});out.unsettled[rule]=un;line(rule+' unsettled(METAR)',un);
}
writeFileSync('research/ideas/weather2/results.json',JSON.stringify(out,null,1));
