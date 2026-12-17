import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {shiftPanel,restore} from './sensitivity.mjs';
import {makeBase,first} from '../printstudy/benchmark.mjs';
import {openPanel} from '../printstudy/cache.mjs';
import {costs,adjust} from '../printstudy/costs.mjs';
import {START,END,SPLIT,serialize} from '../../books/ledger.mjs';
import {outcomes} from '../../books/archive.mjs';
import {account,attach} from '../hourbridge/ledger.mjs';
import assert from 'node:assert/strict';
export function agree(latest,prior,n){
 if(n===1)return latest;
 return latest.flatMap(o=>{
  const same=prior.map(m=>m.get(o.t)).filter(a=>a&&a.kind===o.kind&&a.side===o.side);
  if(same.length<n-1)return [];
  assert(same.every(a=>a.s<o.s&&a.s>=o.s-2));
  const limit=Math.min(o.limit,...same.map(a=>a.limit));
  return o.trigger.ask<=limit+1e-12?[{...o,limit}]:[];
 });
}
function run(){
 const panel=openPanel(),labels=outcomes(),mid=costs(panel,0),tail=costs(panel,5);
 const variants=Array.from({length:5},(_,j)=>{
  const raw=makeBase(shiftPanel(panel,j));
  return ['orders','times'].map(k=>restore(panel,raw[k],j));
 });
 const out=[];
 for(let j=2;j<=4;j++)for(const n of [1,2,3]){
  const lists=variants[j].map((rows,k)=>agree(rows,variants.slice(j-2,j).map(v=>new Map(v[k].map(o=>[o.t,o]))),n));
  const orders=attach(first(...lists),panel.book,labels);
  const replay=opts=>account(orders,START,END,opts);
  const base=replay({}),slow=replay({delay:5}),cap=replay({cap:true}),extra=replay({extra:.01});
  const early=account(orders.filter(o=>o.settled<=SPLIT),START,SPLIT),late=account(orders,SPLIT,END);
  const median=adjust(panel,labels,orders,mid,'mid',true,5),high=adjust(panel,labels,orders,tail,'tail',true,5);
  const improved=n>1&&median.mean>out.find(r=>r.j===j&&r.n===1).median.mean;
  const pass=improved&&base.trades>=50&&base.drawdown<=5&&[base,slow,cap,extra,early,late].every(r=>r.net>0&&!r.rejected.funds)&&median.net>0&&high.net>0;
  out.push({j,n,base,early,late,slow,cap,extra,median,high,improved,pass});
  console.log(j,n,base.trades,...[base,early,late,slow,median,high].map(r=>r.mean.toFixed(3)),base.drawdown.toFixed(3),base.zero,pass);
 }
 return out;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 writeFileSync(new URL('./confirm.json',import.meta.url),serialize(run()));
