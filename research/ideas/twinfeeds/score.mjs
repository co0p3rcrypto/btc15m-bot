// Offline scenarios. All selection happens in rules.mjs without settlement data.
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {start,end,times,root} from './feeds.mjs';
import {readAt,read,availability} from './audit.mjs';
import {worldError,observation,intent,execution,sources} from './rules.mjs';
import {validateHistory} from '../../books/fetch.mjs';
import {indexed} from '../../books/archive.mjs';
const micro=1_000_000,reservation=1_010_000,starting=23_500_000;
const sum=vs=>vs.reduce((a,b)=>a+b,0);
const avg=vs=>vs.length?sum(vs)/vs.length:null;
const indexDay=ms=>Math.floor(ms/86400000);
const inc=(map,key)=>map[key]=(map[key]??0)+1;
export function evaluate(windows,source,asof,opts={}){
 const queue=[],daily={},refused={},trades=[],halves=[0,0],bySide={yes:0,no:0};
 let bank=starting,peak=bank,drawdown=0,minimum=bank,attempted=0,previous=-1;
 const flush=ms=>{
  while(queue.length&&queue[0].settled*1000<=ms){
   const trade=queue.shift();
   const {delta,settled,t,side}=trade;
   const d=indexDay(settled*1000);
   if(delta<0)daily[d]=(daily[d]??0)-delta;
   assert((daily[d]??0)<=5*micro);
   bank+=delta;
   peak=Math.max(peak,bank);
   drawdown=Math.max(drawdown,peak-bank);
   halves[Number(t>=(start+end)/2)]+=delta;
   bySide[side]+=delta;
   trades.push(trade);
  }
 };
 for(const window of windows){
  const {t,frames,book,label}=window;
  assert(t>previous&&t>=start&&t<end&&t%900===0);
  previous=t;
  let order;
  for(const s of times){
   const r=frames[s];
   if(!r)continue;
   order=intent(r[0],r[5],source,opts.cachedIdentity);
   if(order)break;
  }
  if(!order)continue;
  assert(order.t===t&&order.when<=asof);
  attempted++;
  flush(order.when);
  const locked=reservation*(queue.length+1);
  if(locked>bank){inc(refused,'cash');continue;}
  if((daily[indexDay(order.when)]??0)+locked>5*micro){inc(refused,'daily');continue;}
  minimum=Math.min(minimum,bank-locked);
  const r=execution(order,frames[order.s][opts.delay??10],book,opts);
  // One BTC market per 15 minutes. A rejected order is released
  // within the same window, before any possible next attempt.
  if(r.error){inc(refused,r.error);continue;}
  if(label)assert(label.t===t&&label.strike===order.strike&&label.settled>=t+960&&
      Number.isSafeInteger(label.settled)&&['yes','no'].includes(label.result));
  const ticket={...order,...r};
  if(!label||label.settled*1000>asof)queue.push({...ticket,settled:Infinity});
  else{
   const win=label.result===order.side;
   const delta=(win?Math.floor(micro/r.p):0)-reservation;
   queue.push({...ticket,win,delta,settled:label.settled});
  }
  queue.sort((a,b)=>a.settled-b.settled);
 }
 flush(asof);
 assert(queue.every(o=>o.settled===Infinity));
 assert(attempted===sum(Object.values(refused))+trades.length+queue.length);
 const net=bank-starting;
 assert(sum(halves)===net);
 const best=trades.map(x=>x.delta).filter(x=>x>0).sort((a,b)=>b-a).slice(0,2);
 return {attempted,refused,resolved:trades.length,wins:trades.filter(t=>t.win).length,
  outstanding:queue.map(({t,s,side})=>({t,s,side})),downside:(net-reservation*queue.length)/micro,
  net:net/micro,exBestTwo:(net-sum(best))/micro,drawdown:drawdown/micro,minFree:minimum/micro,
  halves:halves.map(n=>n/micro),sides:{yes:bySide.yes/micro,no:bySide.no/micro},
  trades:trades.map(({delta,...t})=>({...t,net:delta/micro}))};
}
// An overlap with the outside estimate counts as zero directional movement.
// Each 15-minute market contributes at most one average, however many ticks it has.
export function movement(windows,source,cachedIdentity=false){
 const signed=[],distance=[];
 let pairs=0,directional=0;
 for(const w of windows){
  const m=[],d=[];
  for(const frame of Object.values(w.frames)){
   const obs=observation(frame[0],source,cachedIdentity);
   if(!obs||worldError(frame[30]))continue;
   const later=frame[30].world.data;
   assert(frame[30].t===frame[0].t&&frame[30].s===frame[0].s&&frame[30].j===30);
   if(later.strike!==frame[0].world.data.strike)continue;
   const after=(later.bid+later.ask+2-later.noBid-later.noAsk)/4;
   m.push((after-obs.wm)*obs.direction);
   // Change in distance to the initial outside midpoint or interval.
   const gap=p=>Math.max(0,obs.yes-p,p-(1-obs.no));
   d.push(gap(obs.wm)-gap(after));
   pairs++;directional+=Number(obs.direction!==0);
  }
  if(m.length){signed.push(avg(m));distance.push(avg(d));}
 }
 return {pairs,directional,markets:signed.length,positive:signed.filter(x=>x>0).length,
  signedChange:avg(signed),distanceReduced:avg(distance)};
}
export function score(windows,key,asof,cachedIdentity=false){
 const one=opts=>evaluate(windows,key,asof,{...opts,cachedIdentity});
 const base=one({}),extra=one({extra:.01}),late=one({delay:15}),limit=one({cap:true}),askOnly=one({ignoreDepth:true});
 const lead=base.resolved>=20&&Math.min(...base.halves)>0&&base.exBestTwo>0&&
   [base,extra,late,limit].every(x=>x.net>0&&!x.outstanding.length&&!x.refused.cash);
 return {key,lead:cachedIdentity?null:lead,movement:movement(windows,key,cachedIdentity),base,extra,late,limit,askOnly};
}
export function checkEnd(asof){
 assert(asof>=end*1000,'Observation has not closed');
}
export function load(asof){
 checkEnd(asof);
 const windows=[];
 const hash=createHash('sha256');
 for(let t=start;t<end;t+=900){
  const frames={};
  for(const s of times)frames[s]=Object.fromEntries([0,5,10,15,30].map(j=>[j,readAt(t,s,j)]));
  const label=read(root+t+'-outcome.json'),history=read(root+t+'-history.json');
  if(history){
   assert(history.t===t&&history.received>=(t+610)*1000);
   validateHistory(history.book,t+120,t+599);
  }
  hash.update(JSON.stringify({t,frames,label,history}));
  windows.push({t,frames,label,book:indexed(history?.book,t,600)});
 }
 return {windows,sha256:hash.digest('hex')};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const asof=Date.now(),{windows,sha256}=load(asof);
 const results=sources.map(key=>score(windows,key,asof));
 const identitySensitivity=['agreement','poly'].map(key=>score(windows,key,asof,true));
 const report={start,end,asof,identitySensitivity,sha256,availability:availability(asof),finalized:windows.filter(w=>w.label).length,results};
 for(const x of results)console.log(x.key,x.lead,x.base.attempted,x.base.resolved,x.base.wins,x.base.refused,
    x.base.net,x.extra.net,x.late.net,x.limit.net,x.askOnly.net,x.movement);
 writeFileSync(new URL('./results.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
}
