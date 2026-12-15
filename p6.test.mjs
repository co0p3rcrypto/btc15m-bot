// Synthetic, network-free event replay.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {tickerFor} from './world-shadow.mjs';
import {createP6,paper,controlRows} from './p6.mjs';
const w=Date.UTC(2026,11,21),ticker=tickerFor(w/900000);
const raw={ticker,openTime:w/1000,closeTime:w/1000+900,status:'active',
  accounts:{cash:{isInitialized:true,marketLedger:'ledger',yesMint:'Y',noMint:'N'}},
  yesSubTitle:'Price to beat: $100',metadata:{open_price:1e13},
  yesBid:.48,yesAsk:.52,noBid:.48,noAsk:.52};
const result={...raw,status:'finalized',result:'yes',yesRedemptionValue:10000};
const bounds={input:'cash',output:'Y',debit:1000000,minimum:'1900000',quoted:'2000000',decimals:6,deadline:w+700000};
const model={grade:'A',direction:'LONG',modelUpProb:65,gateArmed:true,atr1m:1,feat:{ptbZ:.6},
  regime:'TREND',wsCvd:{n:100,spanMs:65000,cvd1m:1}};
function replay(t,options={}){
  let at=w,requests=[];
  const opts={autoTrade:false,cash:'cash',file:':memory:',clock:()=>at,model:()=>model,
    quoteOnly:async request=>{requests.push(request);return bounds;},...options};
  const c=createP6(opts);
  t.after(()=>c.close());
  async function step(i,changes={}){
    at=w+i*1000;
    const p=c.tick({cb:101+i/1000,kr:101+i/1000,cbAt:at,krAt:at,...changes});
    if(i%5===0)c.book(raw);
    return p;
  }
  async function run(a,b){for(let i=a;i<=b;i++)await step(i);}
  return {c,requests,step,run,set:i=>at=w+i*1000};
}
test('first event at 1:08, fixed quote, reservation, one entry and verified settlement',async t=>{
  const {c,run,set,requests}=replay(t);
  await run(0,135);
  assert.deepEqual(requests,[{inputMint:'cash',outputMint:'Y',amountBaseUnits:1000000,quoteOnly:true}]);
  assert.equal(c.entries()[0].observedAt,w+68000);
  assert.equal(c.report().account.available,22.49);
  c.finalize(result);assert.equal(c.report().account.pending,1);
  set(910);
  assert.throws(()=>c.finalize({...result,accounts:{cash:{...raw.accounts.cash,yesMint:'X'}}}));
  c.finalize(result);c.finalize({...result,result:'no',yesRedemptionValue:0});
  assert.equal(c.report().account.cash,24.39);
  assert.equal(c.report().account.trades,1);
});
test('broken hold resets, cooldown after no route, overpriced and malformed responses',async t=>{
  const quotes=[{status:'no_route'},{...bounds,minimum:'1400000',quoted:'1410000'},{...bounds,transaction:'forbidden'},bounds];
  const {c,run,step}=replay(t,{quoteOnly:()=>quotes.shift()});
  await run(0,65);await step(66,{kr:99});await run(67,74);
  assert.equal(c.report().recent.length,0);
  await run(75,180);
  assert.deepEqual(c.report().recent.reverse().map(r=>r.status),['no_route','above_cap','rejected','entry']);
  assert.ok(!JSON.stringify(c.report()).includes('forbidden'));
});
test('in-flight direction change and delayed response never become entries',async t=>{
  let release;
  const {run,step,c,set}=replay(t,{quoteOnly:()=>new Promise(resolve=>{release=resolve;})});
  await run(0,67);const p=step(68);await step(69,{kr:99});release(bounds);
  assert.equal(await p,'signal_changed');
  await run(70,97);const q=step(98);set(109);release(bounds);
  assert.equal(await q,'stale');assert.equal(c.entries().length,0);
});
test('reject live flag, adverse flow, clock gaps, stale exchanges and late windows',async t=>{
  assert.throws(()=>createP6({autoTrade:true}));
  const a=replay(t,{model:()=>({...model,wsCvd:{...model.wsCvd,cvd1m:-1}})});
  await a.run(0,90);assert.equal(a.c.report().phase,'order_flow');
  const b=replay(t);await b.run(0,64);await b.run(67,70);
  await b.step(71,{krAt:w});await b.run(540,599);
  await b.run(600,610);
  assert.equal(b.c.report().phase,'cutoff');assert.equal(b.requests.length,0);
});
test('persistent entry prevents duplicates on restart',async t=>{
  const dir=mkdtempSync(tmpdir()+'/p6-');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const opts={file:dir+'/paper.sqlite'};
  const a=replay(t,opts);await a.run(0,70);
  const b=replay(t,opts);await b.run(80,160);
  assert.equal(b.requests.length,0);assert.equal(b.c.report().account.pending,1);
});
test('account includes fees, zero weeks, UTC losses, reservations and control consumption',async t=>{
  const {c,run}=replay(t);await run(0,69);
  const row=c.entries()[0],rows=Array.from({length:6},(_,i)=>{
    const r=structuredClone(row);
    for(const key of ['windowStart','close','observedAt'])r[key]+=900000*i;
    for(const key of ['worldMid','worldMid60Ago','btcNow','btc60Ago'])r[key].at+=900000*i;
    r.quote.quotedAt+=900000*i;r.quote.deadline+=900000*i;
    if(i!==0)r.label={finalized:true,side:'DOWN',settledAt:r.close+1};
    return r;
  });
  const a=paper(rows,w,w+14*86400000);
  assert.equal(a.pending,1);assert.equal(a.blocked,2);assert.deepEqual(a.counts,[3,0]);
  assert.ok(Math.abs(a.drawdown-3.03)<1e-8);
  assert.equal(controlRows([{...row,spotterProbability:.51},row])[0].spotterProbability,.51);
});
test('adapter remains isolated from execution',()=>{
  const source=readFileSync(new URL('./bot.mjs',import.meta.url),'utf8');
  const adapter=source.slice(source.indexOf('async function startP6'),source.indexOf('async function startP5B'));
  assert.match(adapter,/quoteOnly:true/);
  assert.doesNotMatch(adapter,/worldKeypair|userPublicKey|executeWorldTrade|signSolana|sendSolana|reserve\(/);
});
test('DOWN uses the NO mint and complementary probability',async t=>{
  const {c,step,requests}=replay(t,{model:()=>({...model,direction:'SHORT',modelUpProb:35,wsCvd:{...model.wsCvd,cvd1m:-1}})});
  for(let i=0;i<=68;i++)await step(i,{cb:99-i/1000,kr:99-i/1000});
  assert.equal(requests[0].outputMint,'N');
  assert.equal(c.report().recent[0].data.spotterProbability,.65);
  assert.equal(c.report().recent[0].status,'rejected'); // fixture deliberately returns YES
  assert.equal(c.report().coverage[0].samples,69);
});
test('custom loss ceiling and future settlement do not release reservations',async t=>{
  const {c,run}=replay(t,{limit:1});
  await run(0,85);assert.equal(c.report().phase,'risk_block');
  const a=replay(t);await a.run(0,70);
  const [row]=a.c.entries();
  row.label={side:'UP',finalized:true,settledAt:w+86400001};
  assert.equal(paper([row],w,w+86400000).pending,1);
  assert.equal(paper([row],w,w+86400001).pending,0);
});
