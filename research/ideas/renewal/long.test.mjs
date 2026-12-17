import {test} from 'node:test';
import assert from 'node:assert/strict';
import x from './extended.json' with {type:'json'};
import a from './long-world.json' with {type:'json'};
import b from './long.json' with {type:'json'};
import {sum} from '../../books/ledger.mjs';
test('extended account uses one balance and includes partial week',()=>{
  assert.equal(x.windows,(x.stop-x.start)/900);
  assert.equal(x.base.complete.length,26);
  for(const r of [x.base,x.full]){
    assert(Math.abs(sum(r.complete)+r.partial-r.net)<1e-6);
    assert(Math.abs(r.ending-23.5-r.net)<1e-6);
    assert(Math.abs(r.early+r.middle+r.checkpoint+r.latest-r.net)<1e-6);
    assert(Math.abs(r.net/x.weeks-r.meanObserved)<1e-6);
  }
  assert.equal(x.base.middle,a.out.baseline.base.net);
});
test('pre-World walk-forward count and model selection',()=>{
  assert.equal(sum(Object.values(b).map(v=>v.n)),154742);
  assert.equal(a.winner,'baseline');
  assert.equal(Object.values(a.out).filter(x=>x.rank>0).length,0);
});
