import {readData,priceSeries,outcomes} from '../../books/archive.mjs';
import {START,END,serialize,replay,quoteProblem,sum} from '../../books/ledger.mjs';
import {signal} from './signal.mjs';
import {frozen} from './frozen.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const px=priceSeries(),labels=outcomes(),paths=readData('renewal-mid.json'),entries=readData('pressure-entry.json')['1/-1/-1/-1'];
const main=[],extra=[],alone=[];
for(const [i,[t,,,b,a,f]] of readData('renewal-panel.json').entries()){
 if(!b||!a)continue;
 const path=paths[i][1];
 const o=frozen(t,px,path,b,a,f);
 if(o)main.push({...o,...labels.get(t)});
 if(!(t in entries)||Math.abs(b.mid-.5)>.1||b.spread>.04)continue;
 const side=entries[t]?'yes':'no',q=b[side],ten=a[side];
 if(quoteProblem(q)||quoteProblem(ten)||ten.ask>q.ask+1e-12||ten.ask-ten.bid>q.ask-q.bid+1e-12)continue;
 const r={t,s:300,side,q,ten,limit:q.ask,...labels.get(t)};
 alone.push(r);
 let count=0,max=0,gap=0;
 for(const v of path){if(v==null)max=Math.max(max,++gap);else{count++;gap=0;}}
 const reserved=signal(t,px,()=>0)||(count>=240&&max<=10&&path[270]!=null&&path[300]!=null&&Math.abs(path[270]-5000)<=300&&Math.abs(path[300]-5000)>=800);
 if(!reserved)extra.push(r);
}
// Five-second fills use the actual 305 snapshot. The common ledger checks its time gate at 310, still safely before 600.
const run=(rows,full=false)=>replay(rows.map(r=>full?{...r,ten:{...r.ten,ask:r.limit}}:r),START,END,{delay:10});
const combined=[...main,...extra].sort((a,b)=>a.t-b.t);
const out={};
for(const [k,rows] of Object.entries({main,alone,extra,combined})){
 const a=run(rows),cap=run(rows,true);
 out[k]={a,cap};
 console.log(k,a.trades,a.wins,a.mean,cap.mean,a.drawdown,a.zero,a.losing,a.target,a.blocks);
}
assert.equal(out.alone.a.trades,41);
assert.equal(out.combined.a.trades,main.length+extra.length);
const delta=out.extra.a.weekly;
console.log('halves',sum(delta.slice(0,13)),sum(delta.slice(13)),out.extra.a.ex5,out.extra.a.ci95);
writeFileSync('research/ideas/renewal/pressure-book.json',serialize(out));
import {loadBook} from '../../books/archive.mjs';
for(const lag of [5,10]){
 const delayed=[];
 for(const r of extra){
  const q=loadBook('WXBTC15M',r.t,305+lag,1)[0]?.[r.side];
  if(!quoteProblem(q)&&q.ask<=r.limit+1e-12)delayed.push({...r,s:305,ten:q});
 }
 const a=run(delayed),b=run([...main,...delayed].sort((u,v)=>u.t-v.t));
 out['delay'+lag]={a,b};
 console.log(lag,a.trades,a.mean,b.mean,b.drawdown);
}
writeFileSync('research/ideas/renewal/pressure-book.json',serialize(out));
