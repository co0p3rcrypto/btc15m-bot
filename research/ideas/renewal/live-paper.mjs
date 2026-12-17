import {request,validateHistory} from '../../books/fetch.mjs';
import {indexed} from '../../books/archive.mjs';
import {replay,WEEK} from '../../books/ledger.mjs';
import {frozen} from './frozen.mjs';
import {tickerAt} from '../../../world-quotes.mjs';
import {existsSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
const start=Date.parse('2026-12-17T05:00:00Z')/1000,now=Date.now()/1000,dir='research/data/frozen-forward';
mkdirSync(dir,{recursive:true});
const rows=[];
let windows=0,missing=0;
for(let t=start;t+960<=now&&t<start+13*WEEK;t+=900){
 const f=dir+'/'+t+'.json',ticker=tickerAt('WXBTC15M',t*1000).ticker;
 const url='https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+ticker;
 if(!existsSync(f)){
  const bars=await request('https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1s&startTime='+(t-60)*1000+'&limit=366');
  if(bars.length!==366||bars.some((r,i)=>r[0]!==1000*(t-60+i)||r[6]!==r[0]+999||!(+r[4]>0)))throw Error('bad bars');
  const book=await request(url+'/price-history?startTs='+t+'&endTs='+(t+315)+'&resolution=1');
  validateHistory(book,t,t+315);
  writeFileSync(f,JSON.stringify({ticker,book,px:bars.map(r=>Math.fround(+r[4]))}));
 }
 const r=JSON.parse(readFileSync(f));
 if(r.ticker!==ticker||r.px.length!==366)throw Error('bad cache');
 const b=indexed(r.book,t,316),path=Array.from({length:301},(_,j)=>b[j]&&b[j].spread<=.06?Math.round(b[j].mid*10000):null);
 const o=frozen(t,s=>r.px[s-t+60],path,b[300],b[305],b[315]);
 if(o){
  const m=await request(url);
  if(m.ticker!==ticker||m.openTime!==t||m.closeTime!==t+900)throw Error('identity');
  const settled=Math.max(t+900,m.closedAt||0)+60;
  if(m.status!=='finalized'||!['yes','no'].includes(m.result)||settled>now)break;
  rows.push({...o,up:m.result==='yes',settled});
 }
 windows++;if(!b[300]||!b[305]||!b[315])missing++;
}
const log=[],a=replay(rows,start,start+13*WEEK,{delay:10,log});
console.log({start,windows,missing,net:a.net,log});
