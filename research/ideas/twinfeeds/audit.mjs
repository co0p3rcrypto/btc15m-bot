// Count availability, validity and latency only. No settlements or P&L.
import {existsSync,readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {root,times,start,end} from './feeds.mjs';
import {worldError,externalError} from './rules.mjs';
export const read=f=>existsSync(f)?JSON.parse(readFileSync(f)):null;
export const readAt=(t,s,j)=>{
 const row=read(root+t+'-'+s+'-'+j+'.json');
 if(row)assert(row.t===t&&row.s===s&&row.j===j);
 return row;
};
export function quantiles(vals){
 if(!vals.length)return {n:0};
 const v=vals.toSorted((a,b)=>a-b);
 const at=f=>v[Math.floor(f*(v.length-1))];
 return {n:v.length,lo:v[0],p10:at(.1),median:at(.5),p90:at(.9),p99:at(.99),hi:v.at(-1)};
}
export function availability(now){
 const counts={},ms={},age={};
 let known=0,paired=0,archived=0,windows=0;
 function count(k,v,r){
  const c=counts[k]??={};
  const label=v||'usable';
  c[label]=(c[label]||0)+1;
  if(r?.data){
   (ms[k]??=[]).push(r.received-r.begin);
   if(Number.isSafeInteger(r.data.ts))(age[k]??=[]).push(r.received-r.data.ts);
  }
 }
 for(let t=start;t<end&&t*1000<now;t+=900){
  windows++;
  archived+=+existsSync(root+t+'-history.json');
  for(const s of times)for(const j of [0,5,10,15,30]){
   if((t+s+j+4)*1000>now)continue;
   const row=readAt(t,s,j);
   const w=worldError(row);
   count('world+'+j,w,row?.world);
   if(j!==0)continue;
   const a=externalError(row,'fox'),b=externalError(row,'poly');
   count('fox',a,row?.fox);count('poly',b,row?.poly);
   if(!b&&row.polyId.data.strike!==null)known++;
   if(!w&&!a&&!b)paired++;
  }
 }
 const quant=d=>Object.fromEntries(Object.entries(d).map(([k,v])=>[k,quantiles(v)]));
 return {windows,archived,known,paired,counts,receiptMs:quant(ms),quoteAgeMs:quant(age)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 console.log(JSON.stringify(availability(Date.now()),null,2));
