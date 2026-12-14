import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import core from './quant-core.cjs';
const html=fs.readFileSync(new URL('legacy.html',import.meta.url),'utf8');
const script=html.split('/*__QC_S__*/')[1].split('/*__QC_E__*/')[0];
const browser=vm.runInNewContext('const O=new Intl.DateTimeFormat(),k=O;'+script+';({createOosReplay:__oosFactory,Me})');
const sp={windowTime:900,remMins:12,ptb:100,close:101,e50:99,e9:101,e21:100,ptbZ:.4,
  votes:[1,1,1,1,-1],reversals:5,actualUp:true,regime:'EXPAND',cvdNorm:.4,cvdN5:.3};
const cfg={up:{ptbZ:.2,ema:'trend'},dn:{ptbZ:.2,ema:'trend'}};
for(const [name,engine] of Object.entries({node:core,inline:browser})){
 const replay=opts=>engine.createOosReplay('hyper',opts);
 test(name+' first passing sample wins, including a losing trade',()=>{
   const x=replay();
   assert.equal(x.first({...sp,ptbZ:1},.85,cfg),null);
   assert.equal(x.first({...sp,remMins:10,actualUp:false},.75,cfg).dir,'LONG');
   assert.equal(x.first({...sp,remMins:7},.84,cfg),null);
   assert.equal(x.first({...sp,windowTime:1800},.75,cfg).dir,'LONG');
 });
 test(name+' five minutes inclusive, stricter settings honored',()=>{
   const x=replay({minRemMins:1});
   assert.deepEqual([...x.minutes],[3,5,8]);
   assert.equal(x.first({...sp,remMins:4},.8,cfg),null);
   assert.ok(x.first({...sp,remMins:5},.8,cfg));
   assert.deepEqual([...replay({minRemMins:8}).minutes],[3,5]);
   assert.equal(replay({minRemMins:8}).first({...sp,remMins:7},.8,cfg),null);
   assert.deepEqual([...engine.createOosReplay('late').minutes],[10]);
 });
 test(name+' Grade A, regime, side, price and bias gates',()=>{
   for(const patch of [{reversals:6},{votes:[1,1,1]},{cvdNorm:0},{e50:102},{isStale:true},{close:99}])
     assert.equal(replay().first({...sp,...patch},.8,cfg),null);
   assert.equal(replay({biasAlignment:true}).first({...sp,e9:99},.8,cfg),null);
   assert.equal(replay({sideMode:'short'}).first(sp,.8,cfg),null);
   assert.equal(replay({maxShareCents:60}).first(sp,.8,cfg),null);
   assert.equal(replay().first(sp,.51,cfg),null);
   assert.equal(replay().first({...sp,close:99,e50:100,ptbZ:-.4,cvdNorm:-.4,cvdN5:-.3,
    votes:[-1,-1,-1,-1]},.25,cfg).dir,'SHORT');
 });
}
test('both trainers replay closed bars and count eligible markets exactly once',()=>{
 let price=95000,seed=31337;
 const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
 const bars=Array.from({length:3000},(_,i)=>{
   const open=price;price+=(rand()-.5)*60;
   return {time:1710000000+i*60,open,close:price,high:Math.max(open,price)+4,low:Math.min(open,price)-4,volume:1+rand()*3};
 });
 const opts={minRemMins:5,maxShareCents:70,biasAlignment:false,sideMode:'both'};
 const server=core.runWalkForwardTrainOnBars(bars,'hyper',null,opts);
 const gen=browser.Me(bars,'hyper',null,opts);
 let step;do{step=gen.next()}while(!step.done);
 for(const r of [server,step.value]){
   assert.ok(r);
   const stats=r.learnStats;
   assert.equal(stats.windows,r.execCheap.n);
   assert.equal(stats.windows,stats.upTotal+stats.dnTotal);
   assert.equal(stats.windows,r.cvReport.oosByRegime.reduce((n,x)=>n+x.calls,0));
   assert.equal(new Set(r.windowHistory.map(w=>w.windowTime)).size,r.windowHistory.length);
   assert.ok(r.windowHistory.every(w=>w.remMins>=5));
   assert.equal(r.cvReport.testSamples,(r.cvReport.windows-Math.floor(.78*r.cvReport.windows)-1)*3);
 }
});
