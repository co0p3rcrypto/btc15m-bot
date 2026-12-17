import {readData,loadBook,outcomes,priceSeries} from '../../books/archive.mjs';
import {START,END,WEEK,replay,quoteProblem,serialize} from '../../books/ledger.mjs';
import {decide} from './rule.mjs';
import {writeFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
const cache='research/data/pathstudy.json',main=[],groups={};
for(const m of [5,6,7,8,9])for(const type of ['jumps','time','alternation'])for(const d of [1,-1])for(const c of [2,4])groups[[m,type,d,c]]=[];
import {add} from './pathsignal.mjs';
if(!existsSync(cache)){
 const px=priceSeries(),p=readData('pressure-entry.json'),e=readData('eth-entry.json')['5/-1/-1/-1'],z=readData('basis-entry.json')['5/2/1/-1'];
 for(let t=START;t<END;t+=900){
  const b=loadBook('WXBTC15M',t,0,556);
  const path=Array.from({length:301},(_,i)=>b[i]&&b[i].spread<=.06?Math.round(b[i].mid*10000):null);
  const vote=p['1/-1/-1/-1'][t]??p['5/-1/-1/-1'][t]??e[t]??z[t];
  const o=decide(t,s=>px(s),path,b[300],b[305],b[315],b[310],vote);
  if(o)main.push(o);
  for(let m=5;m<=9;m++)add(groups,t,b,m);
 }
 writeFileSync(cache,JSON.stringify({main,groups}));
}else{const data=readData('pathstudy.json');main.push(...data.main);Object.assign(groups,data.groups);}
const regime=process.argv.includes('--regime');
if(regime){
 const {build}=await import('./regime.mjs');
 for(const k of Object.keys(groups))delete groups[k];
 Object.assign(groups,build());
}
const labels=outcomes();
const slowBase=[];
{
 const px=priceSeries(),p=readData('pressure-entry.json'),e=readData('eth-entry.json')['5/-1/-1/-1'],z=readData('basis-entry.json')['5/2/1/-1'];
 const paths=readData('renewal-mid.json');
 for(const [i,[t,,,b,a,f]] of readData('renewal-panel.json').entries()){
  const vote=p['1/-1/-1/-1'][t]??p['5/-1/-1/-1'][t]??e[t]??z[t];
  const o=decide(t,px,paths[i][1],b,a,f,f,vote);
  if(o)slowBase.push({...o,...labels.get(t)});
 }
}
const base=main.map(r=>({...r,...labels.get(r.t)}));
function run(list,lo,hi,mode='fast',pool=false){
 const rows=!pool?[]:mode==='slow'?[...slowBase]:mode==='cap'?base.map(r=>({...r,ten:{...r.ten,ask:r.limit}})):[...base];
 const taken=new Set(rows.map(r=>r.t));
 for(const r of list){
  if(pool&&(taken.has(r.t)||r.s===305))continue;
  const q=mode==='slow'?r.slow:r.fast;
  if(quoteProblem(q)||q.ask>r.limit+1e-12)continue;
  assert.equal(q.ts,r.t+r.s+(mode==='slow'?10:5));
  rows.push({...r,...labels.get(r.t),ten:mode==='cap'?{...q,ask:r.limit}:q});
 }
 return replay(rows.sort((a,b)=>a.t-b.t),START+lo*WEEK,START+hi*WEEK,{delay:10});
}
const ref=run([],0,26,'fast',true);
assert(Math.abs(ref.mean-2.73603408)<1e-6);
function score(rows,l,h,pool=false){
 const a=run(rows,l,h,'fast',pool),slow=run(rows,l,h,'slow',pool),cap=run(rows,l,h,'cap',pool);
 return {net:a.net,trades:a.trades,wins:a.wins,mean:a.mean,slow:slow.mean,cap:cap.mean,dd:a.drawdown,ex5:a.ex5,funding:a.blocks.funding,weekly:a.weekly};
}
const fullRef=score([],0,26,true);
assert(Math.abs(fullRef.slow-2.4413315)<1e-6&&Math.abs(fullRef.cap-1.91940073)<1e-6);
function choose(h){
 return Object.entries(groups).map(([key,rows])=>({key,...score(rows,0,h)})).filter(x=>x.trades>=15&&!x.funding&&Math.min(x.net,x.slow,x.cap)>0).sort((a,b)=>b.net-a.net)[0]?.key??null;
}
const key=choose(13),walk=[],rolling=[];
for(let h=13;h<26;h++){
 const pick=choose(h);walk.push(pick);
 for(const r of groups[pick]??[])if(r.t>=START+h*WEEK&&r.t<START+(h+1)*WEEK)rolling.push(r);
}
const table=Object.entries(groups).map(([k,r])=>({k,train:score(r,0,13),test:score(r,13,26),all:score(r,0,26)}));
const best=table.toSorted((a,b)=>b.all.mean-a.all.mean)[0].k;
// Preserve dependence between rules when reflecting adjacent pairs of weeks.
const blocks=table.map(({all:{weekly:w}})=>Array.from({length:13},(_,i)=>w[2*i]+w[2*i+1]));
const maxNet=Math.max(...table.map(x=>x.all.net));
let hits=0;
for(let mask=0;mask<8192;mask++){
 if(blocks.some(w=>w.reduce((s,v,k)=>s+((mask>>k)&1?-v:v),0)>=maxNet-1e-7))hits++;
}
const report={familyP:hits/8192,fullRef,key,walk,best,postHocPortfolio:score(groups[best],0,26,true),selectedPortfolio:score(groups[key]??[],13,26,true),selected:score(groups[key]??[],13,26),rolling:score(rolling,13,26),portfolio:score(rolling,13,26,true),baseline:score([],13,26,true),table};
console.log(JSON.stringify({...report,table:undefined}));
for(const x of table.sort((a,b)=>b.all.mean-a.all.mean).slice(0,5))console.log(x.k,x.all.trades,x.all.mean,x.train.mean,x.test.mean,x.all.slow,x.all.cap);
writeFileSync(regime?'research/ideas/paper238/regime.json':'research/ideas/paper238/pathstudy.json',serialize(report));
