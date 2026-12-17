// Standalone paper replay. Never reads account credentials or sends orders.
import {add} from './pathsignal.mjs';
import {request,validateHistory} from '../../books/fetch.mjs';
import {indexed} from '../../books/archive.mjs';
import {WEEK,quoteProblem,replay} from '../../books/ledger.mjs';
import {tickerAt} from '../../../world-quotes.mjs';
import {existsSync,writeFileSync,readFileSync,mkdirSync,renameSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
const root='research/data/pathwatch/',start=1797499800,end=start+13*WEEK;
mkdirSync(root,{recursive:true});
function save(name,data){
 writeFileSync(root+name+'.tmp',JSON.stringify(data));
 renameSync(root+name+'.tmp',root+name);
}
const rows=[],key='7,time,1,2';
let next=start,missing=0,pending=null;
function status(error=null){
 const log=[],a=replay(rows,start,end,{delay:5,log});
 save('status.json',{pid:process.pid,updated:new Date(),start,end,next,windows:(next-start)/900,missing,pending,error,net:a.net,cash:a.endingCash,drawdown:a.drawdown,blocks:a.blocks,log});
}
async function observe(t){
 const ticker=tickerAt('WXBTC15M',t*1000).ticker;
 const url='https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+ticker;
 const file=t+'.json';
 if(!existsSync(root+file)){
  const book=await request(url+'/price-history?startTs='+(t+300)+'&endTs='+(t+435)+'&resolution=1');
  if(book)validateHistory(book,t+300,t+435);
  save(file,{ticker,book,observed:Date.now()/1000});
 }
 const r=JSON.parse(readFileSync(root+file));assert.equal(r.ticker,ticker);
 const b=indexed(r.book,t,436),g={[key]:[]};
 if(Array.from({length:121},(_,i)=>b[i+300]).some(x=>!x)||!b[425]||!b[430]){missing++;return true;}
 add(g,t,b,7);
 const o=g[key][0];
 if(!o||quoteProblem(o.fast)||o.fast.ask>o.limit+1e-12)return true;
 pending=o;
 const m=await request(url);
 assert(m.ticker===ticker&&m.openTime===t&&m.closeTime===t+900);
 const settled=Math.max(t+900,m.closedAt||0)+60;
 if(m.status!=='finalized'||!['yes','no'].includes(m.result)||settled>Date.now()/1000)return false;
 rows.push({...o,five:o.fast,up:m.result==='yes',settled});pending=null;
 return true;
}
if(process.argv.includes('--check')){console.log(await observe(1797271200),rows.length,rows[0]?.side);process.exit();}
while(next<end){
 try{
  while(next<end&&next+450<=Date.now()/1000){
   if(!await observe(next))break;
   next+=900;
  }
  status();
 }catch(e){status(String(e));}
 await sleep(30000);
}
