import {readData,priceSeries,outcomes} from '../../books/archive.mjs';
import {START,END,serialize,sum,quoteProblem} from '../../books/ledger.mjs';
import {score} from './long.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const panel=readData('renewal-panel.json'),source=readData('long-orders.json').baseline;
import {signal} from './signal.mjs';
const paths=readData('renewal-mid.json'),px=priceSeries(),labels=outcomes();
const triggers=source.filter(r=>r.kind==='primary');
for(const [i,[t,,,b,a]] of panel.entries()){
 if(!b||!a||signal(t,px,()=>0))continue;
 const path=paths[i][1];
 let count=0,gap=0,max=0;
 for(const v of path){if(v===null)max=Math.max(max,++gap);else{count++;gap=0;}}
 if(count<240||max>10||path[270]==null||path[300]==null||Math.abs(path[270]-5000)>300||Math.abs(path[300]-5000)<800)continue;
 const side=path[300]>5000?'yes':'no',q=b[side];
 if(quoteProblem(q)||quoteProblem(a[side]))continue;
 triggers.push({t,side,q,s:305,kind:'breakout',...labels.get(t)});
}
triggers.sort((a,b)=>a.t-b.t);
const output=[];
for(const lag of [15,20,25,30])for(const cents of [2,3,4])for(const filter of [false,true]){
 const rows=[];
 for(const r of triggers){
  if(r.kind==='primary'){rows.push(r);continue;}
  const b=panel[(r.t-START)/900],a=b[4][r.side],q=b[5+(lag-15)/5]?.[r.side];
  const limit=r.q.ask-cents/100;
  if(filter&&a.ask-a.bid>r.q.ask-r.q.bid)continue;
  if(quoteProblem(q)||Math.max(a.ask,q.ask)>limit+1e-12)continue;
  rows.push({...r,limit,ten:q});
 }
 const v=score(rows,START,END).result;
 if(filter)console.log(lag,cents,((v.net-output.at(-1).net)).toFixed(2),v.mean.toFixed(2));
 output.push({lag,cents,filter,n:v.trades,net:v.net,dd:v.drawdown});
}
assert(Math.abs(output[0].net-43.968717)<1e-6);
writeFileSync('research/ideas/renewal/spread.json',serialize(output));
