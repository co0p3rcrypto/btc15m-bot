import test from 'node:test';
import assert from 'node:assert/strict';
import multi from './pressure-multi.json' with {type:'json'};
import book from './pressure-book.json' with {type:'json'};
import fresh from './pressure-fallback.json' with {type:'json'};
test('delayed control independently reconciles',()=>assert.deepEqual(multi.control.weekly,book.delay5.b.weekly));
test('shared budget and unique fills',()=>{
 const x=multi.out['5/-1/-1/-1'];
 assert.equal(x.a.trades,multi.control.trades+13);
 assert.equal(x.a.blocks.funding+x.a.blocks.daily,0);
 assert(x.exBest>0&&x.first>0&&x.later>0);
 assert.equal(fresh.early.delayed.trades,2);
 assert.equal(fresh.recent.delayed.trades,0);
});
