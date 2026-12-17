import rows from './checkpoint-rows.json' with {type:'json'};
import {request,validateHistory} from '../../books/fetch.mjs';
import {tickerAt} from '../../../world-quotes.mjs';
import {indexed} from '../../books/archive.mjs';
import {END,WEEK,quoteProblem,replay,serialize} from '../../books/ledger.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const tickets=[];
for(const r of rows){
  if(quoteProblem(r.five)||r.five.ask+.04>r.q.ask+1e-12)continue;
  const t=r.t,ticker=tickerAt('WXBTC15M',t*1000).ticker;
  const base='https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/';
  const book=await request(base+ticker+'/price-history?startTs='+(t+300)+'&endTs='+(t+315)+'&resolution=1');
  validateHistory(book,t+300,t+315);
  const b=indexed(book,t+300,16);
  assert.equal(b[0][r.side].ask,r.q.ask);
  assert.equal(b[5][r.side].ask,r.five.ask);
  const q=b[15]?.[r.side];
  tickets.push({t,side:r.side,ask315:q??null,accepted:!quoteProblem(q)&&q.ask+.04<=r.q.ask+1e-12});
}
const selected=tickets.filter(x=>x.accepted).map(x=>({...rows.find(r=>r.t===x.t),s:305,ten:x.ask315}));
const score=orders=>{
  const {trades,wins,net,drawdown}=replay(orders,END,END+WEEK,{delay:10});
  return {trades,wins,net,drawdown};
};
const result={reused:true,tickets,base:score(selected),full:score(selected.map(r=>({...r,ten:{...r.ten,ask:r.q.ask-.04}})))};
console.log(result.base,result.full);
writeFileSync('research/ideas/renewal/reused.json',serialize(result));
