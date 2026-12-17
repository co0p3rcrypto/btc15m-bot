import {test} from 'node:test';
import assert from 'node:assert/strict';
import {votes} from './signals.mjs';
const sample=[.18,-.04,-.1,100000,25000,10000,-1000,0,0,250000,-62500,25000,2500,250000,-75000];
test('separate trade directions, thresholds and queue replenishment',()=>{
 assert.deepEqual(votes(sample,-1),{replenish:1,local:1,spot:1,perp:-1,cross:1,sweep:1});
 assert.equal(votes(sample,1).cross,0);
});
test('missing depth does not hide valid spot pressure',()=>{
 const v=votes(sample.with(0,NaN),-1);
 assert.equal(v.local+v.sweep+v.replenish,0);
 assert.equal(v.spot,1);
});
test('insufficient big trades and zero imbalance never create pressure',()=>{
 assert.equal(votes(sample.with(3,99999),-1).spot,0);
 assert.equal(votes(sample.with(10,0),-1).cross,0);
 assert.deepEqual(Object.values(votes(Array(15).fill(NaN),0)),Array(6).fill(0));
});
