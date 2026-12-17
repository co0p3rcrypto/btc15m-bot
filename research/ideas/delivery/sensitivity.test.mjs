import test from 'node:test';
import assert from 'node:assert/strict';
import {shiftPanel,restore,overlap} from './sensitivity.mjs';
import {limitOrder} from '../printstudy/benchmark.mjs';
const t=1797500700;
test('clock shift changes both quotes, limits and actual reservation time',()=>{
 const panel={book:(t,s)=>{
  const q={ts:t+s,ask:.65-(s-300)*.01,bid:.64-(s-300)*.01,askQty:10};
  return {yes:q,no:q};
 }};
 const shifted=shiftPanel(panel,2);
 const v=limitOrder(t,300,'probe','yes',shifted.book(t,300),shifted.book(t,305),.02);
 const [r]=restore(panel,[v],2);
 assert.equal(r.s,307);assert.equal(r.trigger.ts,t+307);assert.equal(r.q.ts,t+302);
 assert.equal(r.limit,panel.book(t,302).yes.ask-.02);
 assert.equal(r.trigger.ask,panel.book(t,307).yes.ask);
 assert.throws(()=>restore(panel,[v],1));
});
test('market overlap requires the same direction',()=>{
 const o=t=>({t,side:'yes'});
 assert.deepEqual(overlap([o(1),o(2),o(3)],[o(1),{t:2,side:'no'},o(4)]),
  {same:1,flipped:1,lost:1,added:1});
});
import {agree} from './confirm.mjs';
test('confirmation requires latest, matching rule and side, and strictest limit',()=>{
 const row={t:900,s:307,kind:'time',side:'yes',limit:.49,trigger:{ask:.46}};
 const prior=(s,limit,side='yes',kind='time')=>new Map([[900,{...row,s,limit,side,kind}]]);
 const a=prior(305,.47),b=prior(306,.48);
 assert.equal(agree([row],[a,b],3)[0].limit,.47);
 assert.deepEqual(agree([row],[a,prior(306,.45)],2),[]);
 assert.deepEqual(agree([row],[a,prior(306,.49,'no')],3),[]);
 assert.deepEqual(agree([row],[a,prior(306,.49,'yes','eth')],3),[]);
 assert.deepEqual(agree([],[a,b],2),[]);
 assert.throws(()=>agree([row],[a,prior(308,.47)],3));
});
