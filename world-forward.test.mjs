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
