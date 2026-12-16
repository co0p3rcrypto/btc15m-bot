// Pre-registration 24: quarter and hour-end floors (A) and the between bet (B) on cached BTC books. Offline only.
// node research/books/floors3.mjs
import {existsSync,writeFileSync} from 'node:fs';
import {START,SPLIT,END,WEEK,stats} from './ledger.mjs';
import {loadBook,outcomes,readData} from './archive.mjs';
import {fileFor} from './fetch.mjs';
const legCost=(ask,extra=0)=>(ask+.005+extra)/.97+.01;
const labels=outcomes(),box=readData('world-box.json'),DAY=86400;
// One pair of aligned books: X[k], Y[k] are the same absolute second. Each side: {book, K, up, close}.
function scan(X,Y,lo,hi,mode){
  const lower=X.K<Y.K?X:Y,higher=X.K<Y.K?Y:X;
  const legs=mode==='floor'?[[lower,'yes'],[higher,'no']]:[[higher,'yes'],[lower,'no']];
  const pay=legs.reduce((a,[m,s])=>a+Number((s==='yes')===m.up),0);
  const cost=(k,extra=0)=>{let c=0;for(const [m,s] of legs){const q=m.book[k]?.[s];if(!q||!(q.ask*q.askQty>=1))return null;c+=legCost(q.ask,extra);}return c;};
  return {pay,cost,lo,hi};
}
const pairs={quarterFloor:[],hourFloor:[],quarterBetween:[],hourBetween:[]};
const audit={quarter:{n:0,same:0,doubleLoss:0},hour5:{n:0,same:0,doubleLoss:0},hour15:{n:0,same:0,doubleLoss:0}};
function floorEvent(list,P,t,base){
  for(let k=P.lo;k<=P.hi;k++){const c=P.cost(k);if(c==null||c>=1)continue;
    const c5=P.cost(k+5),c10=P.cost(k+10);
    list.push({t,second:base+k,cost:c,cost5:c5,cost10:c10,pay:P.pay,profit5:c5!=null&&c5<1?P.pay-c5:null,profit10:c10!=null&&c10<1?P.pay-c10:null});return;}
}
function betweenRow(list,P,t,base,c,settled){
  for(let k=P.lo;k<=P.hi;k++){const x=P.cost(k);if(x==null||x>c)continue;
    list.push({t,at:t+base+k+1,c,cost5:P.cost(k+5),cost5s:P.cost(k+5,.01),cost10:P.cost(k+10),pay:P.pay,settled});return;}
}
const between={hour:{.9:[],.95:[]},quarter:{.9:[],.95:[]}};
for(let t=START;t<END;t+=900){
  const l=labels.get(t),t5=t+600,m5=box.WXBTC5M[t5];
  // Quarter pair: final 5m and its 15m. Index k = 5m second.
  if(m5&&existsSync(fileFor('WXBTC5M',t5))&&m5.open!==l.open){
    audit.quarter.n++;const same=Math.abs(m5.close-l.close)<1e-9;if(same)audit.quarter.same++;
    const X={book:loadBook('WXBTC5M',t5,0,300),K:m5.open,up:m5.up},Y={book:loadBook('WXBTC15M',t,600,300),K:l.open,up:l.up};
    const F=scan(X,Y,10,280,'floor');if(F.pay===0)audit.quarter.doubleLoss++;
    floorEvent(pairs.quarterFloor,F,t,600);
    const Bq=scan(X,Y,10,280,'between');
    for(const c of [.9,.95])betweenRow(between.quarter[c],Bq,t,600,c,Math.max(l.settled,t+960));
  }
  if(t%3600!==2700)continue;
  const h=t-2700,m60=box.WXBTC60M[h];if(!m60||!existsSync(fileFor('WXBTC60M',h)))continue;
  // Hour-end floor: 60m and final 5m (hour second 3300+k).
  if(m5&&existsSync(fileFor('WXBTC5M',t5))&&m5.open!==m60.open){
    audit.hour5.n++;if(Math.abs(m5.close-m60.close)<1e-9)audit.hour5.same++;
    const F=scan({book:loadBook('WXBTC60M',h,3300,300),K:m60.open,up:m60.up},{book:loadBook('WXBTC5M',t5,0,300),K:m5.open,up:m5.up},10,280,'floor');
    if(F.pay===0)audit.hour5.doubleLoss++;
    floorEvent(pairs.hourFloor,F,h,3300);
  }
  // Between bet on the hour pair: 60m and final 15m (15m second k).
  if(m60.open!==l.open){
    audit.hour15.n++;if(Math.abs(m60.close-l.close)<1e-9)audit.hour15.same++;
    const Bh=scan({book:loadBook('WXBTC60M',h,2700,610),K:m60.open,up:m60.up},{book:loadBook('WXBTC15M',t,0,610),K:l.open,up:l.up},30,594,'between');
    for(const c of [.9,.95])betweenRow(between.hour[c],Bh,t,0,c,Math.max(l.settled,h+3660));
  }
}
// A: floor summaries.
const OCT=1790812800,floors={};
for(const k of ['quarterFloor','hourFloor']){const ev=pairs[k],a5=ev.filter(e=>e.profit5!=null),a10=ev.filter(e=>e.profit10!=null);
  const sinceOct=a5.filter(e=>e.t>=OCT).length,dl=k==='quarterFloor'?audit.quarter.doubleLoss:audit.hour5.doubleLoss;
  floors[k]={events:ev.length,at5:a5.length,profit5:a5.reduce((s,e)=>s+e.profit5,0),at10:a10.length,profit10:a10.reduce((s,e)=>s+e.profit10,0),
    sinceOct,last:ev.at(-1)?.t??null,losses5:a5.filter(e=>e.profit5<0).length,pass:sinceOct>=10&&dl===0&&a10.reduce((s,e)=>s+e.profit10,0)>0,list:ev};}
// B: account replay for the between bet.
function replay(rows,start,end,{key='cost5'}={}){
  const weeks=(end-start)/WEEK,pnl=Array(weeks).fill(0),counts=pnl.slice(),profits=[],pending=[],losses=new Map();
  let cash=23.5,trades=0,refused=0,blocked=0,exhausted=0;
  const settle=u=>{while(pending.length&&pending[0].at<=u){const p=pending.shift();cash+=p.profit;if(p.profit<0){const d=Math.floor(p.at/DAY);losses.set(d,(losses.get(d)||0)-p.profit);}
    profits.push(p.profit);pnl[p.i]+=p.profit;counts[p.i]++;}};
  for(const r of rows){if(r.at<start||r.at>=end)continue;settle(r.at);
    const c=r[key];if(c==null||c>r.c+.01+(key==='cost5s'?.02:0)){refused++;continue;}
    const reserved=pending.reduce((a,p)=>a+p.cost,0)+c;
    if(cash<reserved){exhausted++;continue;}
    if((losses.get(Math.floor(r.at/DAY))||0)+reserved>5){blocked++;continue;}
    trades++;pending.push({at:r.settled,i:Math.floor((r.at-start)/WEEK),cost:c,profit:r.pay-c});pending.sort((a,b)=>a.at-b.at);}
  settle(Infinity);
  return {...stats(pnl,counts,profits),trades,refused,blocked,exhausted,wins:profits.filter(x=>x>0).length};
}
const score=(rows,a,b)=>({base:replay(rows,a,b),stress:replay(rows,a,b,{key:'cost5s'}),slow:replay(rows,a,b,{key:'cost10'})});
const variants=[];for(const p of ['hour','quarter'])for(const c of [.9,.95])variants.push({name:`between · ${p} · ≤${c}`,rows:between[p][c]});
const design=variants.map(v=>({name:v.name,signals:v.rows.length,design:score(v.rows,START,SPLIT)}));
const screen=({base,stress})=>base.trades>=60&&base.mean>0&&stress.mean>0&&base.ex5>0;
const finalists=design.filter(x=>screen(x.design)).sort((a,b)=>b.design.stress.t-a.design.stress.t).slice(0,3);
const later=finalists.map(x=>{const test=score(variants.find(v=>v.name===x.name).rows,SPLIT,END),{base,stress,slow}=test;
  return {name:x.name,test,pass:base.trades>=60&&stress.mean>0&&slow.mean>0&&stress.t>2.4&&base.ex5>0&&stress.signP!=null&&stress.signP<=.05/3&&[base,stress,slow].every(r=>r.exhausted===0)};});
console.log('audit',JSON.stringify(audit));
for(const [k,v] of Object.entries(floors))console.log(k,JSON.stringify({...v,list:undefined,last:v.last&&new Date(v.last*1000).toISOString().slice(0,10)}));
const f=x=>(x>=0?'+':'')+x.toFixed(2);
for(const x of design){const {base:b,stress:s,slow:w}=x.design;console.log(x.name.padEnd(24),'sig',x.signals,'n',b.trades,'won',b.wins,'wk',f(b.mean),'+1¢',f(s.mean),'10s',f(w.mean),'ex5',f(b.ex5),'t',s.t.toFixed(2));}
for(const x of later){const {base:b,stress:s,slow:w}=x.test;console.log('LATER',x.name,'n',b.trades,'wk',f(b.mean),'+1¢',f(s.mean),'10s',f(w.mean),'ex5',f(b.ex5),'t',s.t.toFixed(2),'p',s.signP,'→',x.pass?'PASS':'fail');}
writeFileSync('research/books/floors3.json',JSON.stringify({prereg:'research/books/FLOORS3.md',audit,floors,design,finalists:finalists.map(x=>x.name),later},null,1));
