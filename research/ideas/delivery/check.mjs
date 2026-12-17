// Independent check of the packed-panel result against individual historical files.
import assert from 'node:assert/strict';
import {openPanel} from '../printstudy/cache.mjs';
import {makeBase} from '../printstudy/benchmark.mjs';
import {outcomes,loadBook} from '../../books/archive.mjs';
import {START,WEEK} from '../../books/ledger.mjs';
import {shiftPanel,restore} from './sensitivity.mjs';
import audit from './sensitivity.json' with {type:'json'};
const truth=outcomes(),panel=openPanel(),cache=new Map();
for(const offset of [0,1,2]){
 const groups=makeBase(shiftPanel(panel,offset));
 for(const name of ['all','frozen','orders']){
  const orders=restore(panel,groups[name],offset);
  const ref=audit.find(r=>r.shift===offset&&r.name===name).base;
  assert.equal(ref.rejected.daily+ref.rejected.funds,0);
  let n=0,wins=0;
  const totals=Array(26).fill(0);
  for(const o of orders){
   const {t,s,wait,side,q,trigger,limit}=o;
   if(!cache.has(t))cache.set(t,loadBook('WXBTC15M',t));
   const records=cache.get(t);
   for(const r of [q,trigger]){
    const orig=records[r.ts-t][side];
    for(const k of ['bid','ask','askQty','ts'])assert.equal(orig[k],r[k]);
   }
   assert.equal(trigger.ts,t+s);
   const x=records[s+wait]?.[side];
   if(!x||x.ask>limit+1e-12||x.ask*x.askQty<1)continue;
   const price=(x.ask+.005)/.97;
   if(price<.15||price>.70)continue;
   const won=truth.get(t).up===(side==='yes');
   n++;wins+=+won;
   totals[Math.floor((t-START)/WEEK)]+=(won?Math.floor(1e6/price):0)-1010000;
  }
  assert.equal(n,ref.trades);assert.equal(wins,ref.wins);
  assert.deepEqual(totals,ref.weekly.map(x=>Math.round(x*1e6)));
 }
}
console.log('Matched all nine base accounts, 26 weeks each.',cache.size,'source books checked');
