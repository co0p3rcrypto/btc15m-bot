import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createFloorExecutor,pairNet} from './floor-exec.mjs';

const dir=()=>path.join(mkdtempSync(path.join(tmpdir(),'floor-')),'x.sqlite');
const mk=(ticker)=>({ticker});
// q.minimum is the worst-case share count (6 decimals). price p for $1 -> 1/p shares.
const q=(shares)=>({minimum:String(Math.round(shares*1e6)),decimals:6,impliedCents:1});
const ctx=(o={})=>({hour:1000,coin:'ETH',pair:'5m',side:'yes',outer:mk('O'),inner:mk('I'),inputs:[1000000,1000000],...o});

test('pairNet takes the smaller share count, minus both stakes and fees', ()=>{
  // 2.2 and 2.1 shares for $1 each: worst payout 2.1 - 2 - 0.02 = 0.08
  assert.equal(pairNet({shares1:'2200000',decimals1:6,spent1:1000000,q2:q(2.1),input2:1000000}),80000);
  assert.equal(pairNet({shares1:'2200000',decimals1:6,spent1:1000000,q2:null,input2:1000000}),null);
});

test('dry-run pairs when leg 2 still clears, inner leg first, then settles on results', async()=>{
  const asked=[];
  const results={I:'no',O:'yes'};
  const ex=createFloorExecutor({file:dir(),quote:async l=>{asked.push(l.market.ticker+':'+l.side);return q(2.1);},
    fetchMarket:async t=>({ticker:t,status:'finalized',result:results[t]})});
  const r=await ex.attempt(ctx());
  assert.equal(r.status,'paired');
  assert.deepEqual(asked,['I:no','O:yes']); // inner leg first, opposite side
  assert.equal((await ex.attempt(ctx())).status,'seen'); // once per hour/coin/pair
  assert.equal(await ex.settle(),1);
  const row=ex.report().recent[0];
  // both legs win (close between strikes): 2.1 + 2.1 - 2.02
  assert.equal(row.pnlMicro,2180000);
  assert.equal(ex.report().riskUsedUsd,0);
});

test('leg 2 too expensive -> orphan, leg 1 held and counted against the cap', async()=>{
  let n=0;
  const ex=createFloorExecutor({file:dir(),quote:async()=>(n++===0?q(2.1):q(1.9)),
    fetchMarket:async t=>({ticker:t,status:'finalized',result:'yes'})});
  const r=await ex.attempt(ctx());
  assert.equal(r.status,'orphan');
  assert.ok(Math.abs(ex.report().riskUsedUsd-1.01)<1e-9);
  await ex.settle();
  const row=ex.report().recent[0];
  assert.equal(row.pnlMicro,-1010000); // inner leg was NO, result yes -> lost $1 + fee
});

test('daily cap blocks new attempts once open + lost reaches the limit', async()=>{
  const ex=createFloorExecutor({file:dir(),dailyLimitMicro:3000000,quote:async()=>q(2.1),
    fetchMarket:async()=>null});
  assert.equal((await ex.attempt(ctx({hour:1}))).status,'paired');   // 2.02 used
  assert.equal((await ex.attempt(ctx({hour:2}))).status,'risk-cap'); // 2.02 more would exceed 3
});

test('never trades live without an enabled live adapter, and rejects oversized legs', async()=>{
  let bought=0;
  const live={enabled:()=>false,buy:async()=>{bought++;}};
  const ex=createFloorExecutor({file:dir(),live,quote:async()=>q(2.1),fetchMarket:async()=>null});
  assert.equal((await ex.attempt(ctx())).status,'paired');
  assert.equal(bought,0);
  assert.equal(ex.report().recent[0].mode,'dry-run');
  assert.equal((await ex.attempt(ctx({hour:5,inputs:[5000000,1000000]}))).status,'rejected');
});

test('live leg-2 refusal uses the shares actually received on leg 1', async()=>{
  const buys=[];
  const live={enabled:()=>true,buy:async l=>{buys.push(l.key);return {spent:1000000,shares:'1950000',sig:'s'+buys.length};}};
  const ex=createFloorExecutor({file:dir(),live,quote:async()=>q(2.1),fetchMarket:async()=>null});
  // quoted 2.1 but only 1.95 shares filled -> 1.95 - 2.02 < 0 -> do not buy leg 2
  assert.equal((await ex.attempt(ctx())).status,'orphan');
  assert.deepEqual(buys,['ETH:5m:1000:1']);
});
