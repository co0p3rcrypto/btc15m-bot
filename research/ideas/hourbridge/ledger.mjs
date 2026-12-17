// Independent event replay for mixed expiries. No account or order API.
import assert from 'node:assert/strict';
const unit=1_000_000,risk=1_010_000,bank=23_500_000,day=86400,week=7*day;
const total=xs=>xs.reduce((n,x)=>n+x,0);
export function usable(q,extra=0){
 if(!q||![q.bid,q.ask,q.askQty].every(Number.isFinite)||q.bid<=0||q.bid>q.ask||q.ask>=1||q.askQty*q.ask<1)return false;
 const price=(q.ask+.005+extra)/.97;
 return price>=.15&&price<=.70;
}
export function account(orders,start,end,{extra=0,delay=0,cap=false,history=false,lossLimit=5,pricing=null}={}){
 const weeks=(end-start)/week;
 assert(Number.isInteger(weeks)&&weeks>0&&extra>=0&&delay>=0&&lossLimit>0&&lossLimit<=5);
 const pnl=Array(weeks).fill(0),counts=pnl.slice(),log=[],queue=[],daily=new Map(),seen=new Set();
 let cash=bank,peak=cash,low=cash,dd=0,free=cash,maxReserved=0,wins=0;
 const rejected={funds:0,daily:0,late:0,missing:0,quote:0,limit:0,price:0};
 function release(at){
  while(queue.length&&queue[0].time<=at){
   const e=queue.shift();
   if(e.refused)continue;
   const date=Math.floor(e.time/day);
   cash+=e.delta;
   if(e.delta<0)daily.set(date,(daily.get(date)??0)-e.delta);
   assert((daily.get(date)??0)<=lossLimit*unit);
   peak=Math.max(peak,cash);low=Math.min(low,cash);dd=Math.max(dd,peak-cash);
   const i=Math.floor((e.t-start)/week);
   pnl[i]+=e.delta;counts[i]++;wins+=Number(e.win);
   log.push(e);
  }
 }
 const chosen=orders.filter(o=>o.t>=start&&o.t<end).toSorted((a,b)=>(a.t+a.s)-(b.t+b.s)||(a.seconds??900)-(b.seconds??900));
 for(const o of chosen){
  const {t,s,side,kind,q,trigger,limit,settled,up,seconds=900,series='WXBTC15M'}=o;
  const key=series+'-'+t;
  assert(!seen.has(key),'duplicate market '+key);
  seen.add(key);
  assert(t%seconds===0&&Number.isInteger(s)&&s>=0&&typeof up==='boolean'&&['yes','no'].includes(side));
  assert(Number.isSafeInteger(settled)&&settled>=t+seconds+60);
  assert(usable(q)&&q.ts<=t+s&&q.ts>=t&&usable(trigger)&&trigger.ts===t+s);
  assert(trigger.ask<=limit+1e-12&&limit<=q.ask+1e-12);
  const decision=t+s+1,arrival=decision+o.wait+delay;
  assert(Number.isSafeInteger(arrival)&&arrival>decision);
  release(decision);
  if(arrival>t+seconds-300){rejected.late++;continue;}
  const reserved=(queue.length+1)*risk;
  if(cash<reserved){rejected.funds++;continue;}
  if((daily.get(Math.floor(decision/day))??0)+reserved>lossLimit*unit){rejected.daily++;continue;}
  maxReserved=Math.max(maxReserved,reserved);
  free=Math.min(free,cash-reserved);
  const fill=o.get(arrival-1-t);
  if(fill)assert.equal(fill.ts,arrival-1);
  let refused;
  if(!fill)refused='missing';
  else if(!usable(fill))refused='quote';
  else if(fill.ask>limit+1e-12)refused='limit';
  let price;
  if(!refused){
   price=pricing?pricing({o,fill,arrival}):((cap?limit:fill.ask)+.005+extra)/.97;
   if(!(price>=.15&&price<=.70))refused='price';
  }
  if(refused){
   // Any overlapping market still sees this reservation until the refusal arrives.
   rejected[refused]++;
   queue.push({time:arrival,refused});
  }else{
   const win=up===(side==='yes');
   const delta=(win?Math.floor(unit/price):0)-risk;
   queue.push({time:settled,t,series,kind,side,decision,arrival,price,win,delta});
  }
  queue.sort((a,b)=>a.time-b.time);
 }
 release(Infinity);
 assert.equal(cash-bank,total(pnl));
 assert.equal(chosen.length,log.length+total(Object.values(rejected)));
 const ordered=pnl.toSorted((a,b)=>a-b),top=log.map(e=>e.delta).filter(x=>x>0).sort((a,b)=>b-a).slice(0,5);
 return {trades:log.length,wins,net:total(pnl)/unit,mean:total(pnl)/weeks/unit,
  median:(ordered[Math.floor((weeks-1)/2)]+ordered[Math.floor(weeks/2)])/2/unit,
  worst:ordered[0]/unit,ex5:(total(pnl)-total(top))/weeks/unit,drawdown:dd/unit,low:low/unit,
  freeLow:free/unit,maxReserved:maxReserved/unit,endingCash:cash/unit,zero:counts.filter(x=>!x).length,
  losing:pnl.filter(x=>x<0).length,target:pnl.filter(x=>x>=6*unit).length,weekly:pnl.map(x=>x/unit),
  counts,rejected,...(history?{log}:{})};
}
export function attach(list,book,labels){
 return list.map(o=>({...o,...labels.get(o.t),get:s=>book(o.t,s)?.[o.side]}));
}
