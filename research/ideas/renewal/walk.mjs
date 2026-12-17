import {priceSeries,outcomes,loadBook} from '../../books/archive.mjs';
import {START,SPLIT,END,WEEK,intent,replay,quoteProblem,serialize,signP} from '../../books/ledger.mjs';
import {signal} from './signal.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const px=priceSeries(),labels=outcomes(),rows=[];
for(let t=START;t<END;t+=900){
  const x=signal(t,px,()=>0);
  if(!x)continue;
  const order=intent(loadBook('WXBTC15M',t),300,x.side);
  if(order)rows.push({...order,t,...labels.get(t)});
}
const choices=[0,1,2,3,4,5],policy=[];
function simulate(rule,start,end,full=false,delay=5){
  const input=[];
  for(const r of rows){
    if(r.t<start||r.t>=end)continue;
    const cents=typeof rule==='number'?rule:rule[Math.floor((r.t-SPLIT)/WEEK)];
    assert(choices.includes(cents));
    const q=delay===5?r.five:r.ten,limit=r.q.ask-cents/100;
    if(quoteProblem(q)||q.ask>limit+1e-12)continue;
    input.push(full?{...r,[delay===5?'five':'ten']:{...q,ask:limit}}:r);
  }
  return replay(input,start,end,{delay});
}
for(let t=SPLIT;t<END;t+=WEEK){
  const cutoff=t-WEEK;
  assert(!rows.some(r=>r.t<cutoff&&r.settled>=t));
  const ranks=choices.map(c=>{
    const x=simulate(c,START,cutoff,true);
    return {c,n:x.trades,value:x.net-.5*x.drawdown};
  }).filter(x=>x.n>=30).sort((a,b)=>b.value-a.value);
  policy.push(ranks[0].c);
}
const out={policy,tests:{}};
for(const rule of [...choices,policy]){
  const fixed=typeof rule==='number',key=fixed?rule:'adaptive';
  const base=simulate(rule,SPLIT,END),full=simulate(rule,SPLIT,END,true),slow=simulate(rule,SPLIT,END,false,10);
  const all=fixed?simulate(rule,START,END):null;
  const allFull=fixed?simulate(rule,START,END,true):null;
  const delta=out.tests[1]?base.weekly.map((x,i)=>x-out.tests[1].base.weekly[i]):null;
  out.tests[key]={base,full,slow,all,allFull,pairedP:delta&&signP(delta)};
  console.log(key,base.trades,...[base.mean,full.mean,slow.mean,base.drawdown,all?.mean,allFull?.mean,all?.drawdown].map(v=>v?.toFixed(3)));
}
assert.equal(out.tests[0].all.net,22.695202);
console.log(policy);
writeFileSync('research/ideas/renewal/walk.json',serialize(out));
