import {writeFileSync} from 'node:fs';
import {request,validateHistory} from '../../books/fetch.mjs';
import {tickerAt} from '../../../world-quotes.mjs';
import {signal} from './signal.mjs';
const start=1797465600,end=start+14*900;
const bars=[],markets={};
for(let t=start-60;t<end;t+=1000){
  const n=Math.min(end-t,1000);
  const data=await request('https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1s&startTime='+t*1000+'&limit='+n);
  if(data?.length!==n)throw Error('Incomplete bars');
  data.forEach((r,i)=>{
    if(r[0]!==1000*(t+i)||r[6]!==r[0]+999||!(+r[4]>0)||!Number.isFinite(2*r[9]-r[5]))throw Error('Invalid bar');
    bars.push([Math.fround(+r[4]),Math.fround(2*r[9]-r[5])]);
  });
}
for(let t=start;t<end;t+=900){
  const x=signal(t,s=>bars[s-start+60][0],s=>bars[s-start+60][1]);
  if(!x)continue;
  const ticker=tickerAt('WXBTC15M',t*1000).ticker;
  const url='https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+ticker;
  const book=await request(url+'/price-history?startTs='+(t+300)+'&endTs='+(t+310)+'&resolution=1');
  validateHistory(book,t+300,t+310);
  const m=await request(url);
  if(m?.ticker!==ticker||m.openTime!==t||m.closeTime!==t+900||m.status!=='finalized'||!['yes','no'].includes(m.result))throw Error('Settlement '+ticker);
  markets[t]={book,up:m.result==='yes',settled:Math.max(t+900,m.closedAt||0)+60};
}
writeFileSync('research/data/renewal-intraday.json',JSON.stringify({start,end,bars,markets}));
console.log(Object.keys(markets));
