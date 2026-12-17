// A held weather contract uses the same budget as the other World simulations.
import assert from 'node:assert/strict';
import {bucket} from '../../weather/metar.mjs';
const unit=1_000_000,reserve=1_010_000,initial=23_500_000;
const total=list=>list.reduce((s,x)=>s+x,0);
const price=(q,extra=0)=>(q.ask+.005+extra)/.97;
export function quote(rows,when,twoSided=false){
 if(!rows?.length)return;
 // Some markets are recorded every minute only until quotes are withdrawn.
 let l=0,r=rows.length;
 while(l<r){
  const m=(l+r)>>>1;
  if(rows[m].ts<when)l=m+1;else r=m;
 }
 const q=rows[l-1];
 if(!q||q.ts<when-60||!(q.ask>0&&q.ask<1&&q.askQty>0&&q.ask*q.askQty>=1))return;
 if((twoSided&&!(q.bid>0))||(q.bid!=null&&(!(q.bid>=0)||q.bid>q.ask)))return;
 if(price(q)<.15||price(q)>.7)return;
 return q;
}
export function choose(event,forecast,rule,threshold,{twoSided=false,counts}={}){
 const bump=key=>{if(counts)counts[key]=(counts[key]??0)+1;};
 bump('cityDays');
 if(!forecast)return;
 bump('forecast');
 const {peak,trend,drop,increase,when,cutoff,latest}=forecast;
 assert(increase.length===40&&latest<cutoff&&cutoff<when);
 if(rule==='cooled'?drop<1:trend<.5)return;
 bump('condition');
 const choices=[];let bucketCount=0,quoteCount=0;
 for(const m of event.markets){
  const {lo,hi}=bucket(m.ticker,m.title);
  if(rule==='higher'?lo<=peak:!(lo<=peak&&peak<=hi))continue;
  bucketCount++;
  const side=rule==='against'?'no':'yes';
  const q=quote(m[side],when,twoSided);
  if(!q||when+60>m.closeTime-300)continue;
  quoteCount++;
  const chance=(1+increase.filter(i=>lo<=peak+i&&peak+i<=hi).length)/42;
  const estimate=side==='yes'?chance:1-chance;
  const edge=estimate-1.01*price(q);
  if(edge+1e-12>=threshold)
   choices.push({ticker:m.ticker,event:event.event,when,side,q,week:Number(event.metadata.date>='2026-12-09'),
    edge,estimate,close:m.closeTime,at:time=>quote(m[side],time,twoSided)});
 }
 if(bucketCount)bump('target');
 if(quoteCount)bump('usableOffer');
 if(choices.length)bump('eligible');
 return choices.sort((a,b)=>b.edge-a.edge||a.ticker.localeCompare(b.ticker))[0];
}
export function evaluate(orders,truth,asof,{delay=60,extra=0}={}){
 const queue=[],daily=new Map(),seen=new Set(),log=[],weekly=[0,0],count=[0,0];
 const reject={daily:0,cash:0,unavailable:0,price:0,late:0};
 let bank=initial,high=bank,drawdown=0,minFree=bank,maxPending=0;
 function release(now){
  while(queue.length&&queue[0].at<=now){
   const ticket=queue.shift();
   if(ticket.refused)continue;
   const {at,pnl,week}=ticket;
   const d=Math.floor(at/86400);
   if(pnl<0)daily.set(d,(daily.get(d)??0)-pnl);
   assert((daily.get(d)??0)<=5*unit);
   bank+=pnl;
   weekly[week]+=pnl;count[week]++;high=Math.max(bank,high);drawdown=Math.max(drawdown,high-bank);
   log.push(ticket);
  }
 }
 const add=x=>{queue.push(x);queue.sort((a,b)=>a.at-b.at);};
 for(const order of orders.toSorted((a,b)=>a.when-b.when||a.ticker.localeCompare(b.ticker))){
  const {ticker,event,when,close,side,week,q}=order;
  assert(!seen.has(event),'Only one attempt per city-day');
  seen.add(event);
  release(when);
  const arrival=when+delay;
  if(arrival>close-300){reject.late++;continue;}
  const locked=(queue.length+1)*reserve;
  if(locked>bank){reject.cash++;continue;}
  if(locked+(daily.get(Math.floor(when/86400))??0)>5*unit){reject.daily++;continue;}
  minFree=Math.min(minFree,bank-locked);maxPending=Math.max(maxPending,locked);
  const fill=order.at(arrival);
  if(!fill||fill.ask>q.ask+1e-12||price(fill,extra)>.70){
   if(!fill)reject.unavailable++;else reject.price++;
   add({at:arrival,refused:true});
   continue;
  }
  const p=price(fill,extra);
  const label=truth[event].outcomes[ticker];
  assert(label.openTime<=when&&label.closeTime===close&&p>=.15&&p<=.70);
  const finalized=label.status==='finalized'&&['yes','no'].includes(label.result)&&
   Number.isSafeInteger(label.closedAt)&&Number.isSafeInteger(label.updatedAt);
  const at=finalized?Math.max(close,label.closedAt,label.updatedAt)+60:Infinity;
  const ticket={ticker,event,when,arrival,week,side,at,price:p};
  if(at<=asof){
   const win=side===label.result;
   add({...ticket,win,pnl:(win?Math.floor(unit/p):0)-reserve});
  }else add({...ticket,at:Infinity});
 }
 release(asof);
 assert(queue.every(x=>!x.refused&&x.at===Infinity));
 assert(bank-initial===total(weekly));
 assert(orders.length===log.length+queue.length+total(Object.values(reject)));
 const best=log.map(x=>x.pnl).filter(x=>x>0).sort((a,b)=>b-a).slice(0,2);
 return {intents:orders.length,reject,trades:log.length,wins:log.filter(x=>x.win).length,
  weekly:weekly.map(x=>x/unit),count,net:total(weekly)/unit,mean:total(weekly)/unit/2,
  ex2:(total(weekly)-total(best))/unit,drawdown:drawdown/unit,lowFree:minFree/unit,
  maxReserved:maxPending/unit,unresolved:queue.length,downside:(bank-initial-queue.length*reserve)/unit,
  report:log.map(({pnl,...rest})=>({...rest,profit:pnl/unit})),pending:queue.map(({at,...rest})=>rest)};
}
