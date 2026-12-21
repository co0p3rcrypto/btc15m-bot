import test from 'node:test';
import assert from 'node:assert/strict';
import {createScanner} from './scanner.mjs';
import {tickerFor} from './world-shadow.mjs';
function setup(){
 const t=1800000000, x={ms:t*1000,side:'UP',worst:.70,valid:true};
 const market={ticker:tickerFor(t/900),openTime:t,closeTime:t+900,status:'active',
 accounts:{cash:{isInitialized:true,marketLedger:'l',yesMint:'y',noMint:'n'}},
 yesBid:.5,yesAsk:.51,noBid:.49,noAsk:.5,metadata:{open_price:50000*1e11},yesSubTitle:'Price to beat: $50,000'};
 const api={market:async()=>market,sample:async(a,t,side,mint)=>{
 const q={t,side,mint,valid:x.valid,ask:.60,worst:x.worst,ts:Math.floor(x.ms/1000)};
 x.after?.();return q;}};
 return Object.assign(x,{market},createScanner({api,file:':memory:',cash:'cash',now:()=>x.ms,spot:()=>50001,signal:()=>x.side?{side:x.side,holdMs:1000}:null}));
}
test('hold, inclusive cap, expiry, locked side and official settlement',async()=>{
 const x=setup();await x.tick();assert.equal(x.snapshot().recent,0);
 x.ms+=1000;await x.tick();assert.equal(x.snapshot().live.direction,'UP');
 x.ms+=5000;assert.equal(x.snapshot().live,null);
 await x.tick();assert.equal(x.snapshot().recent,1);
 x.side='DOWN';await x.tick();assert.equal(x.snapshot().live,null);
 x.ms+=960000;Object.assign(x.market,{status:'finalized',result:'yes'});
 await x.settle();assert.equal(x.snapshot().wins,1);
});
test('fail closed on price, invalid book, lost grade and late response',async()=>{
 for(const mutate of [x=>x.worst=.70001,x=>x.valid=false,x=>x.after=()=>x.side=null,x=>x.after=()=>x.ms+=1000]){
  const x=setup();x.ms+=599000;mutate(x);await x.tick();x.ms+=1000;await x.tick();
  assert.equal(x.snapshot().recent,0);
 }
});
