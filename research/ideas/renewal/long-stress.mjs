import {readData} from '../../books/archive.mjs';
import {WEEK,serialize,sum} from '../../books/ledger.mjs';
import {score} from './long.mjs';
import x from './extended.json' with {type:'json'};
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const rows=[...readData('long-orders.json').baseline,...x.details].sort((a,b)=>a.t-b.t);
for(const r of rows){
  assert.equal(r.q.ts,r.t+300);
  assert.equal(r.ten.ts,r.t+315);
  assert(r.ten.ask<=r.limit+1e-12&&r.settled>=r.t+960);
}
const run=(a,cap)=>score(a,x.start,x.start+27*WEEK,cap);
const out={};
for(const cap of [false,true]){
  const {result,log}=run(rows,cap);
  assert(Math.abs(result.net-(cap?x.full:x.base).net)<1e-6);
  const top=log.toSorted((a,b)=>b.profit-a.profit);
  const record=out[cap?'limit':'base']={ex5:(result.net-sum(top.slice(0,5).map(r=>r.profit)))/x.weeks};
  let seed=1729;
  const rand=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
  for(const [name,win,loss] of [['random',.1,.1],['adverse',.2,.1],['severe',.35,.1]]){
    const means=[],drawdowns=[];
    for(let i=0;i<2000;i++){
      const a=rows.filter(r=>rand()>=((r.side==='yes')===r.up?win:loss));
      const z=run(a,cap).result;
      means.push(z.net/x.weeks);drawdowns.push(z.drawdown);
    }
    means.sort((a,b)=>a-b);drawdowns.sort((a,b)=>a-b);
    record[name]={p05:means[99],median:means[999],p95:means[1899],dd95:drawdowns[1899],negative:means.filter(m=>m<0).length};
  }
}
console.log(out);
writeFileSync('research/ideas/renewal/long-stress.json',serialize(out));
