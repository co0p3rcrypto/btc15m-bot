import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {makeBase} from '../printstudy/benchmark.mjs';
import {openPanel} from '../printstudy/cache.mjs';
import {adjust,costs} from '../printstudy/costs.mjs';
import {account,attach} from '../hourbridge/ledger.mjs';
import {START,END,serialize} from '../../books/ledger.mjs';
import {outcomes} from '../../books/archive.mjs';
import reference from '../printstudy/benchmark.json' with {type:'json'};

export function shiftPanel(panel,offset){
 assert(Number.isInteger(offset)&&offset>=0&&offset<=4);
 function book(t,s){
  const b=panel.book(t,s+offset);
  if(!b||!offset)return b;
  // The legacy signal asserts logical clock coordinates. Unwrap every
  // selected price and timestamp before an order can enter the ledger.
  assert(b.yes.ts===t+s+offset&&b.no.ts===t+s+offset);
  return {...b,yes:{...b.yes,ts:t+s},no:{...b.no,ts:t+s}};
 }
 return {...panel,book};
}
export function restore(panel,rows,shift){
 return rows.map(row=>{
  const {t,s,side}=row;
  const q=panel.book(t,row.q.ts-t+shift)[side],trigger=panel.book(t,s+shift)[side];
  assert.deepEqual({...q,ts:q.ts-shift},row.q);
  assert.deepEqual({...trigger,ts:trigger.ts-shift},row.trigger);
  assert(q.ts<t+s+shift&&trigger.ts===t+s+shift);
  return {...row,s:s+shift,q,trigger};
 });
}
export function overlap(zero,variant){
 const map=new Map(zero.map(o=>[o.t,o.side]));
 const same=variant.filter(o=>map.get(o.t)===o.side).length;
 const flipped=variant.filter(o=>map.has(o.t)&&map.get(o.t)!==o.side).length;
 return {same,flipped,lost:zero.length-same-flipped,added:variant.length-same-flipped};
}
export function audit(){
 const panel=openPanel(),truth=outcomes(),results=[],initial={};
 const mid=costs(panel,0),tail=costs(panel,5);
 for(const shift of [0,1,2]){
  const rules=makeBase(shiftPanel(panel,shift));
  for(const name of ['frozen','orders','all']){
   const orders=attach(restore(panel,rules[name],shift),panel.book,truth);
   const run=opts=>account(orders,START,END,opts);
   const {log,...base}=run({history:true}),slow=run({delay:5}),cap=run({cap:true}),extra=run({extra:.01});
   if(shift===0){
    const ref=reference[name];
    assert.equal(ref.intents,orders.length);
    for(const [r,prior] of [[base,ref.base],[slow,ref.slower],[cap,ref.cap],[extra,ref.stress]]){
     assert.equal(r.trades,prior.trades);
     assert.equal(r.wins,prior.wins);
     assert(r.weekly.every((x,i)=>Math.abs(x-prior.weekly[i])<.000001));
    }
    initial[name]={orders,log};
   }
   const attempts=overlap(initial[name].orders,orders),fills=overlap(initial[name].log,log);
   const median=adjust(panel,truth,orders,mid,'mid',true,5);
   const adverse=adjust(panel,truth,orders,tail,'tail',true,5);
   results.push({shift,name,attempts,fills,base,slow,cap,extra,median,adverse});
   console.log(shift,name,base.trades,base.wins,fills.same,
     ...[base,slow,cap,extra,median,adverse].map(z=>z.mean.toFixed(3)),base.drawdown.toFixed(3),base.target);
  }
 }
 return results;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 writeFileSync(new URL('./sensitivity.json',import.meta.url),serialize(audit()));
