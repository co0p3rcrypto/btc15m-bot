// Synthetic unit tests. No live accounts, network calls, or downloaded caches.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {alignFunding,hold} from './carry.mjs';
import {quality,indexed} from './archive.mjs';
import {validateHistory} from './fetch.mjs';
import {sanitize} from './fetch-swaps.mjs';
import {metadata,summarizeTrades} from './fetch-consensus.mjs';
import {START,SPLIT,WEEK,worst,quoteProblem,intent,replay,signP,screen,qualifies} from './ledger.mjs';
import {fundingRanks,marketSignals} from './signals.mjs';
import {compareMarkets,externalMedian} from './consensus.mjs';
import {flowState} from './flow.mjs';
import {evaluatePairs} from './floors.mjs';
import {linkedMomentum,reselected} from './controls.mjs';
import {witness} from './review.mjs';

const quote=(ask=.45,qty=25)=>({bid:ask-.01,ask,askQty:qty});
const snapshot=(yes=.45,no=.56,slot=123)=>({yes:quote(yes),no:quote(no),mid:(1+yes-no)/2,spread:yes+no-1,slot});
const market=()=>Array.from({length:600},()=>snapshot());
const row=(t=START,up=true,props={})=>({t,up,settled:t+960,s:120,side:'yes',q:quote(),five:quote(),ten:quote(),...props});
const approx=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+' != '+b);
const positions=(n,win=false)=>Array.from({length:n},(_,i)=>row(START+i*900,win));

test('historical books require matching clock, slot and non-crossed valid offers',()=>{
  const b={yesMint:'A',noMint:'B',yes:[],no:[]};
  for(let i=0;i<5;i++){
    b.yes.push({ts:i,slotId:i,...quote()});
    b.no.push({ts:i,slotId:i,...quote(.56)});
  }
  b.no[0].bid=.9;b.yes[1].ask=null;b.no[2].slotId++;b.no.splice(3,1);
  const q=quality(),books=indexed(b,0,5,q);
  assert.deepEqual([q.missing,q.crossed,q.differentSlot,q.invalid,q.valid],[1,1,1,1,1]);
  approx(books[4].mid,.445);
  assert.equal(books[0],undefined);
  validateHistory(b,0,4);b.yes.push({...b.yes[4]});
  assert.throws(()=>validateHistory(b,0,4),/timestamp/);
});
test('first eligible ticket, stake size, price limit and refused future quote',()=>{
  const b=market();b[125]=undefined;
  const x=intent(b,120,'yes');
  assert.equal(x.five,null);
  assert.equal(quoteProblem(quote(.675)),'price');
  assert.equal(quoteProblem(quote(.15,5)),'depth');
  assert.equal(quoteProblem(quote(.45,NaN)),'depth');
  assert.equal(quoteProblem(quote(.14)),'price');
  assert.equal(intent(b,595,'yes'),null);
  assert.equal(replay([row(START,true,x)],START,SPLIT).refused.noQuote,1);
  assert.equal(replay([row(START,true,x)],START,SPLIT,{delay:10}).trades,1);
  assert.throws(()=>replay([row(),row()],START,SPLIT),/duplicate/);
  assert.throws(()=>replay([row(START,true,{settled:START+959})],START,SPLIT),/early/);
});
test('delay, price stress and quotes moving against the buyer fail closed',()=>{
  const r=replay([row(START,true,{five:quote(.464)}),row(START+900,true,{five:quote(.45,2)})],START,SPLIT);
  assert.equal(r.refused.drift,1);assert.equal(r.refused.depth,1);assert.equal(r.zero,13);
  const end=row(START,true,{s:594});
  assert.equal(replay([end],START,SPLIT,{delay:10}).refused.late,1);
  const price=quote(.67);
  assert.equal(replay([row(START,true,{q:price,five:price})],START,SPLIT,{extra:.01}).refused.price,1);
});
test('daily risk includes 1¢ reserve, midnight, losing weeks and untraded weeks',()=>{
  const a=replay(positions(8),START,SPLIT);
  assert.equal(a.trades,4);assert.equal(a.blocks.daily,4);
  approx(a.drawdown,4.04);approx(a.net,-4.04);assert.equal(a.zero,12);assert.equal(a.losing,1);
  const t=Math.ceil(START/86400)*86400;
  const b=replay([row(t-900,false,{settled:t+180}),row(t),row(t+900)],START,SPLIT,{limit:1.25});
  assert.equal(b.trades,1);assert.equal(b.blocks.daily,2);
  assert.equal(b.losses,1);approx(b.endingCash,22.49);
  const c=replay([row(t-900,true,{settled:t+180}),row(t),row(t+900)],START,SPLIT,{limit:1.25});
  assert.equal(c.trades,2);assert.equal(c.blocks.daily,1);
});
test('late labels release in time order, depleted accounts stay depleted',()=>{
  const a=replay([row(START,false,{settled:START+5000}),row(START+900,true)],START,SPLIT);
  const win=Math.floor(1e6/worst(.45))/1e6-1.01;
  approx(a.net,win-1.01);approx(a.drawdown,1.01);approx(a.ex5,-1.01/13);
  const xs=Array.from({length:30},(_,i)=>row(START+i*86400,false));
  const b=replay(xs,START,SPLIT);
  assert.equal(b.trades,23);assert.equal(b.blocks.funding,7);approx(b.endingCash,.27);
  assert.throws(()=>replay(xs,START,SPLIT,{limit:10}),/Invalid/);
});
test('no-trade rules fail and exact weekly signs include tied weeks',()=>{
  assert.equal(signP([1,2,0]),.25);assert.equal(signP(Array(13).fill(0)),1);
  const x=replay([],START,SPLIT);
  assert.equal(screen({base:x,stress:x}),false);
  assert.equal(qualifies({base:x,stress:x,slow:x}),false);
  const p=replay(positions(12,true),START,START+WEEK,{sideGuard:true});
  assert.equal(p.trades,10);assert.equal(p.blocks.side,2);
});
test('funding is short-positive, entry print excluded, basis and fees applied once',()=>{
  const H=3600000;
  const raw={start:H,end:2*H,spotBars:[[0,100,101,99],[H,110,111,105]],
    perpBars:[[0,102,103,101],[H,111,112,105]],funding:[1,2].map(h=>({coin:'BTC',time:h*H+10,fundingRate:h===1?'0.03':'0.001',premium:'0'}))};
  const x=hold(alignFunding(raw));
  approx(x.funding,.0011);approx(x.basis,.01);
  approx(x.fee,(100+110)*.0007/100+(102+111)*.00045/100);
  approx(x.net,x.funding+x.basis-x.fee-x.slippage);
  raw.funding.pop();assert.throws(()=>alignFunding(raw),/Missing/);
});
test('signals wait until one minute after the actual funding timestamp',()=>{
  const raw=Array.from({length:171},(_,i)=>({time:i*3600000+30,premium:i===170?-999:i}));
  const f=fundingRanks(raw);
  assert.equal(f(170*3600+60).d,1);assert.equal(f(170*3600+61).d,-1);
  assert.equal(f(173*3600+61),null);
  const b=market(),px=t=>50000+5*Math.cos(t);
  const x=marketSignals(b,START,px,()=>({d:1}));
  assert.equal(Object.keys(x).length,24);assert.equal(x['funding-all-120-follow'].side,'yes');
  assert.equal(x['funding-first-120-follow'],null);
});
test('anonymous swap tape excludes redemptions, wrong cash and cross-market contamination',()=>{
  const x={marketTicker:'X',kind:'swap',side:'buy_yes',blockTimestamp:9,
    inputAmount:'1000000',outputAmount:'2000000',signers:['synthetic'],
    inputMint:'CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH'};
  const a=sanitize(x,'X',0,900,'local');
  assert.deepEqual(a.slice(0,4),[9,'buy_yes',1e6,2e6]);
  assert.ok(!JSON.stringify(a).includes('synthetic'));
  assert.equal(sanitize({...x,kind:'redeem'},'X',0,900,'local'),undefined);
  assert.equal(sanitize({...x,inputMint:'other'},'X',0,900,'local'),undefined);
  assert.throws(()=>sanitize(x,'Y',0,900,'local'),/ticker/);
});
test('aggregate tied prints, do not use late ones or unconfirmed labels',()=>{
  const b=market(),memory=flowState();
  const swaps=[[21,'buy_yes',11e6,22e6,'a'],[21,'buy_no',10e6,20e6,'b'],[36,'sell_yes',11e6,22e6,'a']];
  const {entries,orders}=memory.decide(b,START,swaps);
  assert.equal(Object.keys(entries).length,20);
  assert.equal(entries['large-10-follow'].side,'no');assert.equal(entries['large-10-follow'].s,50);
  assert.equal(orders.length,2);
  const a=[[20,'buy_yes',1e6,2e6,'a']];
  for(let i=0;i<30;i++)memory.schedule([{key:'a',p:.5,d:1}],true,START+1000);
  assert.equal(memory.decide(b,START+900,a).entries['prior-30-follow'],null);
  assert.equal(memory.decide(b,START+1800,a).entries['prior-30-follow'].side,'yes');
});
test('book comparisons distinguish nominal gaps from actionable pairs and lost quotes',()=>{
  const a=market(),b=market();
  a[30]=snapshot(.45,.56);b[30]=snapshot(.64,.37);
  a[35]=undefined;
  b[40]=snapshot(.65,.36,987);
  const c={windows:0,sameSecond:0,compared:0,tooSmall:0,grossWindows:0,grossSeconds:0,afterCosts:0,costWindows:0,costRetained:0,grossRetained:0};
  evaluatePairs(a,b,'yes','no',c);
  assert.equal(c.grossWindows,1);assert.equal(c.afterCosts,1);assert.equal(c.costRetained,0);
  assert.equal(c.sameSecond-c.compared,1);
  const v=witness();
  v.observe({rows:[[25,'buy_yes',1000000,2000000]],skipped:0,missing:false},market(),{side:'yes',s:25});
  assert.equal(v.report().atEntry,1);approx(v.report().tradeMinusOffer[0].median,.05);
});
test('external trades are restricted to same contract and elapsed timestamps',()=>{
  const slug='btc-updown-15m-'+START;
  const e={slug,endDate:new Date((START+900)*1000).toISOString(),markets:[{conditionId:'id',description:'btc-usd-twap-60s',outcomes:'["Up","Down"]'}],eventMetadata:{priceToBeat:55555}};
  assert.equal(metadata(e,START).opening,55555);assert.equal(metadata({...e,slug:'x'},START),null);
  const sample=[47,48,49,50,51,73].map((s,i)=>({outcome:i%2?'Down':'Up',price:i%2?.35:.65,size:100,timestamp:START+s,condition_id:'id',event_slug:slug}));
  const p=summarizeTrades(sample,START,'id');
  approx(externalMedian(p,60,15,10),.65);
  assert.equal(externalMedian(p,60,15,20),null);
  const x=compareMarkets(market(),p,new Map());
  assert.equal(x['external-15-0.1'].side,'yes');assert.equal(x['external-15-0.1'].s,60);
  assert.equal(x['agreement-15-0.03'],undefined);
});
test('momentum uses closed candles and Grade A requires both directional changes',()=>{
  const b=market(),p=new Map();
  for(let j=-60;j<=3;j++)p.set(START+j*60,j===3?50200:50000);
  const x=linkedMomentum(b,START,50000,p);assert.equal(x.s,185);
  p.set(START+240,1);assert.deepEqual(linkedMomentum(b,START,50000,p),x);
  const calls=[{minute:2,dir:'LONG',spot:55000,spot60:54000}];
  assert.equal(reselected(b,calls),null);b[127]=snapshot(.55,.46);
  assert.equal(reselected(b,calls).side,'no');
});
test('registration 8 covers all families and cannot skip the spread requirement',()=>{
  const r=JSON.parse(readFileSync(new URL('../backtestinvented.json',import.meta.url)));
  assert.deepEqual(r.families.map(x=>x.design.length),[8,18,9]);
  for(const f of r.families){
    assert.deepEqual(f.tested.map(x=>x.name),f.candidates.slice(0,3));
    assert.ok(f.tested.every(x=>!x.pass||x.statisticalPass&&!x.spreadCheckPending));
  }
  assert.equal(r.tier,'chart_proxy');
});

test('forecast screen has 13 rules and always chooses the earliest eligible checkpoint',async()=>{
  const {forecastSignals}=await import('./forecast.mjs');
  const x=forecastSignals(market(),[[65,.8,.5,.5,-1,0],[305,.1,.90,.90,1,1]]);
  assert.equal(Object.keys(x).length,13);assert.equal(x['distribution-8'].s,65);
  assert.equal(x['distribution-8'].side,'yes');assert.equal(x['basket-1-catch'].side,'no');
  assert.equal(x['basket-5-reverse'].s,305);assert.equal(x['futures-8'].s,305);
});

test('sales actually use sized bids and deduct two fees, failures are held to settlement',async()=>{
  const {saleOutcome,saleSignals}=await import('./exits.mjs');
  const b=market(),predictions=new Float32Array(135).fill(NaN);
  predictions.set([.445,.22,.15]);
  const a=snapshot(.70,.31);a.yes.bidQty=5;
  b[85]=a;b[90]=a;
  const entries=saleSignals(b,predictions);
  assert.equal(Object.keys(entries).length,8);
  assert.ok(entries['repricing-30-3'].exit);
  assert.equal(entries['repricing-30-hold'].exit,undefined);
  const r=row(START,false,entries['repricing-30-3']);
  const x=replay([r],START,SPLIT,{sale:saleOutcome});
  assert.equal(x.sales,1);assert.equal(x.wins,1);
  approx(x.net,Math.floor(Math.floor(1e6/worst(.45))*(.69-.005)*.97)/1e6-1.02);
  const slow=replay([r],START,SPLIT,{sale:saleOutcome,delay:10});
  assert.equal(slow.missedSales,1);approx(slow.net,-1.01);
  a.yes.bidQty=.01;
  const small=replay([r],START,SPLIT,{sale:saleOutcome});
  assert.equal(small.missedSales,1);approx(small.net,-1.01);
  assert.equal(replay([row(START,true,entries['repricing-30-3'])],START,SPLIT,{sale:saleOutcome}).wins,1);
});

test('positioning has 16 directions, fixed release buffers and no replacements',async()=>{
  const {positioningSignals}=await import('./positioning.mjs');
  const a=market(),tape=Int8Array.of(1,0,-1,0,-1,1,0,0,0,1,1,-1,1,1,1,-1);
  const r=positioningSignals(a,tape);
  assert.equal(Object.keys(r).length,16);
  assert.equal(r['oi-low-60-follow'].side,'yes');
  assert.equal(r['positions-60-follow'].side,'no');
  assert.equal(r['positions-60-fade'].side,'yes');
  assert.equal(r['oi-low-360-follow'],null);
  assert.equal(r['peers-360-follow'].side,'no');
  assert.equal(positioningSignals(a,tape,true)['oi-low-60-follow'].side,'no');
  a[60]=snapshot(.5,.53);
  assert.equal(positioningSignals(a,tape)['oi-low-60-follow'],null);
});

test('an early related contract needs the same feed and strike, and waits for the lag',async()=>{
  const {sameReference,translate,maturitySignals}=await import('./maturity.mjs');
  const main={price:45000,feed:'btc'};
  assert.ok(sameReference(main,main,true));
  assert.ok(!sameReference(main,{price:45000,feed:'different'},false));
  assert.ok(!sameReference(main,{price:45001,feed:'btc'},true));
  assert.ok(sameReference(main,{price:45001,feed:'btc'},false));
  assert.equal(translate(.5,60,true),.5);
  const p=translate(.8,60,true);
  assert.ok(p>.5 && p<.8);
  const b=market(),short={book:[],ratio:1},hour={book:[],ratio:1.001};
  short.book[58]=snapshot(.90,.11);
  hour.book[58]=snapshot(.72,.29);
  const signals=maturitySignals(b,START,short,hour,()=>100);
  assert.equal(Object.keys(signals).length,10);
  assert.equal(signals['short-10'].s,60);
  assert.equal(signals['bound-6'].side,'yes');
  assert.equal(signals['hour-3'],null); // no estimate when return volatility is zero
  assert.equal(maturitySignals(b,START,short,null,()=>100,10)['short-3'],null);
  short.book[58].no.askQty=1;
  assert.equal(maturitySignals(b,START,short,null,()=>100)['short-3'],null);
});

test('opening metadata cannot expose closing price, other identity or future label',async()=>{
  const {opening}=await import('./fetch-openings.mjs');
  const item={ticker:'WXBTC5M-26JUL071915-5',openTime:1783451700,closeTime:1783452000,result:'yes',
    metadata:{open_price:'1000000000000000',feed_id_hex:'A'.repeat(64),close_price:'2000000000000000'}};
  assert.deepEqual(opening(item,'WXBTC5M'),[1783451700,{price:10000,feed:'a'.repeat(64)}]);
  assert.throws(()=>opening({...item,closeTime:item.closeTime+1},'WXBTC5M'));
  assert.equal(opening({...item,metadata:{}},'WXBTC5M')[1],null);
});
