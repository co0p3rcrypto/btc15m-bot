import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {receivedBook,schedule} from './clock.mjs';
import {openPanel} from '../printstudy/cache.mjs';
import {makeBase,limitOrder} from '../printstudy/benchmark.mjs';
import {loadBook,outcomes,priceSeries} from '../../books/archive.mjs';
import {account,attach} from '../hourbridge/ledger.mjs';
import {model,signals} from '../solrelative/run.mjs';
import {WEEK} from '../../books/ledger.mjs';
const end=1797235200,start=end-19*WEEK;
export function inputs(){
const labels=JSON.parse(readFileSync('research/data/sol15-all-outcomes.json'));
const raw=readFileSync('research/data/sol1s-close.f32');
const prices=new Float32Array(raw.buffer,raw.byteOffset,raw.length/4);
const btc=priceSeries(),sol=t=>prices[t-1785542400],orders=[];
let candidates=0;
for(let t=start;t<end;t+=900){
 const dir=model(t,btc,sol)(180)[0];
 if(!dir)continue;
 candidates++;
 const b=loadBook('WXSOL15M',t,30,580),rawAt=s=>b[s-30];
 const rows=[180,185].map(s=>({received:(t+s+1)*1000,book:rawAt(s)}));
 const book=receivedBook(rows,t,(t+186)*1000);
 if(!signals(book,180,[dir,0])?.[0])continue;
 const side=dir>0?'yes':'no',o=limitOrder(t,180,'residual',side,book(180),book(185),0);
 if(!o)continue;
 const ticks=Array.from({length:11},(_,i)=>rawAt(190+i)?.[side]);
 orders.push({...o,...labels[t],series:'WXSOL15M',get:s=>ticks[s-190]});
}
const panel=openPanel(),base=attach(makeBase(panel).all,panel.book,outcomes()).filter(o=>o.t>=start&&o.t<end);
return {base,orders,candidates,start,end};
}
import {pathToFileURL} from 'node:url';
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
const {base,orders,candidates}=inputs();
const results=[];
for(let delay=0;delay<=5;delay++){
 const later=list=>list.map(o=>schedule(o,(o.t+o.s+1+delay)*1000)).filter(Boolean);
 const a=later(base),b=later(orders);
 const run=(list,opts={})=>{
  const {net,mean,trades,wins,drawdown,zero,losing,target,rejected,ex5,weekly}=account(list,start,end,opts);
  return {net,mean,trades,wins,drawdown,zero,losing,target,rejected,ex5,weekly};
 };
 assert.equal(a.length,base.length);assert.equal(b.length,orders.length);
 const combined=[...a,...b];
 const r={delay,btc:run(a),sol:run(b),combined:run(combined),extra:run(combined,{extra:.01}),cap:run(combined,{cap:true}),slow:run(combined,{delay:5})};
 results.push(r);
 console.log(delay,a.length,b.length,r.sol.trades,...[r.btc,r.sol,r.combined,r.extra,r.cap,r.slow].map(x=>x.mean.toFixed(3)),r.combined.drawdown);
}
assert.equal(results[0].sol.net,14.8173);
writeFileSync(new URL('./results.json',import.meta.url),JSON.stringify({candidates,results},null,2)+'\n');
}
