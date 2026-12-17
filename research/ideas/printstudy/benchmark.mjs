// Build intent at the price check, independently of the later arrival.
import {readData,priceSeries,outcomes} from '../../books/archive.mjs';
import {START,END,WEEK,quoteProblem,replay,serialize} from '../../books/ledger.mjs';
import {openPanel} from './cache.mjs';
import {pathToFileURL} from 'node:url';
import prior from '../paper238/pathstudy.json' with {type:'json'};
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
export const save=(name,v)=>writeFileSync('research/ideas/printstudy/'+name+'.json',serialize(v));
export const byTime=(a,b)=>a.t-b.t||a.s-b.s;
export function limitOrder(t,at,kind,side,b,a,discount,checkSpread=true,wait=5){
 const q=b?.[side],u=a?.[side];
 if(quoteProblem(q)||quoteProblem(u))return;
 assert(q.ts===t+at&&u.ts===t+at+5);
 if(checkSpread&&u.ask-u.bid>q.ask-q.bid+1e-12)return;
 const limit=q.ask-discount;
 if(u.ask>limit+1e-12)return;
 return {t,s:at+5,side,kind,q,trigger:u,limit,wait};
}
export function early(t,book,px,votes){
 const b=book(t,300),a=book(t,305);
 if(!a||!b)return;
 let strike=0,previous=0,last=-1,n=0;
 for(let j=-60;j<0;j++)strike+=px(t+j)/60;
 for(let j=1;j<=300;j++){
  const r=Math.log(px(t+j)/strike);
  assert(Number.isFinite(r));
  if(Math.abs(r)<=.00015)continue;
  const sign=Math.sign(r);
  if(sign!==previous){
   n+=Number(previous!==0);previous=sign;last=j;
  }
 }
 if(n>=3&&last>=270)return limitOrder(t,300,'primary',previous<0?'yes':'no',b,a,.04,false,10);
 let gap=0,max=0,valid=0,at270,at300;
 for(let j=0;j<=300;j++){
  const y=book(t,j);
  if(!y||y.spread>.06){max=Math.max(max,++gap);continue;}
  gap=0;valid++;
  if(j===270)at270=Math.round(y.mid*10000);
  if(j===300)at300=Math.round(y.mid*10000);
 }
 if(valid>=240&&max<=10&&Math.abs(at270-5000)<=300&&Math.abs(at300-5000)>=800){
  const direction=Math.sign(at300-5000);
  if(!(direction*Math.log(px(t+305)/px(t+290))>=-.0001))return;
  return limitOrder(t,300,'breakout',direction>0?'yes':'no',b,a,.02,true,10);
 }
 if(Math.abs(b.mid-.5)>.1||b.spread>.04)return;
 for(const [leg,values] of votes){
  const v=values[t];
  if(v!==undefined)return limitOrder(t,300,leg,v?'yes':'no',b,a,0);
 }
}
export function timeRule(t,book){
 const b=book(t,420);
 if(!b||Math.abs(b.mid-.5)>.1)return;
 const mid=Math.round(10000*b.mid);
 let balance=0;
 for(let j=300;j<=420;j++){
  const x=book(t,j);
  if(!x||x.spread>.04)return;
  const diff=Math.round(x.mid*10000)-mid;
  if(Math.abs(diff)>=200)balance+=Math.sign(diff);
 }
 if(Math.abs(balance)<90)return;
 return limitOrder(t,420,'time',balance>0?'yes':'no',b,book(t,425),.02);
}
export function makeBase(panel){
 const {book,prints}=panel,px=priceSeries(),p=readData('pressure-entry.json');
 const votes=[['spot1',p['1/-1/-1/-1']],['spot5',p['5/-1/-1/-1']],['eth',readData('eth-entry.json')['5/-1/-1/-1']],['basis',readData('basis-entry.json')['5/2/1/-1']]];
 const orders=[],times=[];
 for(const [i,[t]] of prints.entries()){
  assert.equal(t,START+i*900);
  const a=early(t,book,px,votes),b=timeRule(t,book);
  if(a)orders.push(a);
  if(b)times.push(b);
 }
 return {orders,times,frozen:orders.filter(r=>!['eth','basis'].includes(r.kind)),all:first(orders,times)};
}
// Incumbent wins ties. A rejected arrival consumes its window.
export function first(...lists){
 const seen=new Map();
 for(const list of lists)for(const o of list){
  if(!seen.has(o.t)||seen.get(o.t).s>o.s)seen.set(o.t,o);
 }
 return [...seen.values()].sort(byTime);
}
export function makeRunner({book},labels=outcomes()){
 return function run(orders,mode='base',lo=0,hi=26,opts={}){
  const start=START+lo*WEEK,end=START+hi*WEEK;
  const rows=[],log=[],reject={limit:0,noQuote:0,depth:0,price:0,drift:0,late:0};
  for(const o of orders){
   const {t,s,side,q,limit}=o;
   if(t<start||t>=end)continue;
   const wait=o.wait+(mode==='slower'||(mode==='slow'&&o.wait===5)?5:0)+(opts.addWait??0);
   if(s+1+wait>600){reject.late++;continue;}
   const a=book(t,s+wait)?.[side];
   const problem=quoteProblem(a);
   if(problem){reject[problem]++;continue;}
   assert(a.ts===t+s+wait);
   if(a.ask>limit+1e-12){reject.limit++;continue;}
   if(a.ask>q.ask*1.03+1e-12){reject.drift++;continue;}
   const ten=mode==='cap'?{...a,ask:limit}:a;
   rows.push({...o,ten,...labels.get(t)});
  }
  // Every actual arrival is checked above. This common delay is used only for
  // the ledger cutoff, which all our accepted timestamps also satisfy.
  const a=replay(rows,start,end,{delay:10,extra:mode==='stress'?.01:opts.extra??0,log,exclude:opts.exclude});
  return {...a,reject,...(opts.log?{log}:{})};
 };
}
export function compact(a){
 const {mean,net,trades,wins,drawdown,low,zero,losing,target,median,worstWeek,ex5,ci95,blocks,refused,reject,weekly}=a;
 return {mean,net,trades,wins,drawdown,low,zero,losing,target,median,worstWeek,ex5,ci95,blocks,refused,reject,weekly};
}
export function validate(panel){
 const base=makeBase(panel),run=makeRunner(panel),data={};
 for(const [name,rows] of Object.entries(base)){
  const out=data[name]={intents:rows.length};
  for(const mode of ['base','slow','slower','cap','stress'])out[mode]=compact(run(rows,mode));
  const a=out.base;
  console.log(name,rows.length,a.trades,a.wins,a.mean,a.drawdown,out.slow.mean,out.slower.mean,out.cap.mean,out.stress.mean);
 }
 assert.equal(Math.round(data.frozen.base.net*1e6),61816327);
 assert.equal(Math.round(data.orders.base.net*1e6),71136886);
 assert.deepEqual(data.orders.base.weekly,prior.fullRef.weekly);
 const legacy=first(base.orders.filter(o=>{const q=panel.book(o.t,o.s+o.wait)?.[o.side];return !quoteProblem(q)&&q.ask<=o.limit+1e-12;}),base.times);
 const old=run(legacy);
 assert.deepEqual(old.weekly,prior.postHocPortfolio.weekly);
 data.legacy={net:old.net,trades:old.trades,difference:old.net-data.all.base.net};
 console.log(data.legacy);
 save('benchmark',data);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)validate(openPanel());
