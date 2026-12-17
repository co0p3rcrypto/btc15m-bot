import test from 'node:test';
import assert from 'node:assert/strict';
import {signal} from './signal.mjs';
import duration from './duration.json' with {type:'json'};
import placebo from './placebo.json' with {type:'json'};
import filters from './filters.json' with {type:'json'};
import walk from './walk.json' with {type:'json'};
function fixture(last,sign=1){
  return signal(0,s=>{
    assert(s>=-60&&s<=300);
    return 100+(s<1?0:s<60?1:s<120?-1:s<last?1:-1)*sign;
  },s=>{assert(s>=271&&s<=300);return 1;});
}
test('last crossing boundary and symmetry',()=>{
  assert.equal(fixture(269),null);
  assert.equal(fixture(270).side,'yes');
  assert.equal(fixture(300,-1).side,'no');
  assert(fixture(270).flow);
  assert(!fixture(270,-1).flow);
  assert.equal(signal(0,()=>100,()=>0),null);
});
test('invalid price does not create a signal',()=>{
  assert.throws(()=>signal(0,s=>s===128?NaN:100,()=>0));
});
test('independent controls reproduce delayed strategy with idle weeks',()=>{
  const x=duration[4].extra[10],a=placebo.manyRecent;
  assert.deepEqual(x.weekly,a.base.weekly);
  assert.equal(x.full,a.full.mean);
  assert.equal(x.trades,47);
  assert.equal(x.zero,10);
  assert.equal(x.weekly.length,26);
  assert.equal(x.adjustedP>=x.rawP,true);
  assert.equal(a.base.blocks.funding,0);
});
test('independent baseline and tighter cap match',()=>{
  assert.deepEqual(filters.strict.all.base.weekly,walk.tests[0].all.weekly);
  assert.deepEqual(filters.improve.all.base.weekly,walk.tests[1].all.weekly);
  assert.equal(filters.covered.all.base.weekly.length,18);
  assert.equal(filters.external.all.base.weekly.length,18);
});
