import {request,validateHistory} from '../../books/fetch.mjs';
import {tickerAt} from '../../../world-quotes.mjs';
import {END} from '../../books/ledger.mjs';
import {existsSync,mkdirSync,writeFileSync} from 'node:fs';
const dir='research/data/renewal-early';
mkdirSync(dir,{recursive:true});
let next=1781136000;
async function worker(){
  while(next<1781512200){
    const t=next;next+=900;
    const file=dir+'/'+t+'.json';
    if(existsSync(file))continue;
    const ticker=tickerAt('WXBTC15M',t*1000).ticker;
    const url='https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+ticker;
    const book=await request(url+'/price-history?startTs='+t+'&endTs='+(t+330)+'&resolution=1');
    if(book)validateHistory(book,t,t+330);
    writeFileSync(file,JSON.stringify({t,ticker,book}));
  }
}
await Promise.all(Array.from({length:4},worker));
