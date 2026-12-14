import test from 'node:test';
import assert from 'node:assert/strict';
import {createCollector} from './p5b-collector.mjs';
import {tickerFor} from './world-shadow.mjs';
import {score,WEEK} from './p5b-score.mjs';

// Synthetic fixtures only. No network or credentials.
const w=Date.UTC(2026,11,21), ticker=tickerFor(w/900000);
const raw={ticker,openTime:w/1000,closeTime:w/1000+900,status:'active',
  accounts:{cash:{isInitialized:true,marketLedger:'ledger',yesMint:'Y',noMint:'N'}},
  yesSubTitle:'Price to beat: $100',metadata:{open_price:1e13},
  yesBid:.48,yesAsk:.52,noBid:.48,noAsk:.52};
const result={...raw,status:'finalized',result:'yes',yesRedemptionValue:10000};
const ok={input:'cash',debit:1000000,minimum:'1900000',quoted:'2000000',decimals:6,deadline:w+500000};
function setup(t,options={}) {
  let now=w;
  const requests=[];
  const c=createCollector({file:':memory:',cash:'cash',autoTrade:false,clock:()=>now,
    getSignal:()=>({profile:'turbo',eligible:true,side:'UP',upProbability:.65,regime:'trend',
      heldSince:w+120000,holdMs:8000}),
    fetchQuote:r=>{requests.push(r);return {...ok,output:r.outputMint};},...options});
  t.after(()=>c.close());
  function feed(m) {now=w+m*60000+8000;c.tick(100+m,now);c.book(raw);}
  return {c,feed,requests,set:x=>now=w+x};
}
test('paired requests, one primary, deduplication, later checkpoints and first finality',async t=>{
  const {c,feed,requests,set}=setup(t);
  feed(1);feed(2);
  const [r,duplicate]=await Promise.all([c.checkpoint(2),c.checkpoint(2)]);
  assert.equal(duplicate,null);
  assert.deepEqual(requests.map(x=>x.outputMint),['Y','N']);
  assert.ok(requests.every(x=>x.quoteOnly && x.amountBaseUnits===1000000 && !x.userPublicKey));
  assert.equal(r.quote.outAmount,1.9);
  assert.equal(r.quote.worstCents,52.6316);
  feed(3);await c.checkpoint(3);
  const run=()=>score(c.rows(),{start:w,weeks:1,asOf:w+WEEK}).executable_quote.lag3;
  assert.equal(run().pending,1);
  set(901000);c.finalize(result);
  set(902000);c.finalize(result);
  assert.equal(c.rows()[0].label.settledAt,w+901000);
  assert.equal(run().trades,1);
  assert.equal(run().attempts,2);
  assert.throws(()=>c.finalize({...result,result:'no',yesRedemptionValue:0}));
  assert.throws(()=>c.finalize({...result,accounts:{cash:{...raw.accounts.cash,yesMint:'X'}}}));
});
test('missing history and failed routes retained without raw errors',async t=>{
  const {c,feed}=setup(t,{fetchQuote:r=>{
    if(r.outputMint==='N') throw Error('secret');
    return {status:'no_route'};
  }});
  feed(2);assert.equal((await c.checkpoint(2)).status,'missing_history');
  feed(3);await c.checkpoint(3);
  assert.equal(c.rows()[0].quote.status,'no_route');
  assert.equal(c.rows()[0].quotes.DOWN.status,'error');
  assert.ok(!JSON.stringify(c.attempts()).includes('secret'));
});
test('reject transactions, preserve above-cap prices',async t=>{
  const {c,feed}=setup(t,{fetchQuote:r=>({...ok,output:r.outputMint,
    transaction:r.outputMint==='N'?'secret':undefined,minimum:'1400000',quoted:'1410000'})});
  feed(1);feed(2);
  const r=await c.checkpoint(2);
  assert.equal(r.quote.reason,'above_cap');
  assert.equal(r.quotes.DOWN.status,'rejected');
  assert.ok(!JSON.stringify(r).includes('secret'));
});
test('expired quote and late historical tick fail closed',async t=>{
  const {c,feed,set}=setup(t,{fetchQuote:r=>({...ok,output:r.outputMint,deadline:w+128000})});
  feed(1);feed(2);
  assert.equal((await c.checkpoint(2)).quote.status,'stale');
  set(249000);c.tick(101,w+248000);c.book(raw);
  assert.equal((await c.checkpoint(4)).status,'missing_history');
});
test('requires explicit dry run',()=>assert.throws(()=>createCollector({autoTrade:true})));
test('a slow opposite response expires the first quote at paired decision time',async t=>{
  const {c,feed,set}=setup(t,{fetchQuote:async r=>{
    if (r.outputMint==='N') {await new Promise(resolve=>setImmediate(resolve));set(131000);}
    return {...ok,output:r.outputMint,deadline:r.outputMint==='Y'?w+130000:ok.deadline};
  }});
  feed(1);feed(2);
  const r=await c.checkpoint(2);
  assert.equal(r.quote.status,'stale');
  assert.equal(r.quotes.DOWN.status,'ok');
});
test('bot wires 5B as quote-only, dry-run only, Turbo by default',()=>{
  const fs=globalThis.process.getBuiltinModule('node:fs');
  const bot=fs.readFileSync(new URL('./bot.mjs',import.meta.url),'utf8');
  const start=bot.slice(bot.indexOf('async function startP5B'),bot.indexOf('async function p5bReport'));
  assert.ok(start.includes("CONFIG.worldAutoTrade) { p5bStatus"));
  assert.ok(start.includes('quoteOnly:true'));
  assert.ok(!/signSolanaTransaction|sendSolanaTransaction|reserve\(|executeWorldTrade|worldKeypair/.test(start));
  assert.ok(bot.includes("envChoice('ENTRY_TIMING', 'turbo'"));
});
