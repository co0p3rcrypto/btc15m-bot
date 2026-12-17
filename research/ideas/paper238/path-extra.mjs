import {add} from './pathsignal.mjs';
import {request,validateHistory} from '../../books/fetch.mjs';
import {indexed} from '../../books/archive.mjs';
import {END,START,WEEK,quoteProblem,replay,serialize} from '../../books/ledger.mjs';
import {tickerAt} from '../../../world-quotes.mjs';
import {existsSync,writeFileSync,readFileSync,mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
const dir='research/data/path-extra/';
mkdirSync(dir,{recursive:true});
const results={};
for(const [name,start,end] of [['later',END,1797498900],['early',1781183700,START]]){
 const key='7,time,1,2',groups={[key]:[]},rows=[];
 let next=start,missing=0;
 async function worker(){
  while(next<end){
   const t=next;next+=900;
   const ticker=tickerAt('WXBTC15M',t*1000).ticker;
   const url='https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+ticker;
   const file=dir+t+'.json';
   if(!existsSync(file)){
    const book=await request(url+'/price-history?startTs='+(t+300)+'&endTs='+(t+435)+'&resolution=1');
    if(book)validateHistory(book,t+300,t+435);
    writeFileSync(file,JSON.stringify({ticker,book}));
   }
   const r=JSON.parse(readFileSync(file));assert.equal(r.ticker,ticker);
   const b=indexed(r.book,t,436);
   if(Array.from({length:121},(_,j)=>b[300+j]).some(x=>!x)){missing++;continue;}
   add(groups,t,b,7);
   const o=groups[key].at(-1);
   if(o?.t!==t)continue;
   const m=await request(url);
   assert(m.ticker===ticker&&m.openTime===t&&m.closeTime===t+900&&m.status==='finalized'&&['yes','no'].includes(m.result));
   rows.push({...o,up:m.result==='yes',settled:Math.max(t+900,m.closedAt||0)+60});
  }
 }
 await Promise.all(Array.from({length:3},worker));
 function test(mode){
  const log=[];
  const input=rows.sort((a,b)=>a.t-b.t).flatMap(r=>{
   const q=mode==='slow'?r.slow:r.fast;
   return quoteProblem(q)||q.ask>r.limit+1e-12?[]:[{...r,ten:mode==='cap'?{...q,ask:r.limit}:q}];
  });
  const a=replay(input,start,start+WEEK,{delay:10,log});
  return {net:a.net,trades:a.trades,log};
 }
 results[name]={start,end,windows:(end-start)/900,missing,orders:rows.length,fast:test('fast'),slow:test('slow'),cap:test('cap')};
 console.log(results[name]);
 writeFileSync('research/ideas/paper238/path-extra.json',serialize(results));
}
