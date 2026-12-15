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
