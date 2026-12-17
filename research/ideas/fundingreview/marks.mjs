import {mkdirSync,writeFileSync,readFileSync,existsSync,renameSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
const root='research/data/fundingreview/marks/';
const first=Date.parse('2026-05-31T23:00:00Z'),last=Date.parse('2026-12-14T00:00:00Z');
const coins=['BTC','ETH','SOL','XRP','LTC','DOGE','ADA','LINK','AVAX','DOT'];
mkdirSync(root,{recursive:true});
async function json(url,params={}){
 for(let a=0;a<5;a++){
  const r=await fetch(url,{...params,signal:AbortSignal.timeout(25000)});
  if(r.ok)return r.json();
  await r.body?.cancel();
  if(![429,503,502].includes(r.status))throw Error('HTTP '+r.status);
  await wait(30000*(a+1));
 }
 throw Error('public history request unavailable');
}
function save(file,rows){
 for(let i=0;i<rows.length;i++){
  const [t,p]=rows[i];assert(Number.isSafeInteger(t)&&t%3600000===0&&p>0);
  if(i)assert(t>rows[i-1][0]);
 }
 writeFileSync(file+'.tmp',JSON.stringify(rows));renameSync(file+'.tmp',file);
}
for(const coin of coins){
 const file=root+coin+'-hl.json';
 if(!existsSync(file)){
  const raw=await json('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'candleSnapshot',req:{coin,interval:'1h',startTime:first,endTime:last}})});
  save(file,raw.map(r=>[r.t+3600000,+r.c]).filter(([t])=>t<=last));
  await wait(12000);
 }
 const f=root+coin+'-bn.json';
 if(!existsSync(f)){
  const rows=[];
  for(let t=first;t<last;t+=1000*3600000){
   const raw=await json('https://fapi.binance.com/fapi/v1/klines?'+new URLSearchParams({symbol:coin+'USDT',interval:'1h',limit:1000,startTime:t,endTime:last-1}));
   for(const z of raw){assert.equal(z[6],z[0]+3599999);rows.push([z[0]+3600000,+z[4]]);}
   await wait(400);
  }
  save(f,rows);
 }
 console.log(coin,...[file,f].map(x=>JSON.parse(readFileSync(x)).length));
}
