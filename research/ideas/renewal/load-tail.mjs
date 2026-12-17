import {request,validateHistory} from '../../books/fetch.mjs';
import {tickerAt} from '../../../world-quotes.mjs';
import {END} from '../../books/ledger.mjs';
import {existsSync,mkdirSync,writeFileSync} from 'node:fs';
const dir='research/data/renewal-check';
mkdirSync(dir,{recursive:true});
let next=1797465600;
async function worker(){
  while(next<1797480000){
    const t=next;next+=900;
    const file=dir+'/'+t+'.json';
    if(existsSync(file))continue;
    const ticker=tickerAt('WXBTC15M',t*1000).ticker;
    const url='https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+ticker;
    const book=await request(url+'/price-history?startTs='+t+'&endTs='+(t+315)+'&resolution=1');
    if(book)validateHistory(book,t,t+315);
    writeFileSync(file,JSON.stringify({t,ticker,book}));
  }
}
await Promise.all(Array.from({length:4},worker));
const bars=[];
for(let t=1797465600;t<1797480000;t+=1000){
  const n=Math.min(1000,1797480000-t);
  const data=await request('https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1s&startTime='+t*1000+'&limit='+n);
  if(data.length!==n||data.some((x,i)=>x[0]!==1000*(t+i)||x[6]!==x[0]+999||!(+x[4]>0)))throw Error('Bad bars');
  bars.push(...data.map(x=>Math.fround(+x[4])));
}
writeFileSync('research/data/renewal-tail.json',JSON.stringify(bars));
