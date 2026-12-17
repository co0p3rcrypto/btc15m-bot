// Pure prospective decision rules. No labels, history or network access.
import assert from 'node:assert/strict';
import {tickerAt} from '../../../world-quotes.mjs';
import {times} from './feeds.mjs';
export const sources=['agreement','fox','poly'];
export const cost=(ask,extra=0)=>(ask+.005+extra)/.97;
const within=ask=>cost(ask)>=.15&&cost(ask)<=.70;
const valid=(b,a)=>Number.isFinite(b)&&Number.isFinite(a)&&b>0&&b<=a&&a<1;
const mid=q=>(q.bid+q.ask)/2;
const uncached=r=>r.age==null||Number(r.age)===0;
export function delivery(r,target){
 if(!r)return 'missing';
 if(!r.data)return 'error_'+(r.error??'unknown');
 if(!Number.isSafeInteger(r.begin)||!Number.isSafeInteger(r.received)||
    r.begin<target||r.begin>target+500||r.received<r.begin||r.received>target+3000)return 'timing';
 if(!uncached(r))return 'cached';
 return null;
}
export function worldError(row){
 if(!row)return 'missing';
 const {t,s,j,target,world:r}=row;
 assert(t%900===0&&times.includes(s)&&[0,5,10,15,30].includes(j)&&target===(t+s+j)*1000);
 const fail=delivery(r,target);
 if(fail)return fail;
 const date=Date.parse(r.date);
 // HTTP Date has whole second precision. World has no in-body quote timestamp.
 if(!Number.isFinite(date)||date>r.received+250||date+3999<r.received)return 'httpDate';
 const q=r.data;
 if(!(q.ticker===tickerAt('WXBTC15M',t*1000).ticker&&Number.isFinite(q.strike)&&q.strike>0))return 'identity';
 if(!valid(q.bid,q.ask)||!valid(q.noBid,q.noAsk))return 'book';
 if(q.ask+q.noAsk<1-1e-12||q.ask+q.noAsk>1.04+1e-12)return 'premium';
 return null;
}
function eligibleIdentity(id,row,key,cachedIdentity){
 if(uncached(id))return true;
 if(!cachedIdentity||key!=='poly'||!(id.data.strike>0))return false;
 const date=Date.parse(id.date),age=Number(id.age);
 return Number.isSafeInteger(age)&&age>=0&&date>=row.t*1000&&date<=id.received&&
        Math.abs(id.received-date-age*1000)<=2000;
}
export function externalError(row,key,cachedIdentity=false){
 assert(key==='fox'||key==='poly');
 if(!row)return 'missing';
 const id=row[key+'Id'],r=row[key],target=row.target;
 if(!id?.data)return 'id_'+(id?.error??'missing');
 if(!eligibleIdentity(id,row,key,cachedIdentity)||!(id.begin>=row.t*1000&&id.received>=id.begin&&id.received<target&&
      id.data.expiry===row.t+900))return 'identity';
 const err=delivery(r,target);
 if(err)return err;
 const {ts,bid,ask,bs,as}=r.data;
 if(!Number.isSafeInteger(ts)||ts>r.received+250||ts<r.received-3000)return 'age';
 if(!valid(bid,ask))return 'book';
 if(ask-bid>(key==='fox'?.06:.04)+1e-12)return 'spread';
 const threshold=key==='fox'?1:10;
 if(![bs,as].every(Number.isFinite)||bid*bs<threshold||ask*as<threshold)return 'depth';
 const price=id.data.strike;
 if(key==='fox'&&!(price>0))return 'strike';
 if(price!==null&&(!Number.isFinite(price)||!(Math.abs(price-row.world?.data?.strike)<=.010000001)))return 'strike';
 return null;
}
export const sideQuote=(q,side)=>side==='yes'?{bid:q.bid,ask:q.ask}:{bid:q.noBid,ask:q.noAsk};
export function observation(row,source,cachedIdentity=false){
 assert(sources.includes(source));
 if(worldError(row)||row.j!==0)return;
 const keys=source==='agreement'?['fox','poly']:[source];
 if(keys.some(k=>externalError(row,k,cachedIdentity)))return;
 const estimates=keys.map(k=>mid(row[k].data)),q=row.world.data;
 const ready=Math.max(row.world.received,...keys.map(k=>row[k].received));
 const yes=Math.min(...estimates),no=1-Math.max(...estimates);
 const wm=(q.bid+q.ask+2-q.noBid-q.noAsk)/4;
 const direction=yes>wm?1:1-no<wm?-1:0;
 return {yes,no,ready,wm,direction,price:direction===1?yes:direction===-1?1-no:wm};
}
export function intent(row,confirm,source,cachedIdentity=false){
 const obs=observation(row,source,cachedIdentity);
 if(!obs||worldError(confirm))return;
 const {t,s,world}=row;
 assert(confirm.j===5&&confirm.s===s&&confirm.t===t&&confirm.world.begin>=obs.ready);
 if(confirm.world.received>(t+600)*1000||world.data.strike!==confirm.world.data.strike)return;
 const candidates=[];
 for(const side of ['yes','no']){
  const q=sideQuote(world.data,side),r=sideQuote(confirm.world.data,side);
  const edge=obs[side]-1.01*cost(q.ask);
  if(!within(q.ask)||edge<.02-1e-12||!within(r.ask)||r.ask>q.ask+1e-12||r.ask-r.bid>q.ask-q.bid+1e-12)continue;
  candidates.push({t,s,side,source,edge,limit:q.ask,strike:world.data.strike,when:confirm.world.received});
 }
 assert(candidates.length<=1);
 return candidates[0];
}
export function execution(order,row,book,{delay=10,extra=0,cap=false,ignoreDepth=false}={}){
 if(worldError(row))return {error:'unavailable'};
 const {t,s,side,limit,strike,when}=order;
 assert(row.j===delay&&row.t===t&&row.s===s&&row.world.begin>=when);
 const {data,received}=row.world;
 if(received>(t+600)*1000||data.strike!==strike)return {error:'lateOrStrike'};
 const {ask}=sideQuote(data,side);
 if(ask>limit+1e-12)return {error:'limit'};
 const p=cost(cap?limit:ask,extra);
 if(!within(ask)||p<.15||p>.70)return {error:'price'};
 const ts=Math.floor(received/1000)-1,a=book?.[ts-t]?.[side];
 if(!ignoreDepth){
  if(!a||a.ts!==ts)return {error:'noArchive'};
  if(!(Math.abs(a.ask-ask)<=.000001))return {error:'mismatch'};
  if(!Number.isFinite(a.askQty)||!(a.askQty*a.ask>=1))return {error:'depth'};
 }
 return {p,received,ts,ask};
}
