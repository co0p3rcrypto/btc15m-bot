import test from 'node:test';
import assert from 'node:assert/strict';
import {client} from '../../../world-forward.mjs';
const mint='A'.repeat(44),t=1800000000,now=(t+320)*1000;
const quote={inputMint:'CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH',outputMint:mint,inAmount:'1000000',outAmount:'2000000',otherAmountThreshold:'1940000',slippageBps:300,isNativePredictionMarketOutput:true};
function book(age=0,yesMint=mint){
 const row={ts:t+320-age,slotId:4,ask:.5,bid:.48,askQty:10};
 return {status:'active',yesMint,yes:row,no:row};
}
test('pinned signal overlaps requests without a second quote',async ctx=>{
 ctx.mock.timers.enable({apis:['Date'],now});
 const calls=[],resolvers=[];
 const api=client('fixture',(url,opts)=>{
  assert.equal(opts.cache,'no-store');
  calls.push(new URL(url).hostname);
  return new Promise(resolve=>resolvers.push(()=>resolve(Response.json(url.includes('quote-api')?quote:book()))));
 });
 const result=api.sample('BTC',t,'yes',mint);
 assert.deepEqual(calls.sort(),['api.world.xyz','quote-api.world.xyz']);
 resolvers.forEach(f=>f());const q=await result;
 assert(q.valid&&q.parallel);assert.equal(q.captureVersion,2);
});
test('stale at receipt is refused even if fresh at book read',async ctx=>{
 ctx.mock.timers.enable({apis:['Date'],now});
 const api=client('fixture',async url=>{
  if(url.includes('quote-api')){ctx.mock.timers.tick(1200);return Response.json(quote)}
  return Response.json(book(3));
 });
 assert.equal((await api.sample('BTC',t,'yes')).valid,false);
});
test('pinned token mismatch cannot become a paper buy',async()=>{
 const api=client('fixture',async url=>Response.json(url.includes('quote-api')?quote:book(0,'B'.repeat(44))));
 await assert.rejects(api.sample('BTC',t,'yes',mint));
});
test('parallel quote failure is not retried',async ctx=>{
 ctx.mock.timers.enable({apis:['Date'],now});let n=0;
 const api=client('fixture',async url=>{
  if(url.includes('quote-api')){n++;throw Error('offline')}
  return Response.json(book());
 });
 await assert.rejects(api.sample('BTC',t,'yes',mint),/offline/);assert.equal(n,1);
});
test('a refreshed book cannot postdate a parallel quote',async ctx=>{
 ctx.mock.timers.enable({apis:['Date'],now});
 let requests=0;
 const api=client('fixture',async url=>{
  if(url.includes('quote-api'))return Response.json(quote);
  if(++requests===1)return Response.json(book(9));
  await new Promise(r=>setImmediate(r));ctx.mock.timers.tick(1500);
  return Response.json(book(-1));
 });
 const sample=await api.sample('BTC',t,'yes',mint);
 assert.equal(sample.valid,false);assert.equal(requests,2);
});

test('one stalled control leaves the other usable with one shared book',async ctx=>{
 ctx.mock.timers.enable({apis:['Date'],now});
 const noMint='B'.repeat(44),shared={};
 let books=0,quotes=0,rejectYes;
 const api=client('fixture',async url=>{
  if(!url.includes('quote-api')){books++;return Response.json({...book(),noMint})}
  quotes++;
  if(new URL(url).searchParams.get('outputMint')===mint)return new Promise((_,reject)=>{rejectYes=reject});
  return Response.json({...quote,outputMint:noMint});
 });
 const yes=api.sample('BTC',t,'yes',mint,now,shared);
 const no=await api.sample('BTC',t,'no',noMint,now,shared);
 assert(no.valid&&no.sharedBook);assert.equal(no.mint,noMint);
 rejectYes(new Error('timeout'));await assert.rejects(yes,/timeout/);
 assert.equal(books,1);assert.equal(quotes,2);
});
test('late capture cannot renew the four-second budget',async ctx=>{
 ctx.mock.timers.enable({apis:['Date'],now});
 let calls=0;
 const api=client('fixture',async url=>{
  calls++;ctx.mock.timers.tick(200);
  return Response.json(url.includes('quote-api')?quote:book());
 });
 await assert.rejects(api.sample('BTC',t,'yes',undefined,now-4000),/deadline/);
 assert.equal(calls,0);
 await assert.rejects(api.sample('BTC',t,'yes',undefined,now-3900),/deadline/);
 assert.equal(calls,1);
});
