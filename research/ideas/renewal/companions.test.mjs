import test from 'node:test';
import assert from 'node:assert/strict';
import data from './companions.json' with {type:'json'};
import primary from './placebo.json' with {type:'json'};
import checks from './companion-checks.json' with {type:'json'};
import {START,WEEK,sum} from '../../books/ledger.mjs';
const a=data.results['combined-gap'].base;
test('control matches independently replayed primary including idle weeks',()=>{
  assert.deepEqual(data.ref.base.weekly,primary.manyRecent.base.weekly);
  assert.equal(data.idle.length,10);
  assert.deepEqual(data.idle,data.ref.base.counts.flatMap((n,i)=>n?[]:[i]));
});
test('no gap strategy trades during initial unobserved week',()=>{
  for(const [key,v] of Object.entries(data.results))if(key.endsWith('-gap')){
    for(const r of v.base.added)assert(r.t+306>=START+WEEK);
  }
});
test('combined cash, timing and incremental gains reconcile',()=>{
  assert.equal(a.main,47);
  assert.equal(a.trades,57);
  assert.equal(a.blocks.funding,0);
  assert.equal(new Set(a.added.map(r=>r.t)).size,10);
  assert(Math.abs(sum(a.added.map(r=>r.profit))-a.gain)<1e-7);
  assert(Math.abs(a.endingCash-23.5-a.net)<1e-7);
  assert.equal(a.zero,6);
  assert.equal(a.idleGain,2.871283);
  assert.equal(checks.base.gain,a.gain);
  assert(checks.base.exTwo<0);
});
import {fallback,canEnter} from './companion-forward.mjs';
import {priceSeries} from '../../books/archive.mjs';
import verified from './verified.json' with {type:'json'};
import evidence from './evidence.json' with {type:'json'};
import checksAgain from './recheck.json' with {type:'json'};
test('fallback requires full history and respects uncertain or settled primary opportunities',()=>{
  const t=START+WEEK;
  assert(!canEnter(START,START,[],[]));
  assert(canEnter(START,t,[],[]));
  assert(!canEnter(START,t,[],[t-60]));
  assert(!canEnter(START,t,[t-60],[]));
  assert(canEnter(START,t,[t+900],[]));
});
test('all public rechecks and historical fallback directions reconcile',()=>{
  const px=priceSeries();
  for(const r of verified)assert.equal(fallback(Array.from({length:361},(_,i)=>px(r.t-60+i))).side,r.side);
  assert.equal(checksAgain.length,41);
  assert(checksAgain.every(x=>x.status==='missing'));
  assert.equal(evidence.complete,2);
  assert.equal(evidence.completeGain,-.172519);
});
