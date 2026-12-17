import test from 'node:test';
import assert from 'node:assert/strict';
import a from './limits.json' with {type:'json'};
import b from './veto-spot.json' with {type:'json'};
import p from './path-risk.json' with {type:'json'};
import {sum} from '../../books/ledger.mjs';
test('spread control and search counts',()=>{
 assert.equal(a.ref.net,p.out.find(r=>r.leg==='breakout'&&r.flag==='spread').a.net);
 assert.equal(a.tests.length,64);assert.equal(b.veto.length,96);
 assert.equal(b.veto.filter(r=>r.pass).length,1);
});
test('gain survives best week but fails multiple testing',()=>{
 const d=b.best.weekly.map((v,i)=>v-a.ref.weekly[i]);
 assert(Math.abs(sum(d)-Math.max(...d)-b.best.exBest)<1e-6);
 assert(b.best.exBest>0&&b.adjusted>.05&&b.best.blocks===0);
});
