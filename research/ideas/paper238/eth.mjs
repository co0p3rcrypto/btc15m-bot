import {readData,loadBook,outcomes} from '../../books/archive.mjs';
import {START,END,quoteProblem,serialize,sum,replay} from '../../books/ledger.mjs';
import {writeFileSync} from 'node:fs';
const votes=readData('eth-entry.json'),labels=outcomes(),groups={},out={};
for(const k of Object.keys(votes))groups[k]=[];
for(const [t,,,b,a,f] of readData('renewal-panel.json')){
 if(!b||!a||Math.abs(b.mid-.5)>.1||b.spread>.04)continue;
 let fast;
 for(const [k,v] of Object.entries(votes)){
  if(!(t in v))continue;
  const side=v[t]?'yes':'no',q=b[side],u=a[side];
  if(quoteProblem(q)||quoteProblem(u)||u.ask>q.ask+1e-12||u.ask-u.bid>q.ask-q.bid+1e-12)continue;
  fast??=loadBook('WXBTC15M',t,310,1)[0];
  groups[k].push({t,s:305,side,q,five:fast?.[side],ten:f?.[side],...labels.get(t)});
 }
}
for(const [k,rows] of Object.entries(groups)){
 function run(delay,full=false){
  const input=rows.filter(r=>{
   const q=delay===5?r.five:r.ten;
   return !quoteProblem(q)&&q.ask<=r.q.ask+1e-12;
  });
  return replay(full?input.map(r=>({...r,five:{...r.five,ask:r.q.ask}})):input,START,END,{delay});
 }
 const a=run(5),slow=run(10),cap=run(5,true);
 const first=sum(a.weekly.slice(0,13)),later=sum(a.weekly.slice(13));
 const pass=a.trades>=30&&Math.min(first,later,a.ex5,slow.mean,cap.mean)>0&&![a,slow,cap].some(r=>r.blocks.funding);
 out[k]={a,slow,cap,first,later,pass};
 console.log(k,a.trades,...[a.mean,slow.mean,cap.mean,first,later,a.ex5,a.drawdown].map(v=>v.toFixed(2)),pass);
}
writeFileSync('research/ideas/paper238/eth.json',serialize(out));
import {signal} from '../renewal/signal.mjs';
import {frozen} from '../renewal/frozen.mjs';
import {priceSeries} from '../../books/archive.mjs';
import assert from 'node:assert/strict';
const px=priceSeries(),paths=readData('renewal-mid.json'),e=readData('pressure-entry.json');
const main=[],extra=[],available=new Set();
for(const [i,[t,,,b,a,f]] of readData('renewal-panel.json').entries()){
 if(!a||!b)continue;
 const path=paths[i][1],o=frozen(t,px,path,b,a,f);
 if(o)main.push({...o,...labels.get(t)});
 if(signal(t,px,()=>0))continue;
 let n=0,max=0,gap=0;
 for(const v of path){if(v==null)max=Math.max(max,++gap);else{n++;gap=0;}}
 if(n>=240&&max<=10&&path[270]!=null&&path[300]!=null&&Math.abs(path[270]-5000)<=300&&Math.abs(path[300]-5000)>=800)continue;
 const vote=e['1/-1/-1/-1'][t]??e['5/-1/-1/-1'][t];
 if(vote===undefined){
  available.add(t);
  const r=groups['1/-1/-1/-1'].find(r=>r.t===t);
  if(r)extra.push({...r,limit:r.q.ask});
  continue;
 }
 const side=vote?'yes':'no',q=b[side],u=a[side];
 if(Math.abs(b.mid-.5)>.1||b.spread>.04||quoteProblem(q)||quoteProblem(u)||u.ask>q.ask+1e-12||u.ask-u.bid>q.ask-q.bid+1e-12)continue;
 main.push({t,s:305,side,q,limit:q.ask,five:loadBook('WXBTC15M',t,310,1)[0]?.[side],ten:f?.[side],...labels.get(t)});
}
function shared(input,lag,cap){
 const rows=[];
 for(const r of input){
  const q=r.kind||lag===10?r.ten:r.five;
  if(quoteProblem(q)||q.ask>r.limit+1e-12)continue;
  assert.equal(q.ts,r.t+(r.kind?315:305+lag));
  rows.push({...r,ten:cap?{...q,ask:r.limit}:q});
 }
 return replay(rows.sort((a,b)=>a.t-b.t),START,END,{delay:10});
}
const report={};
for(const [name,lag,cap] of [['base',5,false],['slow',10,false],['cap',5,true]]){
 const ref=shared(main,lag,cap),a=shared([...main,...extra],lag,cap);
 const d=a.weekly.map((v,i)=>v-ref.weekly[i]);
 report[name]={ref,a,d};
 console.log(name,ref.mean,a.mean,a.trades,a.drawdown,sum(d.slice(0,13)),sum(d.slice(13)),sum(d)-Math.max(...d));
}
assert(Math.abs(report.base.ref.net-61.816327)<1e-6);
writeFileSync('research/ideas/paper238/shared.json',serialize(report));
const variants={};
for(const [key,list] of Object.entries(groups)){
 const rows=[...main,...list.filter(r=>available.has(r.t)).map(r=>({...r,limit:r.q.ask}))];
 const a=shared(rows,5,false),slow=shared(rows,10,false),cap=shared(rows,5,true);
 const d=a.weekly.map((v,i)=>v-report.base.ref.weekly[i]);
 const first=sum(d.slice(0,13)),last=sum(d.slice(13)),ex=sum(d)-Math.max(...d);
 const pass=a.trades>=121&&a.drawdown<=3.03&&Math.min(first,last,ex,slow.net-report.slow.ref.net,cap.net-report.cap.ref.net)>0;
 variants[key]={a,slow,cap,first,last,ex,pass};
 if(a.mean>report.base.ref.mean)console.log(key,a.trades,a.mean,a.drawdown,first,last,ex,pass);
}
writeFileSync('research/ideas/paper238/variants.json',serialize(variants));
