// Reuse the frozen candidates, never reselect on the short experiment.
import {inputs} from './check.mjs';
import {schedule} from './clock.mjs';
import {account} from '../hourbridge/ledger.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {base,orders,start,end}=inputs();
const day=86400;
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
function summarize(x){
 const {trades,wins,net,mean,drawdown,zero,losing,target,ex5,rejected,weekly}=x;
 return {trades,wins,net,mean,drawdown,zero,losing,target,ex5,rejected,weekly};
}
function run(list,delay,premium){
 const rows=list.map(o=>schedule(o,(o.t+o.s+1+delay)*1000));
 assert(rows.every(Boolean));
 return account(rows,start,end,{history:true,pricing:({o,fill})=>{
  const price=(fill.ask+.005)/.97+premium;
  return price<=(o.limit+.005)/.97?price:NaN;
 }});
}
const all=[...base,...orders],cases=[];
for(const premium of [0,.005,.01,.02,.03])for(let delay=1;delay<=5;delay++){
 const btc=run(base,delay,premium),both=run(all,delay,premium);
 const windows=[];
 for(let t=start;t+3*day<=end;t+=day){
  const rows=both.log.filter(x=>x.t>=t&&x.time<=t+3*day);
  windows.push({n:rows.length,net:rows.reduce((s,x)=>s+x.delta,0)/1e6});
 }
 const short={windows:windows.length,empty:windows.filter(x=>!x.n).length,loss:windows.filter(x=>x.net<0).length,
  medianTrades:windows.map(x=>x.n).sort((a,b)=>a-b)[Math.floor(windows.length/2)],maxTrades:Math.max(...windows.map(x=>x.n))};
 // Adversarial deletion is a sensitivity bound, never a signal.
 const wins=both.log.map(x=>x.delta).filter(x=>x>0).sort((a,b)=>b-a);
 let left=both.net,count=0;
 while(left>0&&count<wins.length)left-=wins[count++]/1e6;
 const selection={winsToEraseNet:count,shareOfTrades:count/both.trades,
  removeTopTenPct:(both.net-wins.slice(0,Math.ceil(both.trades*.1)).reduce((a,b)=>a+b,0)/1e6)/19};
 cases.push({delay,premium,selection,btc:summarize(btc),both:summarize(both),added:both.mean-btc.mean,short});
}
for(const p of [0,.005,.01,.02,.03]){
 const rows=cases.filter(x=>x.premium===p);
 console.log(p,rows.map(x=>x.both.mean.toFixed(2)),mean(rows.map(x=>x.both.mean)).toFixed(2),rows.map(x=>x.both.trades),rows[2].short);
}
// Paired block resampling of mean over the five timing scenarios.
// A single week is one observation, not five independent outcomes.
let seed=17583;
function draw(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/2**32;}
const diagnostics=[];
for(const premium of [0,.005,.01,.02,.03]){
 const rows=cases.filter(x=>x.premium===premium);
 const weeks=Array.from({length:19},(_,i)=>mean(rows.map(x=>x.both.weekly[i])));
 const samples=[];
 for(let trial=0;trial<5000;trial++){
  const v=[];
  while(v.length<19){const i=Math.floor(draw()*19);v.push(weeks[i],weeks[(i+1)%19]);}
  samples.push(mean(v.slice(0,19)));
 }
 samples.sort((a,b)=>a-b);
 diagnostics.push({premium,mean:mean(weeks),lo:samples[125],hi:samples[4874],minIncrement:Math.min(...rows.map(x=>x.added))});
}
console.log(diagnostics);
writeFileSync(new URL('./fast.json',import.meta.url),JSON.stringify({start,end,diagnostics,cases},null,2)+'\n');
