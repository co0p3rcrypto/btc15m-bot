import test from 'node:test';
import assert from 'node:assert/strict';
import {createScanner} from './scanner.mjs';
import {tickerFor} from './world-shadow.mjs';
function setup(){
 const t=1800000000, x={ms:t*1000,side:'UP',worst:.70,valid:true};
 const market={ticker:tickerFor(t/900),openTime:t,closeTime:t+900,status:'active',
 accounts:{cash:{isInitialized:true,marketLedger:'l',yesMint:'y',noMint:'n'}},
 yesBid:.5,yesAsk:.51,noBid:.49,noAsk:.5,metadata:{open_price:50000*1e11},yesSubTitle:'Price to beat: $50,000'};
 const alerts=[];
 const api={orderbook:async()=>({status:'active',yesMint:'y',noMint:'n',[x.bookSide||'yes']:{ts:Math.floor(x.ms/1000)-(x.lag||0),bid:x.bid,ask:.75,bidQty:x.qty}}),market:async()=>market,sample:async(a,t,side,mint)=>{
 const q={t,side,mint,valid:x.valid,ask:x.ask??.60,n:2100000,worst:x.worst,ts:Math.floor(x.ms/1000)};
 x.after?.();return q;}};
 return Object.assign(x,{market,alerts},createScanner({api,onCall:a=>alerts.push(a),file:':memory:',cash:'cash',now:()=>x.ms,spot:()=>50001,signal:()=>x.side?{side:x.side,holdMs:1000}:null}));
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
for(const side of ['UP','DOWN'])test('scalp '+side+' uses fresh sell depth after entry even inside final five minutes',async()=>{
 const x=setup();x.side=side;x.bookSide=side==='UP'?'yes':'no';
 await x.tick();x.ms+=1000;await x.tick();assert.equal(x.snapshot().trade,undefined);
 x.ask=.49;x.worst=.50;x.ms+=4000;await x.tick();
 assert.equal(x.alerts[1].entry,true);assert.equal(x.snapshot().recent,1);
 x.side=null;x.ms+=600000;x.bid=.69;x.qty=3;await x.watch();
 assert.equal(x.snapshot().trade.hit,null);
 x.bid=.70;x.qty=2;await x.watch();assert.equal(x.snapshot().bid,null);
 x.qty=3;x.lag=5;await x.watch();assert.equal(x.snapshot().trade.hit,null);
 x.lag=0;await x.watch();await x.watch();assert.equal(x.alerts.length,3);
 assert.equal(x.snapshot().trade.exitBid,.70);assert.equal(x.alerts[2].direction,side);
 x.ms+=4000;assert.equal(x.snapshot().bid,null);
 x.ms+=300000;assert.equal(x.snapshot().trade,undefined);
});
test('history includes a scalp once beside its standard call',async()=>{
 const x=setup();x.ask=.49;x.worst=.50;await x.tick();x.ms+=1000;await x.tick();
 assert.equal(x.history().length,1);assert.equal(x.history()[0].entry,x.ms);
});
