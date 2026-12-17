import {request,validateHistory} from '../../books/fetch.mjs';
import {indexed} from '../../books/archive.mjs';
import {WEEK} from '../../books/ledger.mjs';
import {tickerAt} from '../../../world-quotes.mjs';
import {decide,pressure,account} from './rule.mjs';
import {existsSync,readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
const root='research/data/paper238/',start=Date.parse('2026-12-17T09:15:00Z')/1000,end=start+13*WEEK;
mkdirSync(root,{recursive:true});
const save=(file,x)=>{writeFileSync(root+file+'.tmp',JSON.stringify(x,null,2));renameSync(root+file+'.tmp',root+file)};
const read=file=>JSON.parse(readFileSync(root+file));
const url=t=>'https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+tickerAt('WXBTC15M',t*1000).ticker;
async function collect(t){
 async function bars(perp,step,n){
  const host=perp?'https://fapi.binance.com/fapi/v1':'https://api.binance.com/api/v3';
  const a=await request(host+'/klines?symbol=BTCUSDT&interval='+(step===1?'1s':'1m')+'&startTime='+(t-60)*1000+'&limit='+n);
  assert(a?.length===n&&a.every((v,i)=>v[0]===(t-60+step*i)*1000&&v[6]===v[0]+step*1000-1&&+v[4]>0&&+v[5]>=0&&+v[9]>=0&&+v[9]<=+v[5]));
  return a;
 }
 const px=(await bars(false,1,366)).map(r=>Math.fround(+r[4]));
 const spot=await bars(false,60,6),perp=await bars(true,60,6);
 const book=await request(url(t)+'/price-history?startTs='+t+'&endTs='+(t+315)+'&resolution=1');
 validateHistory(book,t,t+315);
 const b=indexed(book,t,316),path=Array.from({length:301},(_,i)=>b[i]&&b[i].spread<=.06?Math.round(b[i].mid*10000):null);
 const order=decide(t,s=>px[s-t+60],path,b[300],b[305],b[315],b[310],pressure(spot,perp));
 return {t,observed:Date.now()/1000,missing:[300,305,310,315].filter(i=>!b[i]),order:order??null,px,spot,perp,book};
}
if(process.argv.includes('--check')){
 const x=await collect(start-1800);console.log('Dry run excluded',x.t,x.missing);process.exit(0);
}
let next=start,missing=0,pending=null;
const rows=[];
function status(error=null){
 const a=account(rows,start,13);
 save('status.json',{updated:new Date().toISOString(),pid:process.pid,start,end,next,windows:(next-start)/900,missing,pending,error,...a,weekly:a.weekly.slice(0,Math.ceil((next-start)/WEEK))});
}
while(next<end){
 try{
  while(next+325<=Date.now()/1000&&next<end){
   const file=next+'.json';
   if(!existsSync(root+file))save(file,await collect(next));
   const r=read(file);assert.equal(r.t,next);
   if(r.order){
    const m=await request(url(next));
    assert(m?.ticker===tickerAt('WXBTC15M',next*1000).ticker&&m.openTime===next&&m.closeTime===next+900);
    const settled=Math.max(next+900,m.closedAt||0)+60;
    if(m.status!=='finalized'||!['yes','no'].includes(m.result)||settled>Date.now()/1000){pending=r.order;break;}
    rows.push({...r.order,up:m.result==='yes',settled});pending=null;
   }
   missing+=Number(r.missing.length>0);next+=900;
  }
  status();
 }catch(e){status(String(e));console.error(new Date(),e);}
 await sleep(30000);
}
