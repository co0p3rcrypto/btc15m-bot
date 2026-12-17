import {readFileSync,writeFileSync,existsSync,renameSync,mkdirSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {setTimeout as pause} from 'node:timers/promises';
import {tickerAt} from '../../../world-quotes.mjs';
import {request,validateHistory} from '../../books/fetch.mjs';
import {indexed} from '../../books/archive.mjs';
import assert from 'node:assert/strict';
export const start=1783900800,end=1797206400,folder='research/data/hourbridge/';
function path(t){return folder+t+'.json.gz';}
export function load(t){
 const row=JSON.parse(gunzipSync(readFileSync(path(t))));
 assert(t===row.t&&row.ticker===tickerAt('WXBTC60M',t*1000).ticker);
 if(row.book)validateHistory(row.book,t,t+2699);
 return indexed(row.book,t,2700);
}
async function acquire(){
 mkdirSync(folder,{recursive:true});
 let fetched=0,missing=0;
 for(let t=start;t<end;t+=3600){
  const file=path(t);
  if(existsSync(file))continue;
  const ticker=tickerAt('WXBTC60M',t*1000).ticker;
  const url='https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+ticker;
  const book=await request(url+'/price-history?startTs='+t+'&endTs='+(t+2699)+'&resolution=1');
  if(book)validateHistory(book,t,t+2699);else missing++;
  writeFileSync(file+'.tmp',gzipSync(JSON.stringify({t,ticker,book}),{level:2}));
  renameSync(file+'.tmp',file);
  if(++fetched%250===0)console.log(new Date().toISOString(),fetched,missing);
  await pause(300);
 }
 console.log('finished',fetched,missing);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await acquire();
