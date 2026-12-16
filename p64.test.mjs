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
test('after the out-of-sample review only the Grade A control runs live',t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const lab=createLab(db,()=>0,5,70,5);
  assert.deepEqual(lab.report().selective.strategies.map(x=>x.name),['6.1 MR ≥15¢']);
  assert.equal(lab.report().selective.limit,LIMIT64);
});
test('saved out-of-sample check covers two 13-week periods with the frozen rules',()=>{
  const d=JSON.parse(readFileSync(new URL('./backtest64oos.json',import.meta.url)));
  assert.deepEqual(d.periods.map(p=>p.key),['oos','is']);
  for(const p of d.periods){
    assert.equal(p.windows,8736);
    for(const a of p.strategies){assert.equal(a.weekly.length,13);assert.equal(a.wins+a.losses,a.trades);}
  }
  assert.ok(d.periods[0].strategies.find(a=>a.name==='Base').pnl<0);
});
test('rebuilt Grade A check reproduces the archive and reports both periods',()=>{
  const d=JSON.parse(readFileSync(new URL('./backtest64ga.json',import.meta.url)));
  assert.ok(d.validation.overlap/d.validation.archiveGated>.99);
  assert.equal(d.validation.overlap,d.validation.directionAgree);
  assert.equal(d.periods.length,2);
  for(const p of d.periods){assert.equal(p.weekly.length,13);assert.ok(Math.abs(p.weekly.reduce((a,b)=>a+b,0)/13-p.mean)<1e-3);}
});
test('supply/demand video test is pre-registered: chosen on design weeks, scored once',()=>{
  const d=JSON.parse(readFileSync(new URL('./backtestzones.json',import.meta.url)));
  const best=d.design.reduce((b,x)=>x.c1>b.c1?x:b);
  assert.deepEqual(d.chosen,{k:best.k,w:best.w});
  assert.equal(d.test.k,d.chosen.k);assert.equal(d.test.weekly.length,13);
  assert.equal(d.test.wins+d.test.losses,d.test.trades);
});
test('calibration and fair-value test keeps its pre-registered choice and verdict',()=>{
  const d=JSON.parse(readFileSync(new URL('./backtestfv.json',import.meta.url)));
  const best=d.fairValue.design.reduce((b,x)=>x.c1>b.c1?x:b);
  assert.deepEqual(d.fairValue.chosen,{N:best.N,L:best.L});
  assert.equal(d.calibration.length,2);
  for(const x of [d.fairValue.verdict,d.gradeA.verdict,d.underdog.verdict])assert.equal(typeof x.pass,'boolean');
  assert.equal(d.underdog.snooped,true);
});
test('edge search follows its pre-registration: 43 variants, top 3 by design t, one test each',()=>{
  const d=JSON.parse(readFileSync(new URL('./backtestedge.json',import.meta.url)));
  assert.equal(d.design.length,43);
  const top=d.design.filter(x=>x.c1>0).sort((a,b)=>b.t1-a.t1).slice(0,3).map(x=>x.name);
  assert.deepEqual(d.finalists,top);
  assert.deepEqual(d.tests.map(x=>x.name),top);
  for(const x of d.tests)assert.equal(x.pass,x.t1>2.4&&x.c1>0&&x.ex5>0);
});

test('Kalshi lead test follows pre-registration 2: 12 variants, top 3 by design t, one test each',()=>{
  const d=JSON.parse(readFileSync(new URL('./backtestkalshi.json',import.meta.url)));
  assert.equal(d.design.length,12);
  const top=d.design.filter(x=>x.c1>0).sort((a,b)=>b.t1-a.t1).slice(0,3).map(x=>x.name);
  assert.deepEqual(d.finalists,top);
  assert.deepEqual(d.tests.map(x=>x.name),top);
  for(const x of d.tests)assert.equal(x.pass,x.t1>2.4&&x.c1>0&&x.ex5>0);
});
test('thin-market test only tests design candidates, top 3 by t',()=>{
  const d=JSON.parse(readFileSync(new URL('./backtestthin.json',import.meta.url)));
  assert.ok(d.calibration.length>=6);
  for(const c of d.candidates)assert.ok(c.design.net>0&&c.design.t>2);
  assert.deepEqual(d.tested.map(x=>x.series+x.checkpoint+x.band+x.side),d.candidates.slice(0,3).map(x=>x.series+x.checkpoint+x.band+x.side));
  for(const x of d.tested)assert.equal(x.pass,x.test.t>2.4&&x.test.net>0);
});

test('short-only profile test: only T1, T2, H1 on Jun–Sep can pass, by the pre-registered bar',()=>{
  const d=JSON.parse(readFileSync(new URL('./backtestshort.json',import.meta.url)));
  for(const x of d.results){
    if(x.key!=='oos'||x.reference)assert.equal(x.pass,null);
    else assert.equal(x.pass,x.t1>2.4&&x.c1>0&&x.ex5>0);
  }
  assert.deepEqual([...new Set(d.results.filter(x=>x.pass!==null).map(x=>x.profile))].sort(),['H1','T1','T2']);
});
test('late-window TWAP test follows pre-registration 4: 8 variants, top 3 by design t, one test each',()=>{
  const d=JSON.parse(readFileSync(new URL('./backtestlate.json',import.meta.url)));
  assert.equal(d.design.length,8);
  const top=d.design.filter(x=>x.c1>0).sort((a,b)=>b.t1-a.t1).slice(0,3).map(x=>x.name);
  assert.deepEqual(d.finalists,top);
  for(const x of d.tests)assert.equal(x.pass,x.t1>2.4&&x.c1>0&&x.ex5>0);
});
test('final-30-second test covers only unseen series and applies its bar',()=>{
  const d=JSON.parse(readFileSync(new URL('./backtestfinal.json',import.meta.url)));
  assert.deepEqual(d.results.map(x=>x.series).sort(),['WXBTC5M','WXBTC60M','WXETH5M']);
  for(const x of d.results)assert.equal(x.pass,x.c1.netPerTrade>0&&x.c1.t>2.4);
});

test('opening-minute test follows pre-registration 6: 8 variants, top 3 by design t, one test each',()=>{
  const d=JSON.parse(readFileSync(new URL('./backtestopen.json',import.meta.url)));
  assert.equal(d.design.length,8);
  assert.deepEqual(d.finalists,d.design.filter(x=>x.c1>0).sort((a,b)=>b.t1-a.t1).slice(0,3).map(x=>x.name));
  for(const x of d.tests)assert.equal(x.pass,x.t1>2.4&&x.c1>0&&x.ex5>0);
});

test('untested-series test follows pre-registration 7: A picks top 3 by design t, B can never pass',()=>{
  const d=JSON.parse(readFileSync(new URL('./backtestnew.json',import.meta.url)));
  assert.equal(d.a.calibration.length,7);
  for(const c of d.a.candidates)assert.ok(c.design.net>0&&c.design.t>2);
  assert.deepEqual(d.a.tested.map(x=>x.series+x.checkpoint+x.band+x.side),d.a.candidates.slice(0,3).map(x=>x.series+x.checkpoint+x.band+x.side));
  for(const x of d.a.tested)assert.equal(x.pass,x.test.t>2.4&&x.test.net>0);
  assert.deepEqual(d.b.calibration.map(c=>c.series).sort(),['WXANT5M','WXNVDA5M','WXZEC5M']);
  for(const c of d.b.watch){assert.ok(c.design.net>0&&c.design.t>2);assert.equal(c.pass,undefined);}
});

test('order-book summary: every family failed unless a later test qualified, floor never double-lost',()=>{
  const d=JSON.parse(readFileSync(new URL('./backtestbooks.json',import.meta.url)));
  assert.equal(d.families.length,8);
  assert.equal(d.total,d.families.reduce((a,f)=>a+f.variants,0));
  for(const f of d.families)assert.ok(['Fail','Candidate'].includes(f.result));
  assert.equal(d.floor.sameClose,d.floor.pairs);
  assert.ok(d.floor.at5<=d.floor.events);
});
