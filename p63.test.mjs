import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {account,createLab} from './p61.mjs';
import {evaluate63} from './p63.mjs';
import {bookFrom,tickerFor} from './world-shadow.mjs';

test('engines choose their own side and reject incompatible opportunities',()=>{
  const f={up:.62,down:.38,move:6,flow:-2,change:.06};
  const a=evaluate63(f);
  assert.equal(a.Momentum.side,'UP');assert.equal(a.Reversal.side,'DOWN');
  assert.equal(a.Flow.side,'DOWN');assert.ok(a.Lag.reason);
  assert.equal(a.Mix.leg,'Reversal');
  assert.equal(evaluate63({...f,move:-6,change:0}).Lag.side,'DOWN');
  assert.ok(evaluate63({...f,down:.41}).Mix.reason);
  assert.ok(evaluate63({...f,flow:null}).Flow.reason);
});
test('no model or quote key required, continuous hold resets, restart and finality',t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  let now=0,lab=createLab(db,()=>now,5,70,5);
  const ticks=[],books=[],raw={ticker:tickerFor(0),openTime:0,closeTime:900,status:'active',
    accounts:{cash:{isInitialized:true,marketLedger:'L',yesMint:'Y',noMint:'N'}},
    yesSubTitle:'Price to beat: $100',metadata:{open_price:1e13},noBid:.28,noAsk:.30};
  const run=i=>{
    now=i*1000;
    ticks.push({at:now,cbAt:i===66?0:now,krAt:now,cb:101+i/100,kr:101+i/100,flow:null});
    books.push(bookFrom({...raw,yesBid:i<60?.61:.70,yesAsk:i<60?.63:.72},0,'cash',101,now));
    lab.observe(now,ticks,books,()=>null);
  };
  const reversal=()=>lab.report().independent.strategies[1];
  for(let i=0;i<75;i++)run(i);
  assert.equal(reversal().pending,0);run(75);
  assert.equal(reversal().pending,1);
  assert.equal(lab.report().study.strategies[0].pending,0);
  lab=createLab(db,()=>now,5,70,5);
  for(let i=76;i<90;i++)run(i);
  assert.equal(reversal().signals,1);
  assert.ok(reversal().checks['BTC feeds stale or diverging']);
  now=901000;
  lab.finalize({...raw,status:'finalized',result:'no',yesRedemptionValue:0});
  assert.equal(reversal().wins,1);
});
test('pauses only start after finality and uncapped diagnostic retains daily limit',()=>{
  const rows=Array.from({length:96*9},(_,i)=>({win:i*900000,at:i*900000+70000,price:.5,side:'UP',reason:'eligible',
    label:{side:'DOWN',finalized:true,settledAt:(i+1)*900000+100}}));
  const run=(policy,unlimited=false,n=rows.length)=>account(rows.slice(0,n),0,10*86400000,Infinity,5,null,{policy,unlimited});
  assert.equal(run('Loss cooldown',false,3).blocks.pause,1);
  assert.equal(run('Drawdown pause',false,5).blocks.pause,1);
  assert.equal(run('Half limit',false,10).trades,2);
  assert.equal(run('Standard').trades,23);
  assert.equal(run('Standard',true).trades,36);
  rows[0].label.settledAt=86400000;
  assert.equal(run('Loss cooldown',false,3).blocks.pause,0);
});
test('saved 13-week replay reconciles the funding cliff and all W/L counts',()=>{
  const data=JSON.parse(readFileSync(new URL('./backtest63.json',import.meta.url)));
  const control=data.strategies.find(a=>a.name==='6.1 MR');
  assert.equal(control.curve[2].n,196);assert.equal(control.curve[2].unlimitedN,483);
  for(const a of data.strategies){
    assert.equal(a.trades,a.wins+a.losses);assert.equal(a.weekly.length,13);
    assert.equal(a.weeklyWins.reduce((n,x)=>n+x),a.wins);
    assert.equal(a.curve.length,9);assert.equal(a.curve[0].mean,a.mean);
    assert.ok(a.low>=0);
  }
});
