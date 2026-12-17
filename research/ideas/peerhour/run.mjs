import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {readData} from '../../books/archive.mjs';
import {WEEK,signP} from '../../books/ledger.mjs';
import {limitOrder} from '../printstudy/benchmark.mjs';
import {account} from '../hourbridge/ledger.mjs';
import {inputs} from '../eventclock/check.mjs';
const start=1785744000,cut=start+9*WEEK,end=cut+10*WEEK;
const single=process.argv.includes('--single');
const rows=single?readData('singlehour.json'):readData('peerhour.json').filter(({group:g})=>['prev','now'].every(k=>
 g.every(x=>x[k].slot===g[0][k].slot&&x[k].spread>=0&&x[k].spread<=.08)));
console.log('eligible panels',rows.length);
function pick(g,rule){
 const moves=g.map(x=>x.now.mid-x.prev.mid);
 let best;
 for(const [i,x] of g.entries()){
  if(x.now.mid<.30||x.now.mid>.70)continue;
  const m=moves[i],a=Math.abs(m),peers=moves.filter((_,k)=>k!==i);
  const dir=rule==='catch'?Math.sign(peers[0]):Math.sign(m);
  const ok={
   catch:dir*m<=0&&peers.every(v=>v*dir>=.03),
   solo:a>=.10&&peers.filter(v=>Math.abs(v)<.03).length>=2,
   herd:a>=.03&&peers.filter(v=>v*dir>=.03).length>=2,
   tighten:a>=.06&&x.prev.spread-x.now.spread>=.02
  }[rule];
  if(ok&&(!best||a>best.a))best={x,a,dir};
 }
 return best;
}
const stresses=[{delay:3},{delay:5},{delay:3,cap:true},{delay:3,pricing:({o,fill})=>
 fill.ask+.01<=o.limit+1e-12?(fill.ask+.005)/.97+.01:NaN}];
function score(list,lo,hi){
 const runs=stresses.map(opts=>account(list,lo,hi,opts)),base=runs[0];
 const means=runs.map(r=>r.mean),floor=Math.min(...means);
 return {means,floor,pass:floor>0&&base.trades>=15&&base.ex5>0&&base.drawdown<=5,p:signP(base.weekly),base};
}
const trials=[],orders=new Map();
function narrowest(group,rule,min){
 let best;
 for(const x of group){
  const m=x.now.mid-x.prev.mid;
  if(x.now.mid<.30||x.now.mid>.70||x.now.spread<0||x.now.spread>.05||
     x.prev.spread<0||x.prev.spread>.10||Math.abs(m)<min)continue;
  const crossed=(x.now.mid-.5)*(x.prev.mid-.5)<=0;
  const inward=m*(x.prev.mid-.5)<0;
  if(({cross:crossed,return:!crossed&&inward,away:!crossed&&!inward,
       compress:x.prev.spread-x.now.spread>=.01})[rule]&&
       (!best||best.x.now.spread>x.now.spread))best={x,dir:Math.sign(m)};
 }
 return best;
}
const rules=single?['cross','return','away','compress']:['catch','solo','herd','tighten'];
for(const key of single?[.04,.10]:[2880,3060,3240])for(const rule of rules)
for(const sign of [1,-1])for(const discount of [0,.02]){
 const kind=[key,rule,sign,discount].join('/'),list=[];
 let previous;
 for(const r of rows){
  const j=r.j;
  if(previous===r.t||(!single&&j!==key))continue;
  const picked=single?narrowest(r.group,rule,key):pick(r.group,rule);
  if(!picked)continue;
  previous=r.t;
  const {x,dir}=picked,side=dir*sign>0?'yes':'no';
  const o=limitOrder(r.t,j,kind,side,x.now,x.check,discount);
  if(!o)continue;
  assert.equal(typeof x.up,'boolean');
  list.push({...o,series:x.series,seconds:3600,settled:r.t+4500,up:x.up,
   get:s=>s===j+13?x.fast?.[side]:s===j+15?x.slow?.[side]:undefined});
 }
 orders.set(kind,list);
 trials.push({kind,...score(list.filter(o=>o.settled<=cut),start,cut)});
}
trials.sort((a,b)=>b.floor-a.floor);
const chosen=trials.find(r=>r.pass);
const output={panels:rows.length,trials};
console.log('design passes',trials.filter(x=>x.pass).length);
for(const q of trials.slice(0,4))console.log(q.kind,q.base.trades,q.means,q.base.ex5);
if(chosen){
 const {base,orders:sol}=inputs(),control=[...base,...sol],extra=orders.get(chosen.kind);
 const later=score(extra,cut,end),before=score(control,cut,end),after=score([...control,...extra],cut,end);
 const increment=after.means.map((v,i)=>v-before.means[i]);
 output.test={kind:chosen.kind,later,before,after,increment,pass:later.pass&&later.p<=.05&&increment.every(v=>v>0)};
 console.log(chosen.kind,later.base.trades,later.means,later.p,increment,output.test.pass);
}
writeFileSync(new URL(single?'single.json':'results.json',import.meta.url),JSON.stringify(output,null,2)+'\n');
