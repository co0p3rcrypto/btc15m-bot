import {priceSeries,outcomes,readData,indexed,loadBook} from '../../books/archive.mjs';
import {START,END,WEEK,quoteProblem,serialize,sum} from '../../books/ledger.mjs';
import {score} from './long.mjs';
import {signal} from './signal.mjs';
import x from './extended.json' with {type:'json'};
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const panel=readData('renewal-panel.json'),paths=readData('renewal-mid.json'),px=priceSeries(),labels=outcomes();
const tail=readData('renewal-tail.json'),prices=new Map(),pool=[];
for(const day of [14,15,16]){
 const csv=execFileSync('unzip',['-p','research/data/binance1s/BTCUSDT-1s-2026-12-'+day+'.zip'],{encoding:'utf8',maxBuffer:48000000});
 for(const line of csv.trim().split('\n')){const z=line.split(',');prices.set(Number(z[0])/1e6,Math.fround(+z[4]));}
}
const get=t=>t<END?px(t):t<1797465600?prices.get(t):tail[t-1797465600];
for(let t=x.start;t<x.stop;t+=900){
 const i=(t-START)/900,old=t>=START&&t<END;
 let b,a,f,path,book;
 if(old){[,,,b,a,f]=panel[i];path=paths[i][1];}
 else{
  book=indexed(readData((t<START?'renewal-early/':'renewal-check/')+t+'.json').book,t,316);
  b=book[300];a=book[305];f=book[315];
  path=Array.from({length:301},(_,j)=>book[j]&&book[j].spread<=.06?Math.round(book[j].mid*10000):null);
 }
 if(!b||!a)continue;
 const main=signal(t,get,()=>0);
 let side=main?.side;
 if(!side){
  let n=0,gap=0,max=0;
  for(const p of path){if(p===null)max=Math.max(max,++gap);else{gap=0;n++;}}
  if(n<240||max>10||path[270]==null||path[300]==null||Math.abs(path[270]-5000)>300||Math.abs(path[300]-5000)<800)continue;
  side=path[300]>5000?'yes':'no';
 }
 const q=b[side],trigger=a[side];
 if(quoteProblem(q)||quoteProblem(trigger)||trigger.ask+.02>q.ask+1e-12||(!main&&trigger.ask-trigger.bid>q.ask-q.bid))continue;
 const fast=(old?loadBook('WXBTC15M',t,310,1)[0]:book[310])?.[side];
 const label=labels.get(t)??x.details.find(r=>r.t===t);
 const r={t,s:305,side,q,trigger,fast,normal:f?.[side],kind:main?'primary':'breakout'};
 if(!label){
  const {request}=await import('../../books/fetch.mjs');
  const {tickerAt}=await import('../../../world-quotes.mjs');
  const ticker=tickerAt('WXBTC15M',t*1000).ticker;
  const m=await request('https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+ticker);
  assert(m.ticker===ticker&&m.openTime===t&&m.closeTime===t+900&&m.status==='finalized'&&['yes','no'].includes(m.result));
  labels.set(t,{up:m.result==='yes',settled:Math.max(t+900,m.closedAt||0)+60});
 }
 const l=label??labels.get(t);
 pool.push({...r,up:l.up,settled:l.settled});
}
function run(leg,trigger,cut,delay){
 const rows=[];
 for(const r of pool){
  const change=r.kind===leg,defaultCut=r.kind==='primary'?4:2;
  const limit=r.q.ask-(change?cut:defaultCut)/100,ten=change&&delay===5?r.fast:r.normal;
  if(r.trigger.ask+(change?trigger:defaultCut)/100>r.q.ask+1e-12||quoteProblem(ten)||ten.ask>limit+1e-12)continue;
  rows.push({...r,limit,ten});
 }
 const end=x.start+27*WEEK,{result:a,log}=score(rows,x.start,end),cap=score(rows,x.start,end,true).result;
 const halves=[START,START+13*WEEK].map(t=>sum(log.filter(r=>r.t>=t&&r.t<t+13*WEEK).map(r=>r.profit)));
 return {leg,trigger,cut,delay,halves,net:a.net,weekly:a.weekly,mean:a.net/x.weeks,dd:a.drawdown,n:a.trades,wins:a.wins,cap:cap.net,blocks:a.blocks.funding+cap.blocks.funding};
}
const ref=run('none'),tests=[];
assert(Math.abs(ref.net-50.593985)<1e-6);
for(const leg of ['primary','breakout'])for(const trigger of [2,3,4,5])for(const cut of [2,3,4,5])for(const delay of [5,10]){
 const a=run(leg,trigger,cut,delay),delta=a.weekly.map((v,i)=>v-ref.weekly[i]);
 a.exBest=sum(delta)-Math.max(...delta);
 a.gains=a.halves.map((v,i)=>v-ref.halves[i]);
 a.pass=Math.min(...a.gains,a.exBest,a.cap-ref.cap)>1e-7&&a.dd<=ref.dd&&!a.blocks;
 tests.push(a);
}
tests.sort((a,b)=>b.net-a.net);
console.log(tests.filter(a=>a.pass).length);
for(const a of tests.slice(0,8))console.log(a.leg,a.trigger,a.cut,a.delay,a.mean,a.dd,a.gains,a.exBest,a.pass);
writeFileSync('research/ideas/renewal/limits.json',serialize({ref,tests}));
const veto=[];
for(const leg of ['primary','breakout','both'])for(const seconds of [5,15,30,60])for(const bp of [1,2,4,8])for(const direction of [-1,1]){
 const keep=pool.slice();
 const dropped=keep.filter(r=>(r.kind===leg||leg==='both')&&direction*(r.side==='yes'?1:-1)*Math.log(get(r.t+305)/get(r.t+305-seconds))*10000>bp);
 pool.splice(0,pool.length,...keep.filter(r=>!dropped.includes(r)));
 const a=run('none');pool.splice(0,pool.length,...keep);
 const delta=a.weekly.map((v,i)=>v-ref.weekly[i]);
 a.rule={leg,seconds,bp,direction};
 a.exBest=sum(delta)-Math.max(...delta);
 a.gains=a.halves.map((v,i)=>v-ref.halves[i]);
 a.pass=Math.min(...a.gains,a.exBest,a.cap-ref.cap)>1e-7&&a.dd<=ref.dd&&!a.blocks;
 veto.push(a);
}
veto.sort((a,b)=>b.net-a.net);
console.log('veto',veto.filter(a=>a.pass).length);
for(const a of veto.slice(0,5))console.log(a.rule,a.mean,a.gains,a.exBest,a.pass);
const best=veto.find(a=>a.pass)??veto[0];
const blocks=[...tests,...veto].map(a=>Array.from({length:13},(_,j)=>sum(a.weekly.slice(2*j,j===12?27:2*j+2))-sum(ref.weekly.slice(2*j,j===12?27:2*j+2))));
let extreme=0;
for(let mask=0;mask<8192;mask++){
 const max=Math.max(...blocks.map(v=>sum(v.map((y,i)=>mask&(1<<i)?y:-y))));
 extreme+=Number(max>=best.net-ref.net-1e-8);
}
console.log(best.rule,best.net,best.cap,best.n,best.wins,extreme/8192);
writeFileSync('research/ideas/renewal/veto-spot.json',serialize({best,adjusted:extreme/8192,veto}));
