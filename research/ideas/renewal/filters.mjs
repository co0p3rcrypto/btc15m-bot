import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {priceSeries,outcomes,loadBook,readData,indexed} from '../../books/archive.mjs';
import {START,SPLIT,END,WEEK,intent,replay,worst,quoteProblem,median,serialize,sum,signP} from '../../books/ledger.mjs';
import {signal} from './signal.mjs';
const pmStart=1786350600,px=priceSeries(),labels=outcomes(),rows=[];
const buf=readFileSync('research/data/btc1s-flow.f32');
const flow=new Float32Array(buf.buffer,buf.byteOffset,buf.length/4);
function add(t,x,book,l,pm){
  const order=intent(book,300,x.side);
  if(!order)return;
  const prices=pm&&pm.t===t&&Math.abs(pm.opening-l.open)<=.01?
    pm.prices.filter(([s,p])=>s>=261&&s<=290&&p>0&&p<1).map(([,p])=>p):[];
  const p=median(prices);
  rows.push({...order,...x,t,up:l.up,settled:l.settled,covered:prices.length>=3,
    external:prices.length>=3&&(x.side==='yes'?p:1-p)>1.01*worst(order.q.ask),
    book,quotes:book.slice(300,311).map(b=>b?.[x.side])});
}
for(let t=START;t<END;t+=900){
  const x=signal(t,px,s=>flow[s-1780272000]);
  if(x)add(t,x,loadBook('WXBTC15M',t),labels.get(t),t>=pmStart?readData('pm-twap/'+t+'.json'):null);
}
const fresh=readData('renewal-intraday.json');
for(let t=fresh.start;t<fresh.end;t+=900){
  const x=signal(t,s=>fresh.bars[s-fresh.start+60][0],s=>fresh.bars[s-fresh.start+60][1]);
  if(!x)continue;
  const l=fresh.markets[t],book=new Array(300).concat(indexed(l.book,t+300,11));
  add(t,x,book,l,null);
}
function waitOrder(r,penny){
  let streak=0;
  for(let s=301;s<=330;s++){
    const q=r.book[s]?.[r.side];
    streak=!quoteProblem(q)&&q.ask+penny<=r.q.ask+1e-12?streak+1:0;
    if(streak===3)return {...r,...intent(r.book,s,r.side),quotes:r.book.slice(s,s+11).map(b=>b?.[r.side])};
  }
  return null;
}
const rules={strict:()=>true,reversal:r=>r.reversal,flow:r=>r.flow,improve:()=>true,persistent:()=>true,
  inside:r=>r.inside,cheap:r=>worst(r.q.ask)<=.45,tight:r=>r.q.ask-r.q.bid<=.05,reduced:()=>true,
  paired:()=>true,rangeStable:r=>r.inside,rangePaired:r=>r.inside,wait:()=>true,waitPenny:()=>true,covered:r=>r.covered,external:r=>r.external,both:r=>r.external&&r.flow};
function test(name,start,end){
  let selected=rows.filter(r=>r.t>=start&&r.t<end&&rules[name](r));
  if(name.startsWith('wait'))selected=selected.map(r=>waitOrder(r,name==='wait'?0:.01)).filter(Boolean);
  const cap=r=>worst(r.q.ask)-(['improve','paired','rangePaired'].includes(name)?.01/.97:0);
  function run(delay,extra,log){
    return replay(selected,start,end,{delay,extra,log,limit:name==='reduced'?2.5:5,exclude:r=>{
      for(let j=delay-(['persistent','paired','rangeStable','rangePaired'].includes(name)?2:0);j<=delay;j++){
        const q=r.quotes[j];
        if(quoteProblem(q,extra)||worst(q.ask,extra)>cap(r)+1e-12)return true;
      }
      return false;
    }});
  }
  const log=[],base=run(5,0,log),stress=run(5,.01),slow=run(10,0);
  const byTime=new Map(selected.map(r=>[r.t,r]));
  function fixed(price){
    return sum(log.map(x=>(x.win?Math.floor(1e6/price(byTime.get(x.t))):0)-1010000))/1e6;
  }
  assert(Math.abs(fixed(r=>worst(r.five.ask))-base.net)<1e-8);
  return {base,stress,slow,capNet:fixed(cap),fixedCentNet:fixed(r=>worst(r.five.ask,.01))};
}
const output={};
for(const name of Object.keys(rules)){
  const pm=['covered','external','both'].includes(name);
  const start=pm?pmStart:START,split=pm?pmStart+9*WEEK:SPLIT;
  const a=test(name,start,split),b=test(name,split,END),all=test(name,start,END);
  const paired=output[pm?'covered':'strict']?.later.base.weekly;
  const delta=paired?b.base.weekly.map((v,i)=>v-paired[i]):null;
  const checkpoint=pm?null:test(name,fresh.start,fresh.start+WEEK).base;
  output[name]={start,split,design:a,later:b,all,pairedLaterP:delta?signP(delta):null,
    intraday:checkpoint&&{trades:checkpoint.trades,net:checkpoint.net}};
  console.log(name,all.base.trades,...[a.base.mean,b.base.mean,all.base.mean,all.fixedCentNet*WEEK/(END-start),all.capNet*WEEK/(END-start),all.slow.mean,all.base.drawdown,all.base.ex5,output[name].pairedLaterP].map(v=>v?.toFixed(3)));
}
assert.equal(output.strict.all.base.trades,209);
assert.equal(output.strict.all.base.net,22.695202);
writeFileSync('research/ideas/renewal/filters.json',serialize(output));
