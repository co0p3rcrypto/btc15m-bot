// Public, read-only history for the final BTC5M window of each quarter-hour (start t%900==600).
// It shares its close with the BTC15M window. No credential, account, order or live service.
// From repository root: node research/books/fetch-final5.mjs
import {existsSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {tickerAt} from '../../world-quotes.mjs';
import {request,validateHistory,fileFor} from './fetch.mjs';
const BASE='https://markets-api-proxy.world-xyz.workers.dev/api/v1',series='WXBTC5M';
const [start,end]=[1783931400+600,1797237000];
mkdirSync('research/data/history/'+series,{recursive:true});
const todo=[];for(let t=start;t<end;t+=900)if(!existsSync(fileFor(series,t)))todo.push(t);
console.log('final 5m missing',todo.length);
let n=0,empty=0,failed=0;
async function worker(){while(todo.length){
  const t=todo.shift(),file=fileFor(series,t),ticker=tickerAt(series,t*1000).ticker,lo=t,hi=t+299;
  try{const book=await request(BASE+'/market/'+ticker+'/price-history?startTs='+lo+'&endTs='+hi+'&resolution=1');
    if(book)validateHistory(book,lo,hi);if(!book||(!book.yes.length&&!book.no.length))empty++;
    writeFileSync(file+'.part',gzipSync(JSON.stringify({ticker,t,lo,hi,book}),{level:3}));renameSync(file+'.part',file);
  }catch(err){console.error(ticker,err.message);if(++failed>=10)throw err;}
  if(++n%500===0)console.log(n,new Date(t*1000).toISOString(),'empty',empty,'failed',failed);
}}
await Promise.all(Array.from({length:6},worker));
console.log('done',n,'empty',empty,'failed',failed);
