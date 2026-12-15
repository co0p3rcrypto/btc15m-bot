import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {account,createLab,rules} from './p61.mjs';
import {tickerFor,bookFrom} from './world-shadow.mjs';
const start=Date.UTC(2026,11,21),week=604800000;
const sample=(i,side)=>({win:start+i*900000,at:start+i*900000+90000,price:.5,side:'UP',reason:'eligible',
  label:side?{side,finalized:true,settledAt:start+i*900000+901000}:null});
test('W/L counts only finalized entries, retains inactive weeks and rejects duplicates',()=>{
  const rows=[sample(0,'UP'),sample(0,'DOWN'),sample(1,'DOWN'),sample(2),{...sample(3,'UP'),reason:'price cap'}];
  const r=account(rows,start,start+2*week,start+2*week);
  assert.deepEqual([r.wins,r.losses,r.pending,r.pnl],[1,1,1,-.02]);
  assert.deepEqual(r.weeklyWins,[1,0]);assert.deepEqual(r.counts,[2,0]);
  assert.equal(r.available,22.47);
});
test('loss guard includes costs and held stakes, profits cannot reset it',()=>{
  const a=account([sample(0),sample(1,'UP'),...[2,3,4,5].map(i=>sample(i,'DOWN'))],start,start+week,start+week);
  assert.deepEqual([a.blocked,a.losses,a.wins,a.pending],[1,3,1,1]);
});
test('5B first checkpoint and all weekly totals reconcile with the saved report',()=>{
  const d=JSON.parse(readFileSync(new URL('./backtest61.json',import.meta.url)));
  assert.equal(d.strategies.length,9);
  for(const a of d.strategies){
    assert.equal(a.counts.length,13);assert.equal(a.weeklyWins.length,13);
    assert.equal(a.wins+a.losses,a.trades);
    assert.equal(a.weeklyWins.reduce((n,x)=>n+x,0),a.wins);
    assert.equal(a.counts.reduce((n,x)=>n+x,0),a.trades);
    assert.ok(Math.abs(a.weekly.reduce((n,x)=>n+x,0)-a.pnl)<1e-6);
    assert.ok(a.low>=0);
  }
  const lag=d.strategies.find(r=>r.name==='5B lag3');
  assert.deepEqual([lag.trades,lag.wins,lag.losses],[99,65,34]);
});
test('synthetic World books log sustained signals, rejects and final outcomes without DFlow',t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  let now=start;
  const lab=createLab(db,()=>now,5,70,5),books=[],ticks=[];
  const raw={ticker:tickerFor(start/900000),openTime:start/1000,closeTime:start/1000+900,status:'active',
    accounts:{cash:{isInitialized:true,marketLedger:'ledger',yesMint:'Y',noMint:'N'}},
    yesSubTitle:'Price to beat: $100',metadata:{open_price:1e13},yesBid:.48,yesAsk:.52,noBid:.48,noAsk:.52};
  const model=()=>({grade:'A',gateArmed:true,direction:'LONG',modelUpProb:55,wsCvd:{n:60,spanMs:65000,cvd1m:2}});
  for(let i=0;i<80;i++){
    now=start+i*1000;
    ticks.push({at:now,cbAt:now,krAt:now,cb:101+i/100,kr:101+i/100});
    books.push(bookFrom(raw,start/900000,'cash',101,now));
    lab.observe(now,ticks,books,model);
  }
  assert.equal(lab.report().strategies[0].pending,1);
  now=start+901000;assert.deepEqual(lab.unlabeled(),[raw.ticker]);
  lab.finalize({...raw,status:'finalized',result:'yes',yesRedemptionValue:10000});
  const [mom,,flow,lag]=lab.report().strategies;
  assert.equal(mom.wins,1);assert.equal(flow.wins,1);
  assert.equal(lag.trades,0);assert.equal(lag.recent[0].outcome,'UP');
  assert.equal(lag.recent[0].status,'edge below 3 pp');
  assert.equal(rules({move:1,change:.1})['Mean reversion'],true);
  assert.throws(()=>bookFrom({...raw,yesSubTitle:'Price to beat: $102'},start/900000,'cash',101,start),/disagree/);
});
