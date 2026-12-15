// Proposal 6.4 chart-proxy replay. Run: node research/replay64.mjs ../Spotter-T3/research
// Exploratory and in-sample. Same 13 weeks as 6.1–6.3, no historical fills.
import {resolve} from 'node:path';
import {writeFileSync,readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {account} from '../p61.mjs';
import {rules64,evaluate64,sigmaBp,LIMIT64} from '../p64.mjs';
const root=resolve(process.argv[2]||'../Spotter-T3/research');
const {inputs,windows}=await import(pathToFileURL(resolve(root,'audit/rows.mjs')));
const flow=JSON.parse(readFileSync('data/flow/minutes.json'));
const start=inputs.start*1000,end=inputs.end*1000,W=604800000;
assert.equal(end-start,13*W);
const contracts=new Map(inputs.contracts.map(m=>[m.t,m]));
const later=Math.max(...inputs.contracts.map(m=>m.settled))*1000;
const legacy=new Set(windows(8).flatMap(w=>w.gated.filter(o=>o.btc60>0&&o.w60>0).map(o=>o.at)));
const costs=Array.from({length:9},(_,i)=>i/4);
const delays=[0,8,30];
const sum=xs=>xs.reduce((a,b)=>a+b,0);

// Rows per rule at a given added cost and chart delay. Inputs use only minutes closed at or before entry.
function events(extra,delay=8){
  const groups=Object.fromEntries([...rules64,'6.1 MR ≥15¢'].map(k=>[k,[]]));
  for(const s of inputs.candidates){
    const c=s.charts[delay],t0=s.t+s.minute*60,at=t0+delay,m=contracts.get(s.t);
    if(!c||!(c.yes>0&&c.yes<1)||s.t+900-at<300)continue;
    assert.equal(s.ticker,m.ticker);assert.ok(c.ts<at);
    const cost=mid=>(mid+.01+extra/100)/.97;
    const up=cost(c.yes),down=cost(1-c.yes);
    const close=k=>flow[t0-60*k]?.[2];
    const closes=Array.from({length:16},(_,i)=>close(15-i));
    const f={up,down,move:1e4*(s.spot/s.spot60-1),
      priorMove:s.spot120?1e4*(s.spot60/s.spot120-1):NaN,
      sigma:sigmaBp(closes),trend15:closes[0]&&closes[15]?1e4*(closes[15]/closes[0]-1):NaN,
      change:c.previous[60]==null?NaN:c.yes-c.previous[60],
      flow:flow[t0]?.[0],priorFlow:flow[t0-60]?.[0]};
    const out=evaluate64(f);
    if(delay===8&&legacy.has(at)){
      const price=s.up?down:up;
      if(price>=.15)out['6.1 MR ≥15¢']={price,side:s.up?'DOWN':'UP',reason:'',leg:'Reversal'};
    }
    for(const [name,v] of Object.entries(out)){
      if(v.reason||!(v.price<=.70))continue;
      groups[name].push({at:at*1000,win:s.t*1000,price:v.price,side:v.side,reason:'eligible',leg:v.leg,
        label:{side:m.up?'UP':'DOWN',finalized:true,settledAt:m.settled*1000}});
    }
  }
  return groups;
}
const grid=costs.map(x=>events(x));
const timing=Object.fromEntries(delays.map(d=>[d,[events(0,d),events(1,d)]]));

// Resample complete opportunity weeks (with replacement) before funding and limits.
function depletion(rows,policy){
  const weeks=Array.from({length:13},()=>[]);
  for(const r of rows)weeks[Math.floor((r.at-start)/W)].push(r);
  let seed=64026,ruin=0;
  for(let k=0;k<1000;k++){
    const out=[];
    for(let i=0;i<13;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const j=Math.floor(13*seed/4294967296),shift=(i-j)*W;
      for(const r of weeks[j])out.push({...r,at:r.at+shift,win:r.win+shift,label:{...r.label,settledAt:r.label.settledAt+shift}});
    }
    if(account(out,start,end,Infinity,LIMIT64,null,{policy}).low<1.01)ruin++;
  }
  return ruin/1000;
}
const policies=['Standard','Drawdown pause'];
const names=[...rules64,'6.1 MR ≥15¢'];
const strategies=[];
for(const rule of names)for(const policy of policies){
  const name=rule+(policy==='Standard'?'':' / '+policy);
  const run=(rows,from=start,limit=LIMIT64)=>account(rows,from,end,later,limit,null,{policy});
  const entries=[];
  const {recent,...a}=account(grid[0][rule],start,end,later,LIMIT64,(r,p)=>entries.push(p),{policy});
  assert.equal(a.pending,0);
  const gains=entries.filter(x=>x>0).sort((x,y)=>y-x);
  const curve=grid.map(g=>{const r=run(g[rule]);return {mean:r.pnl/13,n:r.trades,dd:r.drawdown};});
  const mean=a.pnl/13,margin=2.179*Math.sqrt(sum(a.weekly.map(v=>(v-mean)**2))/156);
  const lags=grid[0][rule].filter(r=>r.leg==='Lag').length;
  strategies.push({name,rule,policy,...a,mean,curve,ci:[mean-margin,mean+margin],
    without:[1,3,5].map(n=>a.pnl-sum(gains.slice(0,n))),
    depletion:[depletion(grid[0][rule],policy),depletion(grid[4][rule],policy)],
    timing:rule.startsWith('6.1')?null:delays.map(d=>({delay:d,base:run(timing[d][0][rule]).pnl/13,stress:run(timing[d][1][rule]).pnl/13})),
    fiveLimit:run(grid[0][rule],start,5).pnl/13,
    late:run(grid[0][rule],start+5*W).pnl/8,lagShare:lags/Math.max(1,grid[0][rule].length),
    target:a.weekly.filter(x=>x>=6).length,losing:a.weekly.filter(x=>x<0).length,zero:a.counts.filter(x=>!x).length});
}
// Walk-forward: before each week from week 6, choose the 6.4 rule (Standard policy) with the best
// +1¢ total over all prior weeks (min 20 settled trades); otherwise skip. No labels at or after the boundary.
const chosen=[],test=[],stressTest=[];
for(let i=5;i<13;i++){
  const cutoff=start+i*W;
  let best=0,choice=null;
  for(const rule of rules64){
    const r=account(grid[4][rule],start,cutoff,cutoff-1,LIMIT64);
    if(r.trades>=20&&r.pnl>best){best=r.pnl;choice=rule;}
  }
  chosen.push(choice||'Skip');
  if(choice){
    const next=r=>r.at>=cutoff&&r.at<cutoff+W;
    test.push(...grid[0][choice].filter(next));stressTest.push(...grid[4][choice].filter(next));
  }
}
const readout=rows=>{const a=account(rows,start+5*W,end,later,LIMIT64);return {mean:a.pnl/8,weekly:a.weekly.slice(5),drawdown:a.drawdown,wins:a.wins,losses:a.losses};};
const walk={chosen,base:readout(test),stress:readout(stressTest)};
const targets={weekly:6,drawdown:6,weeks:10,stress:4};
console.table(strategies.map(a=>({name:a.name,wl:a.wins+'/'+a.losses,wk:a.mean.toFixed(2),c1:a.curve[4].mean.toFixed(2),c2:a.curve[8].mean.toFixed(2),
  dd:a.drawdown.toFixed(2),low:a.low.toFixed(2),lose:a.losing,top5:(a.without[2]/13).toFixed(2),ruin:a.depletion.join('/'),
  t0:a.timing?.[0].base.toFixed(2),t30:a.timing?.[2].base.toFixed(2)})));
console.log('walk',walk.chosen.join(','),walk.base.mean.toFixed(2),walk.stress.mean.toFixed(2),walk.base.drawdown.toFixed(2));
writeFileSync('backtest64.json',JSON.stringify({tier:'chart_proxy',start,end,costs,delays,limit:LIMIT64,targets,walk,strategies},
  (_,v)=>typeof v==='number'?+v.toFixed(6):v,2)+'\n');
