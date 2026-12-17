import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {request,validateHistory} from '../../books/fetch.mjs';
import {indexed,readData} from '../../books/archive.mjs';
import {tickerAt} from '../../../world-quotes.mjs';
import {END,WEEK,quoteProblem,replay,serialize} from '../../books/ledger.mjs';
import {signal} from './signal.mjs';
import assert from 'node:assert/strict';
const prices=new Map();
for(const day of [14,15,16]){
  const file='research/data/binance1s/BTCUSDT-1s-2026-12-'+day+'.zip';
  const csv=execFileSync('unzip',['-p',file],{encoding:'utf8',maxBuffer:48000000});
  for(const line of csv.trim().split('\n')){
    const x=line.split(',');
    prices.set(Number(x[0])/1e6,Math.fround(Number(x[4])));
  }
}
import {START} from '../../books/ledger.mjs';
import {priceSeries} from '../../books/archive.mjs';
import {order,score} from './long.mjs';
const px=priceSeries(),tail=readData('renewal-tail.json');
const get=t=>t<END?px(t):t<1797465600?prices.get(t):tail[t-1797465600];
const start=1781136000+53*900,stop=1797480000;
const rows=readData('long-orders.json').baseline;
const details=[];
let unavailable=0;
for(let t=start;t<stop;t+=900){
  if(t>=START&&t<END)continue;
  const early=t<START;
  const r=readData((early?'renewal-early/':'renewal-check/')+t+'.json');
  assert.equal(r.t,t);
  assert.equal(r.ticker,tickerAt('WXBTC15M',t*1000).ticker);
  if(!r.book){unavailable++;continue;}
  validateHistory(r.book,t,t+(early?330:315));
  const b=indexed(r.book,t,316);
  const path=Array.from({length:301},(_,i)=>b[i]&&b[i].spread<=.06?Math.round(b[i].mid*10000):null);
  const o=order(t,get,path,b[300],b[305],b[315],null,'baseline',null);
  if(!o)continue;
  const m=await request('https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+r.ticker);
  assert(m.ticker===r.ticker&&m.openTime===t&&m.closeTime===t+900&&m.status==='finalized'&&['yes','no'].includes(m.result));
  const row={...o,up:m.result==='yes',settled:Math.max(t+900,m.closedAt||0)+60};
  rows.push(row);details.push(row);
}
rows.sort((a,b)=>a.t-b.t);
const weeks=(stop-start)/WEEK;
function run(full){
  const {result:r,log}=score(rows,start,start+Math.ceil(weeks)*WEEK,full);
  const pnl=(a,b)=>log.filter(x=>x.t>=a&&x.t<b).reduce((s,x)=>s+x.profit,0);
  return {net:r.net,ending:r.endingCash,meanObserved:r.net/weeks,drawdown:r.drawdown,trades:r.trades,wins:r.wins,blocks:r.blocks,complete:r.weekly.slice(0,Math.floor(weeks)),partial:r.weekly.at(-1),early:pnl(start,START),middle:pnl(START,END),checkpoint:pnl(END,1797465600),latest:pnl(1797465600,stop)};
}
const result={start,stop,weeks,windows:(stop-start)/900,unavailable,base:run(false),full:run(true),details};
assert(Math.abs(result.base.middle-43.968717)<1e-6);
assert(Math.abs(result.base.checkpoint-2.226311)<1e-6);
console.log({...result,details:details.length});
writeFileSync('research/ideas/renewal/extended.json',serialize(result));
