import {readData,priceSeries,outcomes} from '../../books/archive.mjs';
import {START,END,serialize,replay,quoteProblem,sum} from '../../books/ledger.mjs';
import {signal} from './signal.mjs';
import {frozen} from './frozen.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const px=priceSeries(),labels=outcomes(),paths=readData('renewal-mid.json'),entries=readData('pressure-entry.json')['1/-1/-1/-1'];
import {loadBook} from '../../books/archive.mjs';
const variations=Object.entries(readData('pressure-entry.json')).filter(([k])=>k.startsWith('5/-1/'));
const groups=Object.fromEntries(variations.map(([k])=>[k,[]]));
const main=[],extra=[],alone=[];
for(const [i,[t,,,b,a,f]] of readData('renewal-panel.json').entries()){
 if(!b||!a)continue;
 const path=paths[i][1];
 const o=frozen(t,px,path,b,a,f);
 if(o)main.push({...o,...labels.get(t)});
 if(Math.abs(b.mid-.5)>.1||b.spread>.04)continue;
 for(const [key,set] of [['original',entries],...variations]){
 if(!(t in set)||key!=='original'&&t in entries)continue;
 const side=set[t]?'yes':'no',q=b[side],ten=a[side];
 if(quoteProblem(q)||quoteProblem(ten)||ten.ask>q.ask+1e-12||ten.ask-ten.bid>q.ask-q.bid+1e-12)continue;
 const r={t,s:300,side,q,ten,limit:q.ask,...labels.get(t)};
 alone.push(r);
 let count=0,max=0,gap=0;
 for(const v of path){if(v==null)max=Math.max(max,++gap);else{count++;gap=0;}}
 const reserved=signal(t,px,()=>0)||(count>=240&&max<=10&&path[270]!=null&&path[300]!=null&&Math.abs(path[270]-5000)<=300&&Math.abs(path[300]-5000)>=800);
 if(reserved)continue;
 const fill=loadBook('WXBTC15M',t,310,1)[0]?.[side];
 if(quoteProblem(fill)||fill.ask>q.ask+1e-12)continue;
 const row={...r,s:305,ten:fill};
 (key==='original'?extra:groups[key]).push(row);
 }
}
function run(rows,full=false){
 return replay(rows.map(r=>full?{...r,ten:{...r.ten,ask:r.limit}}:r).sort((a,b)=>a.t-b.t),START,END,{delay:10});
}
const control=run([...main,...extra]),out={};
assert(Math.abs(control.mean-2.3021401923076925)<1e-7);
for(const [key,list] of Object.entries(groups)){
 const rows=[...main,...extra,...list],a=run(rows),cap=run(rows,true);
 const delta=a.weekly.map((v,i)=>v-control.weekly[i]);
 out[key]={a,cap,first:sum(delta.slice(0,13)),later:sum(delta.slice(13)),exBest:sum(delta)-Math.max(...delta)};
 console.log(key,list.length,a.mean,a.drawdown,cap.mean,out[key].first,out[key].later,out[key].exBest);
}
writeFileSync('research/ideas/renewal/pressure-multi.json',serialize({control,out}));
