import {priceSeries,outcomes,loadBook} from '../../books/archive.mjs';
import {START,SPLIT,END,WEEK,intent,replay,quoteProblem,serialize,sum} from '../../books/ledger.mjs';
import {signal} from './signal.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';


const px=priceSeries(),labels=outcomes(),rows=[];
for(let t=START;t<END;t+=900){
  const x=signal(t,px,()=>0);
  if(!x)continue;
  const b=loadBook('WXBTC15M',t),o=intent(b,300,x.side);
  if(o)rows.push({...o,t,...labels.get(t),after:b.slice(305,321).map(v=>v?.[x.side])});
}
const eligible=(r,q)=>!quoteProblem(q)&&q.ask+.04<=r.q.ask+1e-12;
const triggers=rows.filter(r=>eligible(r,r.five));
assert.equal(triggers.length,67);
const out={};
for(const continuous of [false,true])for(const adverse of [false,true]){
  let seed=17428;
  const rand=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
  const values=[],caps=[],dds=[];
  for(let i=0;i<2000;i++){
    const input=[];
    for(const r of triggers){
      const lag=8+Math.floor(rand()*5),u=rand(),q=r.after[lag];
      if(!eligible(r,q)||u<(adverse&&r.up===(r.side==='yes')?.2:.1))continue;
      if(continuous&&!Array.from({length:lag+1},(_,j)=>eligible(r,r.after[j])).every(Boolean))continue;
      input.push({...r,five:q});
    }
    const a=replay(input,START,END),b=replay(input.map(r=>({...r,five:{...r.five,ask:r.q.ask-.04}})),START,END);
    values.push(a.mean);caps.push(b.mean);dds.push(a.drawdown);
  }
  function stats(x){
    x.sort((a,b)=>a-b);
    return {p05:x[99],median:x[999],p95:x[1899],negative:x.filter(v=>v<0).length};
  }
  out[[continuous,adverse].join('/')]= {weekly:stats(values),cap:stats(caps),drawdown:stats(dds)};
}
writeFileSync('research/ideas/renewal/challenge.json',serialize(out));
console.log(out);
