// Chronological screen. No final-half score can enter the ranking.
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {openPanel} from '../printstudy/cache.mjs';
import {first,makeBase} from '../printstudy/benchmark.mjs';
import {adjust,costs} from '../printstudy/costs.mjs';
import {jointSign} from '../printstudy/evaluate.mjs';
import {START,SPLIT,END,WEEK,signP,serialize,sum} from '../../books/ledger.mjs';
import {outcomes,priceSeries} from '../../books/archive.mjs';
import {account,attach} from '../hourbridge/ledger.mjs';
import {build,readFeatures} from './signals.mjs';
import assert from 'node:assert/strict';

const modes={base:{},stress:{extra:.01},slow:{delay:5},cap:{cap:true},hard:{extra:.02,delay:5}};
export function screen(x,min=25){
 return x.trades>=min&&x.drawdown<=5&&x.ex5>0&&!x.funds&&Math.min(x.mean,x.stress,x.slow,x.cap)>0;
}
export function study(rows,lo,hi){
 // The training data can include only realized payoffs known at the decision boundary.
 const kept=hi===SPLIT?rows.filter(r=>r.t<hi&&r.settled<=hi):rows;
 const paths=Object.fromEntries(Object.entries(modes).map(([k,opts])=>[k,account(kept,lo,hi,opts)]));
 const {base,stress,slow,cap,hard}=paths;
 return {...base,stress:stress.mean,slow:slow.mean,cap:cap.mean,hard:hard.mean,
  funds:Math.max(...Object.values(paths).map(x=>x.rejected.funds)),
  stressSignP:signP(stress.weekly),stressWeekly:stress.weekly};
}
function compare(orders,baseline,lo,hi){
 const diffs={};
 for(const [k,opt] of Object.entries(modes)){
  const before=account(baseline,lo,hi,opt),after=account(orders,lo,hi,opt);
  const delta=after.weekly.map((val,i)=>val-before.weekly[i]);
  diffs[k]={before:before.mean,after:after.mean,delta,sum:sum(delta),exBest:sum(delta)-Math.max(...delta),
   idleAdded:sum(delta.filter((v,i)=>before.counts[i]===0)),lossAdded:sum(delta.filter((v,i)=>before.weekly[i]<0)),
   trades:after.trades,wins:after.wins,dd:after.drawdown,funds:after.rejected.funds,zero:after.zero,losing:after.losing};
 }
 return diffs;
}
export function interaction(panel,labels,baseline,rows){
 const combined=first(baseline,rows),both=new Set(baseline.map(o=>o.t));
 const data={overlap:rows.filter(o=>both.has(o.t)).length,newIntents:rows.length,
  train:compare(combined.filter(r=>r.settled<=SPLIT),baseline.filter(r=>r.settled<=SPLIT),START,SPLIT),
  test:compare(combined,baseline,SPLIT,END),full:compare(combined,baseline,START,END),premiums:{}};
 for(const [offset,level] of [[0,'mid'],[5,'tail']]){
  const models=costs(panel,offset);
  const price=list=>adjust(panel,labels,list,models,level,true,5,4,26);
  data.premiums[level]={before:price(baseline),after:price(combined)};
 }
 return data;
}
export function evaluate(panel,raw,{min=25,history=outcomes()}={}){
 const prepare=rows=>attach(rows,panel.book,history);
 const groups=Object.entries(raw).map(([key,items])=>({key,orders:prepare(items)}));
 const tests=groups.map(({key,orders})=>({key,intents:orders.length,design:study(orders,START,SPLIT)}));
 const qualified=tests.filter(x=>screen(x.design,min)).sort((a,b)=>
  Math.min(b.design.stress,b.design.slow)-Math.min(a.design.stress,a.design.slow)||a.key.localeCompare(b.key));
 const selected=qualified.at(0)?.key??null;
 for(const [i,{orders}] of groups.entries()){
  tests[i].later=study(orders,SPLIT,END);
  tests[i].full=study(orders,START,END);
 }
 const stat=jointSign(tests.map(x=>x.full.weekly));
 const best=tests.toSorted((a,b)=>b.full.mean-a.full.mean)[0];
 const baseline=prepare(makeBase(panel).all);
 const diag={};
 for(const key of new Set([selected,best.key])){
  if(key===null)continue;
  diag[key]=interaction(panel,history,baseline,groups.find(x=>x.key===key).orders);
 }
 const hold=qualified[0]?.later;
 const standalone=!!(hold&&screen(hold,min)&&hold.hard>0&&hold.stressSignP<=.05);
 const incremental=!!selected&&[diag[selected].train,diag[selected].test].every(
  d=>d.base.sum>0&&d.slow.sum>0&&!d.base.funds&&!d.slow.funds);
 return {hypotheses:groups.length,designPassing:qualified.length,selected,best:best.key,
  standalone,incremental,pass:standalone&&incremental,stat,diag,tests};
}
export function print(r){
 const {hypotheses,designPassing,selected,best,pass,stat}=r;
 console.log({hypotheses,designPassing,selected,best,pass,stat});
 for(const x of r.tests.toSorted((a,b)=>b.full.mean-a.full.mean).slice(0,6))
  console.log(x.key,x.full.trades,x.full.wins,...[x.design.mean,x.later.mean,x.full.mean,x.full.slow,x.full.hard,x.full.drawdown,x.full.ex5].map(v=>v.toFixed(4)));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 assert.equal(START+13*WEEK,SPLIT);
 const panel=openPanel(),{groups,coverage}=build(panel.book,priceSeries(),readFeatures());
 assert.equal(Object.keys(groups).length,96);
 const result=evaluate(panel,groups);
 print(result);
 writeFileSync(new URL('./results.json',import.meta.url),serialize({coverage,...result}));
}
