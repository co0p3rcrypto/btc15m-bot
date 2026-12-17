import {priceSeries,outcomes,loadBook} from '../../books/archive.mjs';
import {START,SPLIT,END,intent,quoteProblem,replay,worst,serialize,sum} from '../../books/ledger.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const px=priceSeries(),labels=outcomes(),groups=new Map([-15,-10,-5,-1,0,1,5,10,15].map(d=>[300+d,[]]));
for(let t=START;t<END;t+=900){
  let opening=0;
  for(let s=-60;s<0;s++)opening+=px(t+s)/60;
  let side=0,changes=0,last=-1,book;
  for(let s=1;s<=315;s++){
    const r=Math.log(px(t+s)/opening);
    if(!Number.isFinite(r))throw Error('Bad BTC price');
    const next=r>.00015?1:r<-.00015?-1:0;
    if(next&&next!==side){if(side)changes++;side=next;last=s;}
    if(!groups.has(s)||changes<3||last<s-30)continue;
    book??=loadBook('WXBTC15M',t);
    const order=intent(book,s,side>0?'no':'yes');
    if(order)groups.get(s).push({...order,t,...labels.get(t),quotes:book.slice(s,s+21).map(b=>b?.[order.side])});
  }
}
const results={};
function test(s,delay,penny){
  assert(s+1+delay<=600);
  const rows=groups.get(s).map(r=>({...r,five:r.quotes[delay]}));
  const cap=r=>worst(r.q.ask)-penny/.97;
  const log=[],base=replay(rows,START,END,{log,exclude:r=>worst(r.five.ask)>cap(r)+1e-12});
  const byTime=new Map(rows.map(r=>[r.t,r]));
  const full=sum(log.map(x=>(x.win?Math.floor(1e6/cap(byTime.get(x.t))):0)-1010000))/26e6;
  const result={trades:base.trades,design:sum(base.weekly.slice(0,13))/13,later:sum(base.weekly.slice(13))/13,mean:base.mean,full,drawdown:base.drawdown,blocks:base.blocks};
  results[[s,delay,penny].join('/')]=result;
}
for(const penny of [0,.01,.02,.03,.04,.05]){
  for(const s of groups.keys())test(s,5,penny);
  for(let delay=1;delay<=20;delay++)test(300,delay,penny);
}
assert.equal(results['300/5/0'].trades,209);
assert(Math.abs(results['300/10/0'].mean-1.17)<.001);
writeFileSync('research/ideas/renewal/jitter.json',serialize(results));
const paths={};
const jitter=[295,299,300,301,305];
const universe=new Map();
for(const s of jitter)for(const r of groups.get(s)){
  if(!universe.has(r.t))universe.set(r.t,new Map());
  universe.get(r.t).set(s,r);
}
const sorted=[...universe].sort(([a],[b])=>a-b);
for(const vary of [false,true])for(const adverse of [false,true]){
  let state=20261217;
  function uniform(){state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;}
  const runs={};
  for(let i=0;i<1000;i++){
    const rows=[];
    for(const [,market] of sorted){
      const s=jitter[Math.floor(uniform()*5)],delay=5+Math.floor(6*uniform()),u=uniform();
      const r=market.get(vary?s:300);
      if(!r||u<(adverse&&((r.side==='yes')===r.up)?.2:.1))continue;
      const five=r.quotes[delay];
      if(!five)continue;
      rows.push({...r,five});
    }
    for(const penny of [0,.01,.02,.03,.04,.05]){
      const eligible=rows.filter(r=>r.five.ask+penny<=r.q.ask+1e-12);
      for(const full of [false,true]){
        const key=[penny,full].join('/');
        const input=full?eligible.filter(r=>!quoteProblem(r.five)).map(r=>({...r,five:{...r.five,ask:r.q.ask-penny}})):eligible;
        const result=replay(input,START,END);
        (runs[key]??=[]).push([result.mean,result.drawdown,result.blocks.funding>0]);
      }
    }
  }
  for(const [key,a] of Object.entries(runs)){
    const means=a.map(r=>r[0]).sort((a,b)=>a-b),dd=a.map(r=>r[1]).sort((a,b)=>a-b);
    paths[[vary,adverse,key].join('/')]={p05:means[49],median:means[499],p95:means[949],dd95:dd[949],blocked:a.filter(r=>r[2]).length};
  }
}
writeFileSync('research/ideas/renewal/paths.json',serialize(paths));
