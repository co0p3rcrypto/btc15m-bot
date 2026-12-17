import test from 'node:test';
import assert from 'node:assert/strict';
import {tickerAt} from '../../../world-quotes.mjs';
import {start,end} from './feeds.mjs';
import {worldError,externalError,intent,execution,observation} from './rules.mjs';
import {evaluate,checkEnd,movement} from './score.mjs';
import {settlement} from './settle.mjs';
const t=start,s=138;
function sample(t=start,s=138,j=0){
 const target=(t+s+j)*1000;
 const record=(data,time=target)=>({data,begin:time,received:time+350,date:new Date(time).toUTCString(),age:null});
 const world=record({ticker:tickerAt('WXBTC15M',t*1000).ticker,bid:.43,ask:.45,noBid:.55,noAsk:.57,strike:42000});
 const foxId=record({strike:42000,expiry:t+900},target-20000);
 const polyId=record({strike:null,expiry:t+900},target-20000);
 const fox=record({bid:.52,ask:.54,bs:50,as:60,ts:target-300});
 const poly=record({bid:.51,ask:.53,bs:50,as:60,ts:target-300});
 return {t,s,j,target,world,foxId,polyId,fox,poly};
}
function market(t=start,win=true){
 const book=[],frames={};
 for(const s of [138,198]){
  frames[s]={};
  for(const j of [0,5,10,15,30]){
   frames[s][j]=sample(t,s,j);
   book[s+j-1]={yes:{ts:t+s+j-1,ask:.45,askQty:10}};
  }
 }
 return {t,book,frames,label:{t,strike:42000,result:win?'yes':'no',settled:t+960}};
}
test('sealed, timely, uncached data only',()=>{
 assert.throws(()=>checkEnd(end*1000-1));checkEnd(end*1000);
 const x=sample();
 assert.equal(worldError(x),null);
 x.world.begin=x.target-1;assert.equal(worldError(x),'timing');
 x.world.begin=x.target+501;assert.equal(worldError(x),'timing');
 x.world.begin=x.target;x.world.received+=3000;assert.equal(worldError(x),'timing');
 x.world.received=x.target+500;x.world.age='1';assert.equal(worldError(x),'cached');
 x.world.age='0';x.world.date=new Date(x.target-4000).toUTCString();assert.equal(worldError(x),'httpDate');
});
test('reject future, stale, wrong strike, low depth and missing metadata',()=>{
 const row=sample();
 assert.equal(externalError(row,'poly'),null);
 row.fox.data.ts=row.fox.received+251;assert.equal(externalError(row,'fox'),'age');
 row.fox.data.ts=row.fox.received-3001;assert.equal(externalError(row,'fox'),'age');
 row.fox=sample().fox;row.foxId.data.strike+=.02;assert.equal(externalError(row,'fox'),'strike');
 row.polyId.data.strike=42200;assert.equal(externalError(row,'poly'),'strike');
 row.polyId.data.strike=null;row.poly.data.bs=1;assert.equal(externalError(row,'poly'),'depth');
 row.foxId=null;assert.equal(externalError(row,'fox'),'id_missing');
});
test('agreement uses the smaller estimated edge, checks the price and spread again',()=>{
 const init=sample(),trigger=sample(t,s,5);
 assert.equal(intent(init,trigger,'agreement').side,'yes');
 init.poly.data.bid=.45;init.poly.data.ask=.47;
 assert(!intent(init,trigger,'agreement'));
 assert(intent(init,trigger,'fox'));
 assert(Math.abs(observation(init,'agreement').yes-.46)<1e-12);
 trigger.world.data.bid=.42;assert(!intent(init,trigger,'fox'));
 trigger.world.data.bid=.44;trigger.world.data.ask=.46;assert(!intent(init,trigger,'fox'));
});
test('NO takes the complement of the higher estimate',()=>{
 const x=sample();
 x.fox.data.bid=.30;x.fox.data.ask=.32;x.poly.data.bid=.32;x.poly.data.ask=.34;
 assert.equal(observation(x,'agreement').no,1-.33);
 assert.equal(intent(x,sample(t,s,5),'agreement').side,'no');
});
test('depth is checked at the last complete second, never forward-filled',()=>{
 const w=market(),f=w.frames[s],o=intent(f[0],f[5],'agreement');
 assert.equal(execution(o,f[10],w.book).ask,.45);
 w.book[s+9].yes.askQty=2;assert.equal(execution(o,f[10],w.book).error,'depth');
 w.book[s+9].yes.ask=.44;assert.equal(execution(o,f[10],w.book).error,'mismatch');
 w.book[s+10]=w.book[s+9];delete w.book[s+9];assert.equal(execution(o,f[10],w.book).error,'noArchive');
 assert.equal(execution(o,f[10],w.book,{ignoreDepth:true}).ask,.45);
});
test('no second order when the first rejects, no reserve release before finalization',()=>{
 const m=market();
 delete m.book[s+9];
 const a=evaluate([m],'agreement',end*1000);
 assert.equal(a.attempted,1);assert.equal(a.refused.noArchive,1);assert.equal(a.resolved,0);
 const w=Array.from({length:6},(_,j)=>market(t+900*j));
 for(const z of w.slice(0,4))z.label=null;
 const b=evaluate(w,'agreement',end*1000);
 assert.equal(b.outstanding.length,4);assert.equal(b.refused.daily,2);assert.equal(b.downside,-4.04);
 assert.equal(b.minFree,19.46);
});
test('settlement losses count even across a UTC boundary, calendar halves include zero',()=>{
 const seq=Array.from({length:6},(_,j)=>market(t+9*900+900*j,false));
 const a=evaluate(seq,'agreement',end*1000);
 assert.equal(a.resolved,4);assert.equal(a.refused.daily,2);assert.equal(a.net,-4.04);
 assert.deepEqual(a.halves,[-4.04,0]);
 assert.equal(a.drawdown,4.04);
 const b=market(t+900);b.label.settled=end+80;
 assert.equal(evaluate([b],'fox',end*1000).outstanding.length,1);
});
test('movement counts contracts once irrespective of number of quotes',()=>{
 const w=market(),b=market(t+900);
 delete b.frames[198];
 b.frames[s][30].world.data={...b.frames[s][30].world.data,bid:.47,ask:.49,noBid:.51,noAsk:.53};
 const a=movement([w,b],'agreement');
 assert.equal(a.markets,2);assert.equal(a.pairs,3);
 assert(Math.abs(a.signedChange-.02)<1e-10);
});
test('settlement needs the correct market, feed, timestamps and result',()=>{
 const m={ticker:tickerAt('WXBTC15M',t*1000).ticker,openTime:t,closeTime:t+900,closedAt:t+901,updatedAt:t+950,
  status:'finalized',result:'yes',rulesPrimary:{tokens:{source:{value:'Chainlink BTC/USD 60-second time-weighted average'}}},
  metadata:{open_price:42000e11,close_price:42001e11}};
 assert.equal(settlement(t,m).settled,t+1010);
 assert.throws(()=>settlement(t,{...m,result:'no'}));
 assert.equal(settlement(t,{...m,status:'active'}),null);
});
test('identity sensitivity never relaxes the order book or uses pre-open metadata',()=>{
 const r=sample(),id=r.polyId;
 id.age='80';id.date=new Date(id.begin-80000).toUTCString();
 assert.equal(externalError(r,'poly',true),'identity');
 id.data.strike=42000;
 assert.equal(externalError(r,'poly'),'identity');
 assert.equal(externalError(r,'poly',true),null);
 r.poly.age='1';assert.equal(externalError(r,'poly',true),'cached');
 r.poly.age=null;id.date=new Date((t-1)*1000).toUTCString();id.age='119';
 assert.equal(externalError(r,'poly',true),'identity');
 id.date=new Date(id.begin-80000).toUTCString();id.age='80';id.data.strike=42000.02;
 assert.equal(externalError(r,'poly',true),'strike');
});
