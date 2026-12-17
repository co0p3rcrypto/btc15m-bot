import {start,end,offsets,root} from './measure.mjs';
import {indexed} from '../../books/archive.mjs';
import {median,sum,serialize} from '../../books/ledger.mjs';
import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const read=f=>JSON.parse(readFileSync(f));
const summary=a=>{
 const n=a.length;
 if(!n)return {n};
 const x=a.toSorted((p,q)=>p-q);
 return {n,mean:sum(x)/n,median:median(x),p90:x[Math.ceil(.9*n)-1],p95:x[Math.ceil(.95*n)-1],max:x.at(-1)};
};
export function compare(data,now=Date.now()){
 const latency=[],recorded=[],pairs=[],lags=Array.from({length:21},(_,i)=>i-10);
 const diffs=new Map(lags.map(i=>[i,[]])),receivedDiff=[],completeLag=new Map(lags.map(i=>[i,[]]));
 const bookAt=b=>b?[b.yes.bid,b.yes.ask,b.no.bid,b.no.ask]:null;
 const distance=(a,b)=>Math.max(Math.abs(a[1]-b[1]),Math.abs(a[3]-b[3]));
 const gates={};
 let missing=0,errors=0,expected=0,counted=0,archiveMissing=0,early=0;
 for(const {t,ticks,book} of data){
  const observed=new Map();
  for(const s of offsets){
   const r=ticks[s];
   if(now<(t+s+1)*1000+4000&&!r)continue;
   expected++;
   if(!r){missing++;continue;}
   if(r.error){errors++;continue;}
   assert(r.s===s&&r.t===t&&r.received>=r.begin);
   if(r.begin<(t+s+1)*1000){early++;continue;}
   latency.push(r.received-r.begin);
   if(!book)continue;
   const at=bookAt(book[s]),v=r.prices;
   observed.set(s,r);
   if(!at){archiveMissing++;continue;}
   const d=distance(at,v);
   recorded.push(d);
   const rr=Math.floor(r.received/1000)-t-1,actual=bookAt(book[rr]);
   if(actual)receivedDiff.push(distance(actual,v));
   pairs.push({t,s,d,ms:r.received-r.begin});
   const comparable=lags.every(l=>book[s+l]);
   for(const l of lags){
    const u=bookAt(book[s+l]);if(!u)continue;
    const diff=distance(u,v);
    diffs.get(l).push(diff);
    if(comparable)completeLag.get(l).push(diff);
   }
  }
  if(!book)continue;
  counted++;
  for(const s of [300,420,540]){
   for(const side of [1,3])for(const c of [0,2,4])for(const wait of [5,10]){
    const times=[s,s+5,s+5+wait];
    if(!times.every(j=>observed.has(j)&&book[j]))continue;
    const a=times.map(j=>bookAt(book[j])),r=times.map(j=>observed.get(j).prices);
    const test=([q,u,f])=>q[side]>=.15&&q[side]<=.674&&u[side]<=q[side]-c/100+1e-12&&
     u[side]-u[side-1]<=q[side]-q[side-1]+1e-12&&f[side]<=q[side]-c/100+1e-12;
    const key=c+'c_'+wait+'s',row=gates[key]??={pairs:0,archiveOnly:0,contemporaneousOnly:0,both:0,neither:0};
    row.pairs++;
    const z=test(a),y=test(r);row[z&&y?'both':z?'archiveOnly':y?'contemporaneousOnly':'neither']++;
   }
  }
 }
 return {expected,counted,missing,errors,early,archiveMissing,latency:summary(latency),nominal:summary(recorded),
  exact:recorded.filter(v=>v<1e-6).length,withinCent:recorded.filter(v=>v<=.010001).length,received:summary(receivedDiff),
  byLag:Object.fromEntries(lags.map(l=>[l,summary(diffs.get(l))])),
  commonSupport:Object.fromEntries(lags.map(l=>[l,summary(completeLag.get(l))])),gates};
}
export function dataFromDisk(){
 const rows=[];
 for(let t=start;t<end;t+=900){
  if(t*1000>Date.now())break;
  const ticks={};
  for(const s of offsets){
   const f=root+t+'-'+s+'.json';
   if(existsSync(f))ticks[s]=read(f);
  }
  const f=root+t+'-book.json',r=existsSync(f)?read(f):null;
  if(r)assert.equal(r.t,t);
  rows.push({t,ticks,book:r?indexed(r.book,t,571):null});
 }
 return rows;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const a=compare(dataFromDisk());
 const {byLag,commonSupport,gates,...out}=a;
 console.log(out,Object.entries(commonSupport).filter(([,v])=>v.n).sort((x,y)=>x[1].mean-y[1].mean).slice(0,1));
 if(process.argv.includes('--final')){
  assert(Date.now()>=(end-310)*1000);
  writeFileSync('research/ideas/delivery/results.json',serialize(a));
 }
}
