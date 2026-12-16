// Pre-registration 27 (NEARFLOOR.md): floor pairing costing $1.00-1.04, paid 1 + 1[between]. Cached BTC books, offline.
// node research/books/nearfloor.mjs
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
const CAPS=[1.02,1.04],rows={hour15:{},hour5:{},quarter:{}};for(const p in rows)for(const c of CAPS)rows[p][c]=[];
function near(list,P,t,base,C,settled){
  for(let k=P.lo;k<=P.hi;k++){const x=P.cost(k);if(x==null||x<1||x>C)continue;
    list.push({t,at:t+base+k+1,c:x,cost5:P.cost(k+5),cost5s:P.cost(k+5,.01),cost10:P.cost(k+10),pay:P.pay,settled});return;}
}
const audit={hour15:0,hour5:0,quarter:0,payTwo:{hour15:0,hour5:0,quarter:0}};
for(let t=START;t<END;t+=900){
  const l=labels.get(t),t5=t+600,m5=box.WXBTC5M[t5];if(!l)continue;
  if(m5&&existsSync(fileFor('WXBTC5M',t5))&&m5.open!==l.open){
    const F=scan({book:loadBook('WXBTC5M',t5,0,300),K:m5.open,up:m5.up},{book:loadBook('WXBTC15M',t,600,300),K:l.open,up:l.up},10,280,'floor');
    audit.quarter++;if(F.pay===2)audit.payTwo.quarter++;
    for(const C of CAPS)near(rows.quarter[C],F,t,600,C,Math.max(l.settled,t+960));
  }
  if(t%3600!==2700)continue;
  const h=t-2700,m60=box.WXBTC60M[h];if(!m60||!existsSync(fileFor('WXBTC60M',h)))continue;
  if(m5&&existsSync(fileFor('WXBTC5M',t5))&&m5.open!==m60.open){
    const F=scan({book:loadBook('WXBTC60M',h,3300,300),K:m60.open,up:m60.up},{book:loadBook('WXBTC5M',t5,0,300),K:m5.open,up:m5.up},10,280,'floor');
    audit.hour5++;if(F.pay===2)audit.payTwo.hour5++;
    for(const C of CAPS)near(rows.hour5[C],F,t,600,C,Math.max(l.settled,h+3660));
  }
  if(m60.open!==l.open){
    const F=scan({book:loadBook('WXBTC60M',h,2700,610),K:m60.open,up:m60.up},{book:loadBook('WXBTC15M',t,0,610),K:l.open,up:l.up},30,594,'floor');
    audit.hour15++;if(F.pay===2)audit.payTwo.hour15++;
    for(const C of CAPS)near(rows.hour15[C],F,t,0,C,Math.max(l.settled,h+3660));
  }
}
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
const variants=[];for(const p in rows)for(const C of CAPS)variants.push({name:`near · ${p} · ≤${C}`,rows:rows[p][C]});
const design=variants.map(v=>({name:v.name,signals:v.rows.length,payTwo:v.rows.filter(r=>r.t<SPLIT&&r.pay===2).length,design:score(v.rows,START,SPLIT)}));
const screen=({base,stress})=>base.trades>=60&&base.mean>0&&stress.mean>0&&base.ex5>0;
const finalists=design.filter(x=>screen(x.design)).sort((a,b)=>b.design.stress.t-a.design.stress.t).slice(0,3);
const later=finalists.map(x=>{const test=score(variants.find(v=>v.name===x.name).rows,SPLIT,END),{base,stress,slow}=test;
  return {name:x.name,test,pass:base.trades>=60&&stress.mean>0&&slow.mean>0&&stress.t>2.4&&base.ex5>0&&stress.signP!=null&&stress.signP<=.05/3&&[base,stress,slow].every(r=>r.exhausted===0)};});
console.log('audit',JSON.stringify(audit));
const f=x=>(x>=0?'+':'')+x.toFixed(2);
for(const x of design){const {base:b,stress:s,slow:w}=x.design;console.log(x.name.padEnd(24),'sig',x.signals,'n',b.trades,'won',b.wins,'pay2',x.payTwo,'wk',f(b.mean),'+1¢',f(s.mean),'10s',f(w.mean),'ex5',f(b.ex5),'t',s.t.toFixed(2));}
for(const x of later){const {base:b,stress:s,slow:w}=x.test;console.log('LATER',x.name,'n',b.trades,'wk',f(b.mean),'+1¢',f(s.mean),'10s',f(w.mean),'ex5',f(b.ex5),'t',s.t.toFixed(2),'p',s.signP,'→',x.pass?'PASS':'fail');}
writeFileSync('research/books/nearfloor.json',JSON.stringify({prereg:'research/books/NEARFLOOR.md',audit,design,finalists:finalists.map(x=>x.name),later},null,1));
