import test from 'node:test';
import assert from 'node:assert/strict';
import entry from './entry.json' with {type:'json'};
import study from './book-study.json' with {type:'json'};
import grid from './breakouts.json' with {type:'json'};
import primary from './placebo.json' with {type:'json'};
import {sum} from '../../books/ledger.mjs';
const top=entry['30-8-1-2-false'];
test('original breakout agrees in both implementations',()=>{
  assert.deepEqual(study.breakout, {...grid['30-10-1'],adjusted:study.breakout.adjusted});
});
test('combined account reconciliation and preserved primary',()=>{
  const ref=primary.manyRecent.base;
  assert.equal(top.base.x.trades,ref.trades+top.alone.trades);
  for(const key of ['base','full','slow']){
    assert.equal(top[key].missed,0);
    assert.equal(top[key].x.blocks.funding,0);
  }
  assert(Math.abs(top.base.x.endingCash-23.5-sum(top.base.x.weekly))<1e-7);
  assert.deepEqual(top.alone.weekly,top.base.delta);
  assert.equal(top.base.x.zero,3);
});
test('all 32 entry choices retained',()=>{
  assert.equal(Object.keys(entry).length,32);
  assert.equal(Object.values(entry).filter(r=>r.screen).length,5);
  assert(top.adjusted>.05);
});
