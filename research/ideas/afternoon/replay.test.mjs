import {test} from 'node:test';
import assert from 'node:assert/strict';
import {choose,evaluate,quote} from './replay.mjs';
const q=(ts,ask=.50,bid=.48)=>({ts,ask,bid,askQty:10});
const weather={peak:65,drop:2,trend:-1,increase:Array(40).fill(0),cutoff:8800,latest:8200,when:10000};
const market={ticker:'X-B64',title:'64–65°F',closeTime:50000,yes:[q(9999),q(10059,.49),q(10119,.53)]};
const e={event:'X',metadata:{date:'2026-12-08'},markets:[market]};
const label={openTime:0,closeTime:50000,closedAt:51000,updatedAt:54000,status:'finalized',result:'yes'};
const truth={X:{outcomes:{'X-B64':label}}};
test('no current-minute information or older than one full minute',()=>{
 assert.equal(quote([q(9000),q(10001)],10000),undefined);
 assert.equal(quote([q(9940),q(10000,.2)],10000).ask,.5);
 assert.equal(quote([q(9999,.5,null)],10000,true),undefined);
 assert.equal(quote([q(9999,.5,.55)],10000),undefined);
});
test('current bucket, limit, price and observed update time',()=>{
 const order=choose(e,weather,'cooled',.06);
 assert.equal(order.side,'yes');
 const a=evaluate([order],truth,54059);
 assert.equal(a.unresolved,1);assert.equal(a.net,0);assert.equal(a.downside,-1.01);
 const b=evaluate([order],truth,54060);
 assert.equal(b.wins,1);assert.equal(b.report[0].at,54060);
 assert.equal(b.net,(Math.floor(1e6/((.49+.005)/.97))-1010000)/1e6);
 assert.equal(evaluate([order],truth,54060,{delay:120}).reject.price,1);
});
test('pending reservations block a fifth overlapping order and can span UTC midnight',()=>{
 const o=choose(e,weather,'cooled',.06),labels={},orders=[];
 for(let i=0;i<5;i++){
  orders.push({...o,ticker:'Q'+i,event:'R'+i});
  labels['R'+i]={outcomes:{['Q'+i]:{...label,status:'active',result:null}}};
 }
 const a=evaluate(orders,labels,99999);
 assert.equal(a.unresolved,4);assert.equal(a.reject.daily,1);assert.equal(a.downside,-4.04);
 assert.equal(a.lowFree,19.46);
});
test('forecast failure and duplicate city-day attempts',()=>{
 assert.equal(choose(e,null,'cooled',.06),undefined);
 const a=choose(e,weather,'cooled',.06);
 assert.throws(()=>evaluate([a,a],truth,56000),/one attempt/);
});
