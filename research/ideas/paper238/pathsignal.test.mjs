import test from 'node:test';
import assert from 'node:assert/strict';
import {add} from './pathsignal.mjs';
function sample(){
 const book=Array.from({length:436},(_,i)=>({mid:i<390?.54:.50,spread:.01,yes:{ask:i>=425?.48:.51,bid:i>=425?.47:.50,askQty:10}}));
 const run=()=>{const g={'7,time,1,2':[]};add(g,0,book,7);return g['7,time,1,2'];};
 return {book,run};
}
test('90 seconds of displacement is sufficient, 89 is not',()=>{
 const {book,run}=sample();
 assert.equal(run()[0].side,'yes');
 book[300].mid=.50;
 assert.equal(run().length,0);
});
test('no fill information used in order creation',()=>{
 const {book,run}=sample();
 book[430]=book[435]=null;
 assert.equal(run().length,1);
 book[425].yes.ask=.50;
 assert.equal(run().length,0);
});
test('reject gaps and widened check spread',()=>{
 const {book,run}=sample();
 book[425].yes.bid=.40;
 assert.equal(run().length,0);
 book[425].yes.bid=.47;
 book[325]=null;
 assert.equal(run().length,0);
});
