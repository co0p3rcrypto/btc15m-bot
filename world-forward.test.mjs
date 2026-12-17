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
