import {START,END,replay,quoteProblem,serialize,sum} from '../../books/ledger.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
export function compare(groups,file){
const names=Object.keys(groups).filter(k=>k!=='primary');
function score(input,mode){
  const rows=[];
  for(const r of input){
    const q=mode==='slow'?r.slow:r.ten;
    if(quoteProblem(q)||q.ask+(r.cut??.04)>r.q.ask+1e-12)continue;
    rows.push({...r,ten:mode==='full'?{...q,ask:r.q.ask-(r.cut??.04)}:q});
  }
  const log=[],x=replay(rows.sort((a,b)=>a.t-b.t),START,END,{delay:10,log});
  return {x,log};
}
const results={},modes=['base','full','slow'],primary=Object.fromEntries(modes.map(m=>[m,score(groups.primary,m)]));
assert.equal(primary.base.x.trades,47);
assert(Math.abs(primary.base.x.net-36.18652)<1e-7);
for(const name of names){
  const a=results[name]={};
  for(const m of modes){
    const {x,log}=score([...groups.primary,...groups[name]],m),ref=primary[m];
    const ids=new Set(ref.log.map(r=>r.t)),added=log.filter(r=>!ids.has(r.t));
    const delta=x.weekly.map((v,i)=>v-ref.x.weekly[i]);
    const gain=sum(delta);
    a[m]={x,delta,gain,count:added.length,missed:ids.size-log.length+added.length,
      first:sum(delta.slice(0,13)),later:sum(delta.slice(13)),idle:sum(delta.filter((_,i)=>!ref.x.counts[i])),
      ex2:gain-sum(added.map(r=>r.profit).filter(p=>p>0).sort((a,b)=>b-a).slice(0,2))};
  }
  a.alone=score(groups[name],'base').x;
  const b=a.base;
  a.screen=b.count>=20&&Math.min(b.first,b.later,b.ex2,a.full.gain,a.slow.gain)>0&&modes.every(m=>!a[m].missed&&!a[m].x.blocks.funding);
  console.log(name,b.count,...[b.first,b.later,b.idle,b.x.mean,b.x.drawdown,a.full.gain,a.slow.gain,b.ex2].map(v=>v.toFixed(2)),a.screen);
}
const stats=Object.values(results);
for(const a of stats)a.adjusted=0;
for(let mask=0;mask<8192;mask++){
  const best=Math.max(...stats.map(({base:b})=>sum(b.delta.map((v,i)=>mask&(1<<(i>>1))?v:-v))));
  for(const a of stats)if(best>=a.base.gain-1e-9)a.adjusted+=1/8192;
}
writeFileSync(file,serialize(results));
}
