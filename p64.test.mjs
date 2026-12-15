import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {account,createLab} from './p61.mjs';
import {evaluate64,sigmaBp,LIMIT64} from './p64.mjs';
import {bookFrom,tickerFor} from './world-shadow.mjs';

const f={up:.72,down:.30,move:6,priorMove:8,sigma:3,trend15:5,change:.06,flow:1,priorFlow:2};
test('6.4 fades only inside 15–70¢ and applies each filter separately',()=>{
  const a=evaluate64(f);
  assert.equal(a.Base.side,'DOWN');assert.equal(a.Base.reason,'');
  for(const k of ['Vol-normalized','Confirmed','Calm','Confirmed + calm'])assert.equal(a[k].reason,'',k);
  assert.equal(evaluate64({...f,down:.14}).Base.reason,'Outside 15–70¢');
  assert.equal(evaluate64({...f,change:.04}).Base.reason,'World moved less than 5 points');
  assert.equal(evaluate64({...f,move:4}).Base.reason,'BTC move below 5 bp');
  assert.equal(evaluate64({...f,sigma:5})['Vol-normalized'].reason,'Move under 1.5σ');
  assert.equal(evaluate64({...f,priorMove:2,flow:3}).Confirmed.reason,'No reversal confirmation');
  assert.equal(evaluate64({...f,down:.50}).Confirmed.reason,'Reversal not cheap (over 45¢)');
  assert.equal(evaluate64({...f,trend15:30}).Calm.reason,'15m trend too strong');
  const down=evaluate64({...f,up:.30,down:.72,move:-6,priorMove:-8,change:-.06,trend15:-5,flow:-1,priorFlow:-2});
  assert.equal(down.Base.side,'UP');assert.equal(down.Confirmed.reason,'');
  const lag=evaluate64({...f,up:.60,change:-.01});
  assert.equal(lag['MR + lag'].side,'UP');assert.equal(lag['MR + lag'].leg,'Lag');assert.ok(lag.Base.reason);
  assert.ok(evaluate64({...f,sigma:NaN})['Vol-normalized'].reason);
  assert.ok(Number.isNaN(sigmaBp([1,2,3])));
});
test('one finalized daily loss blocks the rest of that UTC day, including open reservations',()=>{
  const rows=Array.from({length:8},(_,i)=>({win:i*900000,at:i*900000+70000,price:.5,side:'UP',reason:'eligible',
    label:{side:'DOWN',finalized:true,settledAt:(i+1)*900000+100}}));
  const a=account(rows,0,2*86400000,Infinity,LIMIT64);
  assert.equal(a.trades,1);assert.equal(a.blocks.daily,7);
  const overlap=rows.map(r=>({...r,label:{...r.label,settledAt:r.win+3*900000}}));
  assert.equal(account(overlap,0,2*86400000,Infinity,LIMIT64).trades,1); // never two open at once
  const next=[rows[0],{...rows[1],win:86400000,at:86400000+70000,label:{...rows[1].label,settledAt:86400000+900100}}];
  assert.equal(account(next,0,2*86400000,Infinity,LIMIT64).trades,2);
});
test('live 6.4 records independently of the model, survives restart and settles',t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  let now=0,lab=createLab(db,()=>now,5,70,5);
  const ticks=[],books=[],raw={ticker:tickerFor(0),openTime:0,closeTime:900,status:'active',
    accounts:{cash:{isInitialized:true,marketLedger:'L',yesMint:'Y',noMint:'N'}},
    yesSubTitle:'Price to beat: $100',metadata:{open_price:1e13},noBid:.28,noAsk:.30};
  const run=i=>{
    now=i*1000;
    ticks.push({at:now,cbAt:now,krAt:now,cb:101+i/100,kr:101+i/100,flow:5});
    books.push(bookFrom({...raw,yesBid:i<60?.61:.70,yesAsk:i<60?.63:.72},0,'cash',101,now));
    lab.observe(now,ticks,books,()=>null);
  };
  const base=()=>lab.report().selective.strategies[0];
  for(let i=0;i<68;i++)run(i);
  assert.equal(base().pending,0);
  for(let i=68;i<76;i++)run(i);
  assert.equal(base().pending,1);assert.equal(base().signals,1);
  assert.equal(lab.report().selective.limit,LIMIT64);
  assert.deepEqual(lab.report().selective.strategies.map(x=>x.name),['Base','MR + lag','6.1 MR ≥15¢']);
  lab=createLab(db,()=>now,5,70,5);
  for(let i=76;i<90;i++)run(i);
  assert.equal(base().signals,1);
  now=901000;
  lab.finalize({...raw,status:'finalized',result:'no',yesRedemptionValue:0});
  assert.equal(base().wins,1);
  assert.ok(db.prepare('SELECT count(*) n FROM minutes64').get().n>=1);
});
test('saved 6.4 replay reconciles W/L, weekly totals and reports the in-sample control',()=>{
  const d=JSON.parse(readFileSync(new URL('./backtest64.json',import.meta.url)));
  assert.equal(d.tier,'chart_proxy');assert.equal(d.limit,LIMIT64);
  for(const a of d.strategies){
    assert.equal(a.weekly.length,13);assert.equal(a.wins+a.losses,a.trades);
    assert.equal(a.weeklyWins.reduce((x,y)=>x+y,0),a.wins);
    assert.ok(Math.abs(a.weekly.reduce((x,y)=>x+y,0)-a.pnl)<1e-4);
    assert.ok(a.without[2]<=a.pnl);
  }
  const c=d.strategies.find(a=>a.name==='6.1 MR ≥15¢');
  assert.equal(c.wins,52);assert.equal(c.losses,88);
  assert.equal(d.walk.chosen.length,8);
});
test('ETH and SOL accounts use frozen 6.4 rules, separate tables and no Grade A control',t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  let now=0;const lab=createLab(db,()=>now,5,70,5);
  const ticks=[],books=[],raw={ticker:tickerFor(0,'WXETH15M'),openTime:0,closeTime:900,status:'active',
    accounts:{cash:{isInitialized:true,marketLedger:'L',yesMint:'Y',noMint:'N'}},
    yesSubTitle:'Price to beat: $100',metadata:{open_price:1e13},noBid:.28,noAsk:.30};
  for(let i=0;i<80;i++){
    now=i*1000;
    ticks.push({at:now,cbAt:now,krAt:now,cb:101+i/100,kr:101+i/100,flow:null});
    books.push(bookFrom({...raw,yesBid:i<60?.61:.70,yesAsk:i<60?.63:.72},0,'cash',101,now,'WXETH15M'));
    lab.observeAlt('ETH',now,ticks,books);
  }
  const r=lab.report();
  assert.deepEqual(r.alts.ETH.strategies.map(x=>x.name),['Base','MR + lag']);
  assert.equal(r.alts.ETH.strategies[0].pending,1);
  assert.equal(r.alts.SOL.strategies[0].signals,0);
  assert.equal(r.selective.strategies[0].signals,0);
  assert.deepEqual(lab.unlabeled(),[]);now=901000;assert.deepEqual(lab.unlabeled(),[raw.ticker]);
  assert.throws(()=>bookFrom(raw,0,'cash',101,0),/Wrong World contract/);
  lab.finalize({...raw,status:'finalized',result:'no',yesRedemptionValue:0});
  assert.equal(lab.report().alts.ETH.strategies[0].wins,1);
});
