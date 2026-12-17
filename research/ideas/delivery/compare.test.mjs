import test from 'node:test';
import assert from 'node:assert/strict';
import {compare} from './compare.mjs';
import {start,offsets} from './measure.mjs';
function fixture(){
 const t=start,ticks={},book=[];
 for(const s of offsets){
  const begin=(t+s+1)*1000;
  ticks[s]={t,s,begin,received:begin+600,prices:[.49,.5,.5,.51]};
  book[s]={yes:{bid:.49,ask:.5},no:{bid:.5,ask:.51}};
 }
 return {t,ticks,book};
}
test('receiver excludes early dispatch and distinguishes coverage',()=>{
 const r=fixture();r.ticks[300].begin--;delete r.ticks[305];r.ticks[310].error=503;
 delete r.book[315];
 const a=compare([r],(start+900)*1000);
 for(const k of ['early','missing','errors','archiveMissing'])assert.equal(a[k],1);
 assert.equal(a.expected,13);assert.equal(a.exact,9);assert.equal(a.latency.n,10);
});
test('the completed receipt bucket may lag the target by one or more seconds',()=>{
 const r=fixture();r.ticks[300].received+=1200;
 r.book[301]={yes:{ask:.55},no:{ask:.46}};
 const a=compare([r],(start+900)*1000);
 assert.equal(a.nominal.max,0);assert(Math.abs(a.received.max-.05)<1e-10);
});
test('do not count future checkpoints or use an unavailable history as matching',()=>{
 const r=fixture();r.book=null;r.ticks={300:r.ticks[300]};
 const a=compare([r],(start+303)*1000);
 assert.equal(a.counted,0);assert.equal(a.expected,1);assert.equal(a.nominal.n,0);
});
