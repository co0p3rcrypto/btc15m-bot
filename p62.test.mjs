import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {variants,filters,dailyLimit} from './p62.mjs';
import {account,createLab} from './p61.mjs';
import {tickerFor,bookFrom} from './world-shadow.mjs';
const base={move:1,priorMove:2,regime:'CHOP',mid:.70,prob:.65,fadePrice:.25,change:.02};
test('6.2 fixed filters distinguish overreaction, slowing, trend and stale inputs',()=>{
  const check=x=>filters({...base,...x});
  for(const price of [.1,.4])assert.ok(check({fadePrice:price})['MR filtered']);
  for(const price of [.099,.401])assert.ok(!check({fadePrice:price})['MR filtered']);
  assert.ok(check({priorMove:null}).Overreaction);
  assert.ok(!check({priorMove:null,prob:.7})['MR filtered']);
  assert.ok(!check({regime:'TREND'})['MR filtered']);
  assert.ok(check({change:0})['Filtered + lag']);
  assert.ok(!check({change:0})['MR control']);
  assert.ok(!Object.values(check({change:null})).some(Boolean));
});
test('6.2 combination shares window and fee-inclusive daily budget',()=>{
  const r=Array.from({length:5},(_,i)=>({win:i*900000,at:i*900000+120000,reason:'eligible',side:'UP',price:.32,
    label:{side:'DOWN',finalized:true,settledAt:(i+1)*900000+100}}));
  r.splice(1,0,{...r[0],at:180000,side:'DOWN'});
  for(const [name,n] of [['Filtered + lag',4],['Lower limit',2]]){
    const a=account(r,0,5000000,5000000,dailyLimit(name));
    assert.equal(a.losses,n);assert.equal(a.wins,0);assert.equal(a.blocked,5-n);
  }
});
test('6.2 paper lab fades a sustained overreaction with no DFlow and keeps first finality',t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  let now=0;
  const lab=createLab(db,()=>now,5,70,5),ticks=[],books=[];
  const raw={ticker:tickerFor(0),openTime:0,closeTime:900,status:'active',
    accounts:{cash:{isInitialized:true,marketLedger:'ledger',yesMint:'Y',noMint:'N'}},
    yesSubTitle:'Price to beat: $100',metadata:{open_price:1e13},noBid:.28,noAsk:.3};
  for(let i=0;i<80;i++){
    now=i*1000;
    ticks.push({at:now,cbAt:now,krAt:now,cb:101+i/100,kr:101+i/100});
    books.push(bookFrom({...raw,yesBid:i<60?.61:.70,yesAsk:i<60?.63:.72},0,'cash',101,now));
    lab.observe(now,ticks,books,()=>({grade:'A',gateArmed:true,direction:'LONG',modelUpProb:63,regime:'CHOP'}));
  }
  const read=()=>lab.report().study.strategies.find(s=>s.name==='Lower limit');
  assert.equal(read().pending,1);assert.equal(read().recent[0].side,'DOWN');
  now=901000;
  lab.finalize({...raw,status:'finalized',result:'no',yesRedemptionValue:0});
  assert.equal(read().wins,1);
  assert.equal(createLab(db,()=>now,5,70,5).report().study.start,0);
});
test('6.2 historical control matches 6.1 and W/L reconciles at every week',()=>{
  const load=n=>JSON.parse(readFileSync(new URL('./backtest'+n+'.json',import.meta.url)));
  const d=load(62),old=load(61).strategies.find(s=>s.name==='Mean reversion');
  assert.deepEqual(d.strategies.map(s=>s.name),variants);
  assert.deepEqual(d.strategies[0].weekly,old.weekly);
  assert.equal(d.strategies[0].curve[4].mean,old.stress);
  for(const a of d.strategies){
    assert.equal(a.counts.length,13);assert.equal(a.curve.length,9);
    assert.equal(a.wins+a.losses,a.trades);
    assert.equal(a.weeklyWins.reduce((x,y)=>x+y),a.wins);
    assert.equal(a.bands.reduce((x,y)=>x+y.n,0),a.trades);
    assert.equal(a.curve[0].mean,a.mean);
    assert.ok(a.depletion.every(x=>x>=0&&x<=1));
  }
  assert.equal(d.walk.chosen.length,8);
});
