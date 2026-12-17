import {START,WEEK,sum,signP} from '../../books/ledger.mjs';
import {outcomes} from '../../books/archive.mjs';
import {compact,first,makeRunner} from './benchmark.mjs';
import assert from 'node:assert/strict';

export function jointSign(weekly){
 const blocks=weekly.map(w=>{
  assert.equal(w.length,26);
  return Array.from({length:13},(_,i)=>w[2*i]+w[2*i+1]);
 });
 const observed=Math.max(...blocks.map(sum));
 let extreme=0;
 for(let mask=0;mask<8192;mask++){
  if(blocks.some(row=>row.reduce((s,v,k)=>s+((mask>>k)&1?-v:v),0)>=observed-1e-8))extreme++;
 }
 return {observed,extreme,permutations:8192,p:extreme/8192};
}
export function eligible(r){
 return r.trades>=20&&r.drawdown<5&&Math.min(r.mean,r.stress,r.slow,r.cap,r.ex5)>0&&r.cashBlocks===0;
}
export function evaluate(panel,groups,base){
 const labels=outcomes(),run=makeRunner(panel,labels);
 function study(rows,lo,hi){
  const a=run(rows,'base',lo,hi),s=run(rows,'stress',lo,hi),l=run(rows,'slow',lo,hi),c=run(rows,'cap',lo,hi);
  return {trades:a.trades,wins:a.wins,net:a.net,mean:a.mean,ex5:a.ex5,drawdown:a.drawdown,zero:a.zero,losing:a.losing,target:a.target,slow:l.mean,cap:c.mean,stress:s.mean,
   cashBlocks:Math.max(...[a,s,l,c].map(x=>x.blocks.funding)),weekly:a.weekly};
 }
 const keys=Object.keys(groups);
 const table=keys.map(key=>({key,all:study(groups[key],0,26)}));
 const statistic=jointSign(table.map(x=>x.all.weekly));
 const best=table.toSorted((a,b)=>b.all.mean-a.all.mean)[0].key;
 const design={},walk=[],chosen=[];
 for(let h=13;h<26;h++){
  const cutoff=START+h*WEEK;
  let lead=null,net=-Infinity;
  for(const key of keys){
   const earlier=groups[key].filter(r=>r.t<cutoff&&labels.get(r.t).settled<=cutoff);
   if(earlier.length<20&&h!==13)continue;
   const fit=study(earlier,0,h);
   if(h===13)design[key]=fit;
   if(eligible(fit)&&fit.stress>net){net=fit.stress;lead=key;}
  }
  walk.push(lead);
  for(const r of groups[lead]??[])if(r.t>=cutoff&&r.t<cutoff+WEEK)chosen.push(r);
 }
 const selected=walk[0];
 for(const row of table){
  row.design=design[row.key];
  row.later=study(groups[row.key],13,26);
 }
 function pair(extra,lo,hi){
  const orders=first(base,extra),out={};
  for(const mode of ['base','stress','slow','slower','cap']){
   const prior=run(base,mode,lo,hi),a=run(orders,mode,lo,hi),dx=a.weekly.map((v,i)=>v-prior.weekly[i]);
   out[mode]={before:prior.mean,after:a.mean,increment:sum(dx),exBest:sum(dx)-Math.max(...dx),dd:a.drawdown,zero:a.zero,losing:a.losing,target:a.target,deltaTrades:a.trades-prior.trades,cashBlocks:a.blocks.funding,weeklyDifference:dx,sign:signP(dx)};
  }
  return out;
 }
 function detail(rows,lo,hi){
  const a=compact(run(rows,'base',lo,hi));
  return {a,standalone:study(rows,lo,hi),paired:pair(rows,lo,hi)};
 }
 const test=detail(groups[selected]??[],13,26),rolling=detail(chosen,13,26),exploratory=detail(groups[best],0,26);
 const pass=!!selected&&eligible(test.standalone)&&test.paired.base.exBest>0&&test.paired.base.increment>0&&statistic.p<=.05;
 return {variants:keys.length,statistic,selected,walk,best,pass,test,rolling,exploratory,table};
}
export function show(r){
 const {selected,walk,best,statistic,pass}=r;
 console.log({selected,walk,best,statistic,pass});
 for(const k of ['test','rolling','exploratory']){
  const {standalone:a,paired:p}=r[k];
  console.log(k,a.trades,a.wins,'mean,stress,slow,cap,dd,ex5,combined,added',...[a.mean,a.stress,a.slow,a.cap,a.drawdown,a.ex5,p.base.after,p.base.increment].map(x=>x.toFixed(4)));
 }
 console.log('highest total means');
 for(const x of r.table.toSorted((a,b)=>b.all.mean-a.all.mean).slice(0,5))
  console.log(x.key,x.all.trades,...[x.design.mean,x.later.mean,x.all.mean,x.all.slow,x.all.stress,x.all.ex5].map(v=>v.toFixed(4)));
}
