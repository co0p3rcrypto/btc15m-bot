// Bounded public measurement, fixed start and stop times. No order methods.
import {getWorld,getFox,getPoly,getFoxId,getPolyId,start,end,times,root,worldURL} from './feeds.mjs';
import {validateHistory} from '../../books/fetch.mjs';
import {existsSync,readFileSync,writeFileSync,mkdirSync,renameSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const file=(t,n)=>root+t+'-'+n+'.json';
const read=f=>JSON.parse(readFileSync(f));
function save(f,v){
 assert(!existsSync(f));
 writeFileSync(f+'.part',JSON.stringify(v));renameSync(f+'.part',f);
}
async function until(ms){while(Date.now()<ms)await wait(ms-Date.now());}
export async function archive(t){
 const f=file(t,'history');
 if(existsSync(f)||Date.now()<(t+610)*1000)return;
 const lo=t+120,hi=t+599;
 const r=await fetch(worldURL(t)+'/price-history?startTs='+lo+'&endTs='+hi+'&resolution=1',{
  headers:{Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'},
  signal:AbortSignal.timeout(15000)});
 if(!r.ok){await r.body?.cancel();throw Error('History HTTP '+r.status);}
 const book=await r.json();validateHistory(book,lo,hi);
 save(f,{t,book,received:Date.now()});
}
async function observe(t){
 let fox,poly,seen=0;
 for(const s of times){
  const at=(t+s)*1000;
  if(!fox||!poly){
   const m=file(t,s+'-id');
   if(!existsSync(m)&&Date.now()<at-11000){
    await until(at-25000);
    if(Date.now()<at-11000){
     const [a,b]=await Promise.all([fox?null:getFoxId(t),poly?null:getPolyId(t)]);
     save(m,{t,s,fox:a,poly:b});
    }
   }
   if(existsSync(m)){
    const z=read(m);
    if(z.fox?.data&&z.fox.received<at)fox=z.fox;
    if(z.poly?.data&&z.poly.received<at)poly=z.poly;
   }
  }
  for(const j of [0,5,10,15,30]){
   const f=file(t,s+'-'+j),target=at+1000*j;
   if(existsSync(f)||Date.now()>target+500)continue;
   await until(target);
   if(Date.now()>target+500)continue;
   const [world,a,b]=await Promise.all([getWorld(t),!j&&fox?getFox(fox.data):null,!j&&poly?getPoly(poly.data):null]);
   save(f,{t,s,j,target,world,...(j?{}:{fox:a,poly:b,foxId:fox??null,polyId:poly??null})});
   seen++;
  }
 }
 await until((t+610)*1000);
 try{await archive(t);}catch(e){console.log(t,'history missing',e.message);}
 console.log(new Date().toISOString(),t,seen,!!fox,!!poly);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 mkdirSync(root,{recursive:true});
 if(process.argv.includes('--history')){
  for(let t=start;t<end&&Date.now()>(t+610)*1000;t+=900)if(!existsSync(file(t,'history'))){await archive(t);await wait(1200);}
 }else{
  console.log('public paired observation',new Date(start*1000).toISOString(),new Date(end*1000).toISOString());
  for(let t=start;t<end;t+=900)if(Date.now()<(t+610)*1000)await observe(t);
 }
}
