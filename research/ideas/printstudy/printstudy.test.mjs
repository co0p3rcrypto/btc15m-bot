import test from 'node:test';
import assert from 'node:assert/strict';
import {START,WEEK} from '../../books/ledger.mjs';
import {vote,makeGroups} from './prints.mjs';
import {first,limitOrder,makeRunner,timeRule} from './benchmark.mjs';
import {costs,estimate,adjust} from './costs.mjs';
import {jointSign} from './evaluate.mjs';
const t=START,unit=1e6;
const quote=(s,ask=.5)=>({ts:t+s,ask,bid:ask-.01,askQty:5});
const make=(s,ask=.5)=>({yes:quote(s,ask),no:quote(s,1.01-ask),mid:ask-.005,spread:.01});
const labels=new Map([[t,{up:true,settled:t+960}]]);
const event=(s,k='buy_yes',paid=5,p=.5)=>[s,k,paid*unit,paid*unit/p];
test('inclusive last visible block, excluded first stale block and no later observations',()=>{
 const rows=[event(351),event(530,'buy_no')];
 assert.equal(vote(rows,null,540).reverse,-1);
 for(const pair of [[350,530],[351,531],[440,440],[441,530]]){
  assert.equal(vote([event(pair[0]),event(pair[1],'buy_no')],null,540).reverse,0);
 }
 assert.equal(vote([event(440),event(441,'buy_no')],null,540).reverse,-1);
});
test('opposite sales and aggregated buys, size split and underwater buyers',()=>{
 const rows=[event(420,'buy_yes',10,.55),event(420,'buy_no',1),event(530,'sell_yes',5)];
 const b=make(540);
 assert.deepEqual(vote(rows,b,540),{size:1,exit:-1,loss:1,reverse:-1});
 assert.deepEqual(vote(rows.toReversed(),b,540),vote(rows,b,540));
 assert.equal(vote([...rows,event(530,'sell_no',5)],b,540).exit,0);
});
test('a quote must be liquid and nonwidening, and the exact two-cent trigger is allowed',()=>{
 const b=make(540),a=make(545,.48);
 const check=()=>limitOrder(t,540,'reverse','yes',b,a,.02);
 assert.equal(check().limit,.48);
 a.yes.bid-=.001;assert.equal(check(),undefined);
 a.yes.bid+=.001;a.yes.askQty=1;assert.equal(check(),undefined);
});
test('orders use no arrival data, and arriving above limit cannot fill',()=>{
 const book=(u,s)=>{assert.equal(u,t);assert(s<=545);return make(s,s===545?.48:.5);};
 const rows=makeGroups({book,prints:[[t,[event(355),event(500,'buy_no')]]]})['9,reverse,-1,2'];
 assert.equal(rows.length,1);
 const run=makeRunner({book:(u,s)=>make(s,s===550?.49:.48)},labels);
 assert.equal(run(rows).reject.limit,1);
 assert.equal(run(rows,'slow').trades,1);
});
test('an earlier unfilled intent still consumes the market, ties favor the incumbent',()=>{
 const o={t,s:425,side:'no'},earlier={t,s:365,side:'yes'};
 assert.deepEqual(first([o],[{...o,side:'yes'}]),[o]);
 assert.deepEqual(first([o],[earlier]),[earlier]);
});
test('seven-minute rule needs uninterrupted paths and no later observation',()=>{
 const book=(u,s)=>{assert(s<=425);return make(s,s<390?.55:s===425?.48:.5);};
 assert.equal(timeRule(t,book).side,'yes');
 assert.equal(timeRule(t,(x,s)=>s===320?undefined:book(x,s)),undefined);
});
test('this week and future cost observations never enter a weekly premium model',()=>{
 const prints=[[t,Array(20).fill(event(1,'buy_yes',1,.53))],[t+WEEK,Array(100).fill(event(1,'buy_yes',1,.7))]];
 const m=costs({book:(u,s)=>make(s),prints},0);
 assert.equal(estimate(m,t,.5,'mid'),undefined);
 assert(Math.abs(estimate(m,t+WEEK,.5,'mid')-.03)<1e-10);
});
test('price adjustment affects payouts, strict limit rejects at the original price',()=>{
 const a=limitOrder(t,540,'reverse','yes',make(540),make(545,.48),.02);
 const panel={book:(u,s)=>make(s,.48)},model=[{bins:Array(20).fill({n:20,mid:.03})}];
 const replay=(level,strict)=>adjust(panel,labels,[a],model,level,strict,0,0,1);
 assert.equal(replay('original',false).net,makeRunner(panel,labels)([a],'base',0,1).net);
 assert.equal(replay('mid',true).trades,0);
 assert.equal(replay('mid',false).net,(Math.floor(.97e6/.51)-1010000)/1e6);
});
test('joint signs preserve ties and common signs across strategies',()=>{
 const a=Array(26).fill(0);a[0]=2;
 assert.equal(jointSign([a,a]).p,.5);
 assert.equal(jointSign([a,a.map(x=>-x)]).p,1);
});
