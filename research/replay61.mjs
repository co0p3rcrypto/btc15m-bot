// Run from repository root after python3 research/flow.py. No execution API access.
import fs from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {rules,names,account,priceReason} from '../p61.mjs';
const root=resolve(process.argv[2]||'../Spotter-T3/research');
const {windows,inputs}=await import(pathToFileURL(resolve(root,'audit/rows.mjs')));
const {start,end,contracts,candidates}=inputs;
assert.equal(contracts.length,8736);
assert.equal(end-start,13*604800);
const byTime=new Map(contracts.map(c=>[c.t,c]));
const csv=fs.readFileSync(resolve(root,'world-calls.csv'),'utf8').trim().split(/\r?\n/).map(s=>s.split(',')).filter(r=>r[0]==='T0');
const calls=new Map(csv.map(r=>[r[1],r]));
const flow=JSON.parse(fs.readFileSync('data/flow/minutes.json'));
const rows=Object.fromEntries([...names,'All Turbo','Spotter edge','5A edge','5B lag3'].map(n=>[n,[]]));
const signals=new Map(candidates.map(s=>[s.t+'/'+s.minute,s]));
let priced=0;
for(const w of windows(8)){
  const m=byTime.get(w.t);
  for(const o of w.gated){
    if(!o.priced||!(o.mid>0&&o.mid<1)||o.left<5)continue;
    const s=signals.get(w.t+'/'+o.minute),t=w.t+o.minute*60;
    assert.equal(s.charts[8].ts,o.at-1);
    assert.equal(m.ticker,o.ticker);assert.equal(m.up,s.actualUp);
    assert.ok(m.settled>=w.t+900);
    const [delta,open,close]=flow[t]; // strictly completed minute
    const sign=s.up?1:-1;
    const flags=rules({move:o.btc60,change:o.w60,flow:sign*delta,confirm:sign*(close-open)>0&&o.distBps>0});
    const p=Math.min(.94,Math.max(.06,(s.up?Math.round(s.confidence*100):100-Math.round((1-s.confidence)*100))/100));
    const add=(name,prob=p)=>{
      const reverse=name==='Mean reversion';
      const price=((reverse?1-o.mid:o.mid)+.01)/.97;
      rows[name].push({win:w.t*1000,at:o.at*1000,side:reverse?(s.up?'DOWN':'UP'):o.side,price,prob,
        reason:priceReason(name,price,prob),label:{side:m.up?'UP':'DOWN',finalized:true,settledAt:m.settled*1000}});
    };
    priced++;
    for(const name of names)if(flags[name])add(name);
    if(o===w.consumed){
      const r=calls.get(o.ticker);
      assert.equal(Date.parse(r[2]),o.at*1000);assert.equal(+r[11],p);
      add('All Turbo');add('Spotter edge');
      if(r[13])add('5A edge',+r[13]);
      if(flags['Market lag'])add('5B lag3');
    }
  }
}
assert.equal(rows['All Turbo'].length,622);
assert.equal(rows['5A edge'].length,522);
const asOf=Math.max(...contracts.map(m=>m.settled))*1000;
const strategies=Object.entries(rows).map(([name,events])=>{
  const {recent,...a}=account(events,start*1000,end*1000,asOf);
  assert.equal(a.pending,0);assert.equal(a.weekly.length,13);
  const mean=a.pnl/13;
  const margin=2.179*Math.sqrt(a.weekly.reduce((sum,v)=>sum+(v-mean)**2,0)/12/13);
  const stressed=events.map(r=>{
    const price=r.price+.01/.97;
    return {...r,price,reason:priceReason(name,price,r.prob)};
  });
  const stress=account(stressed,start*1000,end*1000,asOf);
  return {name,...a,stress:stress.pnl/13,stressN:stress.trades,mean,ci:[mean-margin,mean+margin],zero:a.counts.filter(n=>n===0).length,
    losing:a.weekly.filter(v=>v<0).length,target:a.weekly.filter(v=>v>=6).length};
});
const report={tier:'chart_proxy',start:start*1000,end:end*1000,priced,contracts:contracts.length,strategies};
console.table(strategies.map(({name,trades,wins,pnl,mean,drawdown,zero,losing,target})=>({name,trades,wins,pnl,mean,drawdown,zero,losing,target})));
fs.writeFileSync('backtest61.json',JSON.stringify(report,(_,v)=>typeof v==='number'?+v.toFixed(6):v,2)+'\n');
