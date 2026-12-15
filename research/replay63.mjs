import {resolve} from 'node:path';
import {writeFileSync,readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {account} from '../p61.mjs';
import {engines,evaluate63,policies} from '../p63.mjs';
const root=resolve(process.argv[2]||'../Spotter-T3/research');
const {inputs,windows}=await import(pathToFileURL(resolve(root,'audit/rows.mjs')));
const flow=JSON.parse(readFileSync('data/flow/minutes.json'));
const start=inputs.start*1000,end=inputs.end*1000,W=604800000;
assert.equal(end-start,13*W);
const contracts=new Map(inputs.contracts.map(m=>[m.t,m]));
const later=Math.max(...inputs.contracts.map(m=>m.settled))*1000;
const legacy=new Set(windows(8).flatMap(w=>w.gated.filter(o=>o.btc60>0&&o.w60>0).map(o=>o.at)));
const costs=[0,.25,.5,.75,1,1.25,1.5,1.75,2];
const grid=costs.map(extra=>{
  const groups=Object.fromEntries([...engines,'6.1 MR'].map(k=>[k,[]]));
  for(const s of inputs.candidates){
    const c=s.charts[8],t=s.t+s.minute*60,at=t+8,m=contracts.get(s.t);
    if(!c||!(c.yes>0&&c.yes<1)||s.t+900-at<300)continue;
    assert.equal(c.ts,at-1);assert.equal(s.ticker,m.ticker);
    const cost=mid=>(mid+.01+extra/100)/.97;
    const up=cost(c.yes),down=cost(1-c.yes);
    const flags=evaluate63({up,down,move:1e4*(s.spot/s.spot60-1),flow:flow[t][0],
      change:c.previous[60]==null?NaN:c.yes-c.previous[60]});
    if(legacy.has(at))flags['6.1 MR']={price:s.up?down:up,side:s.up?'DOWN':'UP'};
    for(const [name,f] of Object.entries(flags)){
      if(f.reason||f.price>.70)continue;
      groups[name].push({at:at*1000,win:s.t*1000,price:f.price,side:f.side,reason:'eligible',
        label:{side:m.up?'UP':'DOWN',finalized:true,settledAt:m.settled*1000}});
    }
  }
  return groups;
});
const strategies=[];
for(const engine of [...engines,'6.1 MR']){
  for(const policy of engine==='Mix'||engine==='6.1 MR'?policies:['Standard']){
    const run=(i,unlimited=false,from=start)=>account(grid[i][engine],from,end,later,5,null,{policy,unlimited});
    const {recent,...a}=run(0);
    const curve=grid.map((_,i)=>{
      const r=run(i),un=run(i,true);
      assert.equal(r.pending,0);
      return {mean:r.pnl/13,n:r.trades,unlimited:un.pnl/13,unlimitedN:un.trades,missed:r.blocks.funding};
    });
    const name=engine+(policy==='Standard'?'':' / '+policy);
    const mean=a.pnl/13,margin=2.179*Math.sqrt(a.weekly.reduce((s,v)=>s+(v-mean)**2,0)/156);
    strategies.push({name,...a,curve,mean,ci:[mean-margin,mean+margin],late:run(0,false,start+5*W).pnl/8,
      target:a.weekly.filter(x=>x>=6).length,zero:a.counts.filter(x=>!x).length,losing:a.weekly.filter(x=>x<0).length});
  }
}
const control=strategies.find(x=>x.name==='6.1 MR');
assert.equal(control.pnl,62.933596);
assert.equal(control.curve[2].n,196);
console.table(strategies.map(a=>[a.name,a.wins,a.losses,a.mean.toFixed(2),a.curve[4].mean.toFixed(2),a.curve[4].unlimited.toFixed(2),a.drawdown.toFixed(2)]));
writeFileSync('backtest63.json',JSON.stringify({tier:'chart_proxy',start,end,costs,strategies},(_,v)=>typeof v==='number'?+v.toFixed(6):v,2)+'\n');
