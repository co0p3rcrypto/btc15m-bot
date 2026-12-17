import {openPanel} from './cache.mjs';
import {outcomes,loadBook,tape} from '../../books/archive.mjs';
import {START,END,WEEK,worst} from '../../books/ledger.mjs';
import {makeRunner,makeBase,first,save} from './benchmark.mjs';
import {makeGroups} from './prints.mjs';
import {costs,adjust,estimate} from './costs.mjs';
import {account,attach} from '../hourbridge/ledger.mjs';
import assert from 'node:assert/strict';
const panel=openPanel(),labels=outcomes(),run=makeRunner(panel),base=makeBase(panel);
base.withReverse=first(base.all,makeGroups(panel)['9,reverse,-1,2']);
let decoded=0;
for(let i=0;i<panel.prints.length;i+=137){
 const [t,rows]=panel.prints[i];
 const source=loadBook('WXBTC15M',t,0,600);
 assert.deepEqual(rows,tape('WXBTC15M',t).rows.filter(x=>x[0]<600).map(x=>x.slice(0,4)));
 for(let j=0;j<600;j++){
  const a=panel.book(t,j),b=source[j];decoded++;
  assert.equal(a?.mid,b?.mid);
  assert.equal(a?.spread,b?.spread);
  for(const side of ['yes','no'])for(const field of ['bid','ask','askQty','ts'])assert.equal(a?.[side][field],b?.[side][field]);
 }
}
const results={decoded,replays:0,costReplays:0};
function compare(a,b){
 assert.deepEqual(a.weekly,b.weekly);
 for(const k of ['drawdown','trades','wins','zero','target','losing'])assert.equal(a[k],b[k]);
 assert(Math.abs(a.net-b.net)<1e-7);
}
for(const [name,orders] of Object.entries(base)){
 const rows=attach(orders,panel.book,labels);
 for(const [mode,opts] of [['base',{}],['slower',{delay:5}],['cap',{cap:true}],['stress',{extra:.01}]]){
  const check=account(rows,START,END,{...opts,history:true});
  const prior=run(orders,mode,0,26,{log:true});
  compare(check,prior);
  assert.deepEqual(check.log.map(o=>[o.t,o.side,o.delta]),prior.log.map(o=>[o.t,o.side,Math.round(1e6*o.profit)]));
  results.replays++;
 }
}
for(const offset of [0,5]){
 const models=costs(panel,offset);
 for(const orders of [base.frozen,base.all,base.withReverse]){
  const rows=attach(orders,panel.book,labels);
  for(const level of ['mid','tail'])for(const strict of [false,true])for(const delay of [0,5]){
   const prior=adjust(panel,labels,orders,models,level,strict,delay);
   const independent=account(rows,START+4*WEEK,END,{delay,pricing:({o,fill})=>{
    const premium=estimate(models,o.t,fill.ask,level);
    if(premium==null)return NaN;
    const cost=worst(fill.ask+Math.max(0,premium-.005));
    return strict&&cost>worst(o.limit)+1e-12?NaN:cost;
   }});
   compare(prior,independent);results.costReplays++;
  }
 }
}
console.log(results);save('verified',results);
