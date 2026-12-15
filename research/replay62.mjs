import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {filters,variants,dailyLimit} from '../p62.mjs';
import {account,priceReason} from '../p61.mjs';
const root=resolve(process.argv[2]||'../Spotter-T3/research');
const {windows,inputs}=await import(pathToFileURL(resolve(root,'audit/rows.mjs')));
const W=604800000,start=inputs.start*1000,end=inputs.end*1000;
assert.equal(end-start,13*W);
const signals=new Map(inputs.candidates.map(s=>[s.t+'/'+s.minute,s]));
const contracts=new Map(inputs.contracts.map(m=>[m.t,m]));
const later=Math.max(...inputs.contracts.map(c=>c.settled))*1000;
const stream=[];
for(const w of windows(8))for(const o of w.gated){
  if(!o.priced||!(o.mid>0&&o.mid<1)||o.left<5||!(o.btc60>0)||!Number.isFinite(o.w60))continue;
  const s=signals.get(w.t+'/'+o.minute),m=contracts.get(w.t);
  assert.equal(o.ticker,m.ticker);assert.equal(s.charts[8].ts,o.at-1);
  const sign=s.up?1:-1;
  const prob=Math.max(.06,Math.min(.94,(s.up?Math.round(s.confidence*100):100-Math.round((1-s.confidence)*100))/100));
  const f={move:sign*(s.spot-s.spot60),priorMove:s.spot120>0?sign*(s.spot60-s.spot120):null,
    change:o.w60,regime:o.regime,mid:o.mid,prob};
  const lag=o.w60<=0;
  stream.push({f,lag,win:o.t*1000,at:o.at*1000,side:lag?o.side:(s.up?'DOWN':'UP'),
    label:{side:m.up?'UP':'DOWN',finalized:true,settledAt:m.settled*1000}});
}
function events(extra){
  const groups=Object.fromEntries(variants.map(name=>[name,[]]));
  for(const {f,lag,...r} of stream){
    const fadePrice=(1-f.mid+.01+extra/100)/.97;
    const price=lag?(f.mid+.01+extra/100)/.97:fadePrice;
    const reason=priceReason(lag?'Market lag':'Mean reversion',price,f.prob);
    if(reason!=='eligible')continue;
    for(const [name,ok] of Object.entries(filters({...f,fadePrice}))){
      if(ok)groups[name].push({...r,price,reason,regime:f.regime});
    }
  }
  return groups;
}
const costs=Array.from({length:9},(_,i)=>i/4);
const grid=costs.map(events);
const sum=xs=>xs.reduce((a,b)=>a+b,0);
// Paired resampling of complete opportunity weeks, preserving settlement delays,
// guard state and UTC boundaries. Resample before funding, not settled P&L.
function depletion(events,limit){
  const weeks=Array.from({length:13},()=>[]);
  for(const r of events)weeks[Math.floor((r.at-start)/W)].push(r);
  let seed=62026,ruin=0;
  const n=1000;
  for(let k=0;k<n;k++){
    const rows=[];
    for(let i=0;i<13;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const j=Math.floor(13*seed/4294967296),shift=(i-j)*W;
      for(const r of weeks[j])rows.push({at:r.at+shift,win:r.win+shift,side:r.side,price:r.price,reason:r.reason,
        label:{...r.label,settledAt:r.label.settledAt+shift}});
    }
    if(account(rows,start,end,Infinity,limit).low<1.01)ruin++;
  }
  return ruin/n;
}
function slices(entries,key){
  const groups=Object.groupBy(entries,key);
  return Object.entries(groups).map(([name,g])=>({name,n:g.length,wins:g.filter(e=>e.profit>0).length,pnl:sum(g.map(e=>e.profit))}));
}
const strategies=variants.map(name=>{
  const entries=[],limit=dailyLimit(name);
  const {recent,...a}=account(grid[0][name],start,end,later,limit,(r,profit)=>entries.push({...r,profit}));
  if(name==='MR control'){assert.equal(a.pnl,62.933596);assert.equal(a.trades,483);}
  const gains=entries.map(e=>e.profit).filter(x=>x>0).sort((a,b)=>b-a);
  const curve=grid.map(g=>{
    const r=account(g[name],start,end,later,limit);
    return {mean:r.pnl/13,trades:r.trades,dd:r.drawdown};
  });
  const late=account(grid[0][name],start+5*W,end,later,limit);
  const bands=slices(entries,r=>r.price<.10?'Under 10¢':r.price<.20?'10–<20¢':r.price<.30?'20–<30¢':r.price<=.40?'30–40¢':'Over 40¢');
  const mean=a.pnl/13;
  const margin=2.179*Math.sqrt(sum(a.weekly.map(x=>(x-mean)**2))/156);
  const result={name,...a,mean,curve,ci:[mean-margin,mean+margin],later:late.pnl/8,early:sum(a.weekly.slice(0,5))/5,
    target:a.weekly.filter(x=>x>=6).length,losing:a.weekly.filter(x=>x<0).length,zero:a.counts.filter(x=>!x).length,
    bands,regimes:slices(entries,r=>r.regime),without:[1,3,5].map(n=>a.pnl-sum(gains.slice(0,n))),
    depletion:[depletion(grid[0][name],limit),depletion(grid[4][name],limit)]};
  console.log(name,a.trades,mean.toFixed(2),curve[4].mean.toFixed(2),a.drawdown.toFixed(2),result.depletion);
  return result;
});
// Expanding-week diagnostic: select only from the original seven variants.
// Use stressed past settlements, no labels at or after the fold boundary.
const chosen=[],test=[],stressTest=[];
for(let i=5;i<13;i++){
  const cutoff=start+i*W;
  let best=0,choice=null;
  for(const name of variants.slice(0,7)){
    const train=account(grid[4][name],start,cutoff,cutoff-1);
    if(train.trades>=30&&train.pnl>best){best=train.pnl;choice=name;}
  }
  chosen.push(choice||'Skip');
  if(choice){
    const next=r=>r.at>=cutoff&&r.at<cutoff+W;
    test.push(...grid[0][choice].filter(next));
    stressTest.push(...grid[4][choice].filter(next));
  }
}
const readout=rows=>{
  const a=account(rows,start+5*W,end,later);
  return {mean:a.pnl/8,weekly:a.weekly,drawdown:a.drawdown,wins:a.wins,losses:a.losses};
};
const walk={chosen,base:readout(test),stress:readout(stressTest)};
writeFileSync('backtest62.json',JSON.stringify({walk,tier:'chart_proxy',start,end,costs,strategies},(_,v)=>typeof v==='number'?+v.toFixed(6):v,2)+'\n');
