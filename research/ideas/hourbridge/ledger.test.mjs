import test from 'node:test';
import assert from 'node:assert/strict';
import {account} from './ledger.mjs';
const wk=604800,day=86400;
function order(t,seconds=900,s=305,up=false){
 const q=j=>({ts:t+j,bid:.48,ask:.49,askQty:10});
 return {t,seconds,series:'X'+seconds,s,wait:5,up,settled:t+seconds+60,side:'yes',q:q(s-5),trigger:q(s),limit:.49,get:q};
}
test('gross budget ignores winning credits and blocks a fifth loss',()=>{
 const r=account([0,1,2,3,4,5].map(i=>order(i*900,900,305,i===2)),0,wk);
 assert.equal(r.wins,1);assert.equal(r.trades,5);assert.equal(r.rejected.daily,1);
});
test('reserved across midnight then charged to actual settlement date',()=>{
 const a=order(day-3600,3600,300);
 a.settled=day+1800;
 const r=account([a,order(day),order(day+900),order(day+1800)],0,wk,{lossLimit:2.02});
 assert.equal(r.trades,2);assert.equal(r.rejected.daily,2);
 assert.equal(r.maxReserved,2.02);assert.equal(r.net,-2.02);
});
test('a simultaneous second market sees the risk until the first refusal arrives',()=>{
 const a=order(0);a.get=()=>null;
 const b=order(0,3600,306);
 const r=account([b,a],0,wk,{lossLimit:1.01});
 assert.equal(r.rejected.missing,1);assert.equal(r.rejected.daily,1);
 b.s=315;b.trigger.ts=315;
 const later=account([a,b],0,wk,{lossLimit:1.01});
 assert.equal(later.trades,1);
});
test('too late, duplicate, out of order and misdated observations',()=>{
 assert.equal(account([order(0,900,595)],0,wk).rejected.late,1);
 assert.equal(account([order(0,900,594)],0,wk).trades,1);
 assert.throws(()=>account([order(0),order(0)],0,wk),/duplicate/);
 const o=order(0);o.get=()=>o.trigger;
 assert.throws(()=>account([o],0,wk));
});
test('cannot recycle unsettled cash, never reset a depleted account',()=>{
 const rows=Array.from({length:7},(_,i)=>Array.from({length:4},(_,j)=>order(i*day+900*j))).flat();
 const a=account(rows,0,wk*2);
 assert.equal(a.trades,23);assert.equal(a.rejected.funds,5);
 assert.equal(a.endingCash,.27);assert.equal(a.zero,1);
});
