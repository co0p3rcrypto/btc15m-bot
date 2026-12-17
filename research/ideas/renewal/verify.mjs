import {request,validateHistory} from '../../books/fetch.mjs';
import {tickerAt} from '../../../world-quotes.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import data from './companions.json' with {type:'json'};
const verified=[];
for(const trade of data.results['combined-gap'].base.added){
  const {t,side}=trade,ticker=tickerAt('WXBTC15M',t*1000).ticker;
  const url='https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+ticker;
  const m=await request(url),book=await request(url+'/price-history?startTs='+(t+300)+'&endTs='+(t+315)+'&resolution=1');
  validateHistory(book,t+300,t+315);
  assert(m.ticker===ticker&&m.status==='finalized'&&m.openTime===t&&m.closeTime===t+900&&['yes','no'].includes(m.result));
  assert.equal(trade.at,Math.max(t+900,m.closedAt||0)+60);
  function quote(s){
    const y=book.yes.find(r=>r.ts===t+s),n=book.no.find(r=>r.ts===t+s);
    if(!y||!n||y.slotId!==n.slotId)return null;
    const q=side==='yes'?y:n;
    return q.ask*q.askQty>=1&&q.ask>=q.bid&&q.bid>0?q.ask:null;
  }
  const asks=Array.from({length:16},(_,i)=>quote(300+i));
  const cap=asks[0]-.04;
  assert([0,5,15].every(i=>asks[i]&&asks[i]>=.1405&&asks[i]<=.674+1e-12));
  assert([5,15].every(i=>asks[i]<=cap+1e-12));
  const profit=(side===m.result?Math.floor(970000/(asks[15]+.005)):0)/1e6-1.01;
  assert(Math.abs(profit-trade.profit)<1e-7);
  verified.push({t,side,result:m.result,asks,profit,continuous:asks.slice(5).every(p=>p!=null&&p>=.1405&&p<=cap+1e-12)});
}
writeFileSync('research/ideas/renewal/verified.json',JSON.stringify(verified,null,2)+'\n');
console.log(verified.map(v=>[v.profit,v.continuous]));
