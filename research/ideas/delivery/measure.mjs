import {tickerAt} from '../../../world-quotes.mjs';
import {validateHistory} from '../../books/fetch.mjs';
import {mkdirSync,existsSync,writeFileSync,renameSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
export const start=1797500700,end=1797585300,offsets=[300,305,310,315,320,420,425,430,435,540,545,550,555];
export const root='research/data/delivery/';
const host='https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/';
const headers={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
function save(file,value){
 writeFileSync(file+'.tmp',JSON.stringify(value));
 renameSync(file+'.tmp',file);
}
async function measure(t,s){
 const ticker=tickerAt('WXBTC15M',t*1000).ticker;
 const begin=Date.now();
 try{
  const r=await fetch(host+ticker,{headers,signal:AbortSignal.timeout(3800)});
  if(!r.ok){await r.body?.cancel();return {t,s,begin,received:Date.now(),error:r.status};}
  const data=await r.json(),received=Date.now();
  assert(data.ticker===ticker&&data.openTime===t&&data.closeTime===t+900&&data.status==='active'&&!data.result);
  const prices=[data.yesBid,data.yesAsk,data.noBid,data.noAsk].map(v=>v==null||v===""?NaN:Number(v));
  if(!prices.every(x=>Number.isFinite(x)&&x>0&&x<1)||prices[0]>prices[1]||prices[2]>prices[3])return {t,s,begin,received,error:"invalidBook"};
  return {t,s,begin,received,prices,date:r.headers.get('date'),age:r.headers.get('age'),cache:r.headers.get('cf-cache-status')};
 }catch(e){return {t,s,begin,received:Date.now(),error:e.name};}
}
async function history(t){
 const ticker=tickerAt('WXBTC15M',t*1000).ticker;
 const r=await fetch(host+ticker+'/price-history?startTs='+(t+270)+'&endTs='+(t+570)+'&resolution=1',{headers,signal:AbortSignal.timeout(15000)});
 if(!r.ok){await r.body?.cancel();throw Error('history HTTP '+r.status);}
 const book=await r.json();
 validateHistory(book,t+270,t+570);
 return {t,ticker,book};
}
async function until(target){
 while(Date.now()<target)await wait(Math.max(1,target-Date.now()));
}
async function main(){
 mkdirSync(root,{recursive:true});
 if(process.argv.includes('--check')){
  const t=Math.floor(Date.now()/900000)*900;
  console.log(await measure(t,Math.floor(Date.now()/1000)-t-1));
  return;
 }
 let errors=0;
 for(let t=start;t<end;t+=900){
  for(const s of offsets){
   const file=root+t+'-'+s+'.json',target=(t+s+1)*1000;
   if(existsSync(file)||Date.now()>target+500)continue;
   await until(target);
   if(Date.now()>target+500)continue;
   const r=await measure(t,s);
   save(file,r);
   if([401,403,429].includes(r.error))throw Error('Public price service unavailable '+r.error);
   errors=r.error&&r.error!=="invalidBook"?errors+1:0;
   if(errors>=12)throw Error('Repeated unavailable measurements');
  }
  const file=root+t+'-book.json';
  if(existsSync(file)||Date.now()>(t+900)*1000)continue;
  await until((t+590)*1000);
  if(Date.now()>(t+900)*1000)continue;
  try{save(file,await history(t));}
  catch(e){
   if(/401|403|429/.test(e.message))throw e;
   console.log(t,e.message);
  }
  console.log('window complete',t);
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
