import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {bounds,client,ledger,startForward} from './world-forward.mjs';
const mint='A'.repeat(44),cash='CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH';
const q={inputMint:cash,outputMint:mint,inAmount:'1000000',outAmount:'2000000',otherAmountThreshold:'1940000',slippageBps:300,isNativePredictionMarketOutput:true};
test('strict quote bounds and transaction rejection',()=>{
 assert.equal(bounds(q,mint).min,1940000);
 for(const patch of [{transaction:'signed'},{outputMint:'bad'},{inAmount:'10'},{minOutAmount:2000000},{slippageBps:301},{otherAmountThreshold:1939999},{isNativePredictionMarketOutput:false}])
  assert.throws(()=>bounds({...q,...patch},mint));
 assert.throws(()=>startForward({key:'test',dir:'.',autoTrade:true}));
});
test('key only goes to fixed World hosts, no wallet, no redirects',async()=>{
 const calls=[];
 const api=client('private',async(url,opts)=>{
  const u=new URL(url);calls.push(u.host);
  assert.equal(opts.headers['x-api-key'],'private');assert.equal(opts.redirect,'error');
  assert(!url.includes('private'));assert(!u.searchParams.has('userPublicKey'));
  const row={ts:Math.floor(Date.now()/1000),slotId:3,bid:.48,ask:.49,askQty:5};
  return Response.json(calls.length===1?{yesMint:mint,status:'active',yes:row,no:{...row,bid:.52,ask:.51}}:q);
 });
 const sample=await api.sample('BTC',Math.floor(Date.now()/900000)*900,'yes');
 assert.equal(sample.valid,false);assert.deepEqual(calls,['api.world.xyz','quote-api.world.xyz']);
});
test('restart, reservations, settlement and shared gross loss limit',()=>{
 const dir=mkdtempSync(join(tmpdir(),'world-paper-')),file=join(dir,'ledger.sqlite');
 let db=ledger(file);
 const buy=(i,patch={})=>db.buy('BTC/'+i,{a:'BTC',t:i,side:'yes',valid:true,min:2000000,worst:.5,ask:.48,received:i*1000,...patch},.49);
 try{
  assert(!buy(0,{valid:false}));assert(!buy(0,{ask:.51}));assert(!buy(0,{min:1200000,worst:1/1.2}));
  assert(buy(0));db.close();db=ledger(file);assert(!buy(0));
  for(const i of [900,1800,2700])assert(buy(i));
  assert(!buy(3600));assert.equal(db.status().locked,4040000);
  db.save('result/BTC/0',{at:4000000,side:'no'});
  assert(!buy(4500));assert.equal(db.status().bank,22490000);
  assert(buy(86400));assert.equal(db.status(86400000).loss,0);
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
test('late trigger publication keeps the original reference and the exact same query',async()=>{
 const t=Math.floor(Date.now()/1000)-185;
 const urls=[];
 const api=client('private',async url=>{
  urls.push(url);
  const rows=[{ts:t+180,slotId:2,bid:.40,ask:urls.length===1?.47:.44,askQty:10}];
  if(urls.length>1)rows.push({ts:t+185,slotId:3,bid:.42,ask:.45,askQty:12});
  return Response.json({yesMint:'a',noMint:'b',yes:rows,no:rows});
 });
 const {book}=await api.history('SOL',t,180);
 assert.equal(urls.length,2);assert.equal(urls[0],urls[1]);
 assert.equal(book(t,180).yes.ask,.47);assert.equal(book(t,185).yes.ask,.45);
});
test('crossed trigger never replaced with a later version',async()=>{
 let requests=0;
 const api=client('private',async()=>{
  requests++;
  const rows=[{ts:180,slotId:1,bid:.4,ask:.5},{ts:185,slotId:2,bid:.6,ask:.5}];
  return Response.json({yesMint:'a',noMint:'b',yes:rows,no:rows});
 });
 await assert.rejects(api.history('SOL',0,180),/trigger unavailable/);
 assert.equal(requests,1);
});
test('dashboard returns recent quotes newest first without mint or private order details',()=>{
 const db=ledger(':memory:');
 try{
  for(let i=0;i<14;i++)db.save('quote/'+i,{a:'BTC',received:i,mint:'secret',valid:true});
  db.save('error/one',{});
  const r=db.summary();
  assert.equal(r.bank,23500000);assert.equal(r.rows.length,12);
  assert.equal(r.rows[0].received,13);assert.equal(r.quotes,14);assert.equal(r.errors,1);
  assert(!JSON.stringify(r).includes('secret'));
 }finally{db.close();}
});
import {checksDue,studySeconds} from './world-forward.mjs';
test('three-day diagnostic never schedules a fourth day, including after restart',()=>{
 const start=1797545700;
 assert.equal(studySeconds,259200);
 for(const [s,count] of [[-1,0],[186,0],[187,1],[307,2],[427,3],[86400,288],[259200,864],[604800,864]])
  assert.equal(checksDue(start,start+s),count);
});
test('stale book refresh is bounded, pinned to mint and never retries the quote',async()=>{
 for(const mode of ['fresh','stale','mint','slot','depth','expired','high']){
  const now=Date.now(),t=Math.floor(now/900000)*900-900;
  let books=0,quotes=0;
  const api=client('test',async(url,opts)=>{
   if(url.startsWith('https://quote-api.world.xyz/')){quotes++;return Response.json(q)}
   const retry=++books===2;
   assert(books<=2);
   if(retry){
    assert.equal(opts.cache,'no-store');assert.equal(opts.headers['cache-control'],'no-cache');
    assert(new URL(url).searchParams.has('_'));
   }
   const row={ts:Math.floor(now/1000)-(!retry||mode==='stale'?9:0),slotId:4,bid:.4,ask:mode==='high'?.69:.48,askQty:retry&&mode==='depth'?1:5};
   if(mode==='expired'&&retry)throw Error('timeout');
   return Response.json({status:'active',yesMint:retry&&mode==='mint'?'B'.repeat(44):mint,yes:row,no:{...row,slotId:mode==='slot'?5:4}});
  });
  if(['mint','expired'].includes(mode)){
   await assert.rejects(api.sample('BTC',t,'yes'));assert.equal(quotes,0);
  }else{
   const r=await api.sample('BTC',t,'yes');
   assert.equal(r.valid,['fresh','high'].includes(mode));assert.equal(quotes,1);
   assert.equal(r.refresh.ts,Math.floor(now/1000)-9);
  }
  assert.equal(books,2);
 }
});
test('refresh cannot reset the original time budget or bypass rate limiting',async t=>{
 const now=1797582018000,open=1797581700;
 t.mock.timers.enable({apis:['Date'],now});
 let calls=0;
 const api=client('test',async()=>{
  calls++;
  t.mock.timers.tick(1400);
  if(calls===3)return Response.json(q);
  const row={ts:Math.floor(Date.now()/1000)-(calls===1?9:0),slotId:3,bid:.48,ask:.49,askQty:5};
  return Response.json({status:'active',yesMint:mint,yes:row,no:row});
 });
 const result=await api.sample('BTC',open,'yes');
 assert.equal(result.received-result.begin,4200);
 assert.equal(result.valid,false);
 let hits=0;
 const limited=client('test',async()=>{
  if(++hits===1)return Response.json({status:'active',yesMint:mint,yes:{ts:open+310}});
  return new Response(null,{status:429});
 });
 await assert.rejects(limited.sample('BTC',open,'yes'),/HTTP 429/);
 await assert.rejects(limited.sample('BTC',open,'yes'),/paused/);
 assert.equal(hits,2);
});
test('continuous paper service resumes the original ledger beyond 72 hours',()=>{
 const dir=mkdtempSync(join(tmpdir(),'world-resume-')),file=join(dir,'world-forward.sqlite');
 const start=Math.floor(Date.now()/900000)*900-4*86400;
 const before=ledger(file);
 before.save('start',start);before.save('check/BTC/'+start+'/300',{at:start*1000});before.close();
 let recorder;
 try{
  recorder=startForward({key:'fixture',dir,continuous:true});
  const snap=recorder.snapshot();
  assert.equal(snap.start,start);assert.equal(snap.end,null);
  assert.equal(snap.continuous,true);assert.equal(snap.captureVersion,2);
  assert.equal(snap.checks,1);assert(snap.expected>=1152);
  assert.equal(checksDue(start,start+studySeconds+187,true),865);
  assert.equal(checksDue(start,start+studySeconds+187),864);
  assert.throws(()=>startForward({key:'fixture',dir,continuous:true,autoTrade:true}));
 }finally{recorder?.stop();recorder?.db.close();rmSync(dir,{recursive:true,force:true});}
});
test('late reference and trigger do not replace already observed seconds',async()=>{
 const t=Math.floor(Date.now()/1000)-185;
 let calls=0;
 const api=client('private',async()=>{
  calls++;
  const rows=calls===1?[]:[{ts:t+180,slotId:2,bid:.4,ask:calls===2?.47:.5,askQty:10}];
  if(calls===3)rows.push({ts:t+185,slotId:3,bid:.4,ask:.46,askQty:10});
  return Response.json({yesMint:'a',noMint:'b',yes:rows,no:rows});
 });
 const {book}=await api.history('SOL',t,180);
 assert.equal(calls,3);assert.equal(book(t,180).yes.ask,.47);
 assert.equal(book(t,185).yes.ask,.46);
});
test('bar collection retries a transient failure but respects rate limits',async t=>{
 const {bars}=await import('./world-forward.mjs');
 const time=Math.floor(Date.now()/1000)-1;
 let calls=0;
 t.mock.method(globalThis,'fetch',async()=>{
  calls++;
  if(calls===1)return new Response(null,{status:503});
  if(calls===2)return Response.json([[time*1000,0,0,0,1,5,time*1000+999,0,0,1]]);
  return new Response(null,{status:429});
 });
 assert.equal((await bars('BTC',time,1,1)).length,1);
 await assert.rejects(bars('BTC',time,1,1),{name:'BarHTTP'});
 assert.equal(calls,3);
});
