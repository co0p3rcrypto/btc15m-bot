import test from 'node:test';
import assert from 'node:assert/strict';
import risk from './path-risk.json' with {type:'json'};
import spread from './spread.json' with {type:'json'};
import extended from './extended.json' with {type:'json'};
test('baseline and spread change independently reconcile',()=>{
 assert.equal(risk.base.net,extended.base.net);
 assert.equal(risk.out.length,30);
 const v=risk.out.find(v=>v.leg==='breakout'&&v.flag==='spread');
 assert(Math.abs(v.a.net-risk.base.net-spread[1].net+spread[0].net)<1e-6);
 assert(v.exBest<0);
});
test('paired sensitivity grid',()=>{
 assert.equal(spread.length,24);
 for(let i=0;i<24;i+=2){
   const a=spread[i],b=spread[i+1];
   assert(a.lag===b.lag&&a.cents===b.cents&&!a.filter&&b.filter);
   assert(b.n<=a.n&&b.net>a.net);
 }
});
