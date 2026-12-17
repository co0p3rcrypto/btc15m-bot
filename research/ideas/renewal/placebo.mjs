import {priceSeries,outcomes,loadBook} from '../../books/archive.mjs';
import {START,END,intent,replay,quoteProblem,serialize} from '../../books/ledger.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const px=priceSeries(),labels=outcomes(),groups={};
for(let t=START;t<END;t+=900){
  let opening=0;
  for(let s=-60;s<0;s++)opening+=px(t+s)/60;
  let side=0,changes=0,last=-1;
  for(let s=1;s<=300;s++){
    const move=Math.log(px(t+s)/opening);
    const next=move>.00015?1:move<-.00015?-1:0;
    if(next&&next!==side){if(side)changes++;side=next;last=s;}
  }
  if(!side)continue;
  const key=(changes>=3?'many':'few')+(last>=270?'Recent':'Old');
  const g=groups[key]??={signals:0,orders:[]};
  g.signals++;
  const b=loadBook('WXBTC15M',t,300,16);
  const q=b[0]?.[side>0?'no':'yes'],trigger=b[5]?.[side>0?'no':'yes'],fill=b[15]?.[side>0?'no':'yes'];
  if(quoteProblem(q)||quoteProblem(trigger)||quoteProblem(fill)||Math.max(trigger.ask,fill.ask)+.04>q.ask+1e-12)continue;
  g.orders.push({t,s:305,side:side>0?'no':'yes',q,ten:fill,...labels.get(t)});
}
const out={};
for(const [name,g] of Object.entries(groups)){
  const base=replay(g.orders,START,END,{delay:10});
  const full=replay(g.orders.map(r=>({...r,ten:{...r.ten,ask:r.q.ask-.04}})),START,END,{delay:10});
  out[name]={signals:g.signals,eligible:g.orders.length,base,full};
  console.log(name,g.signals,g.orders.length,base.trades,base.mean,base.net/base.trades,base.blocks,full.mean);
}
assert.equal(out.manyRecent.base.trades,47);
assert(Math.abs(out.manyRecent.base.net-36.18652)<1e-7);
writeFileSync('research/ideas/renewal/placebo.json',serialize(out));
