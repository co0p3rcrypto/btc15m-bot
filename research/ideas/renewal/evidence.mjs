import {priceSeries,readData,outcomes} from '../../books/archive.mjs';
import {WEEK,START,sum,serialize,quoteProblem} from '../../books/ledger.mjs';
import {signal} from './signal.mjs';
import {writeFileSync} from 'node:fs';
import data from './companions.json' with {type:'json'};
import verified from './verified.json' with {type:'json'};
import assert from 'node:assert/strict';
const labels=outcomes(),px=priceSeries(),possible=[];
for(const [t,,,b,a,f] of readData('renewal-panel.json')){
  const x=signal(t,px,()=>0);
  if(!x)continue;
  const [q,check,fill]=[b,a,f].map(v=>v?.[x.side]);
  if([q,check,fill].some(v=>v&&quoteProblem(v)))continue;
  if(q&&[check,fill].some(v=>v&&v.ask+.04>q.ask+1e-12))continue;
  if(!q||!check||!fill)possible.push(t);
}
const rows=verified.map(v=>({...v,week:Math.floor((v.t-START)/WEEK)+1,
  uncertain:possible.filter(t=>labels.get(t).settled<=v.t+306&&labels.get(t).settled>v.t+306-WEEK).length}));
const gains=Object.values(data.results).map(x=>x.base.weekly.map((v,i)=>v-data.ref.base.weekly[i]));
assert.equal(gains.length,40);
const target=data.results['combined-gap'].base.gain;
const blocks=gains.map(g=>Array.from({length:13},(_,i)=>g[i*2]+g[i*2+1]));
let extreme=0;
for(let mask=0;mask<8192;mask++){
  const best=Math.max(...blocks.map(b=>sum(b.map((v,i)=>mask&(1<<i)?v:-v))));
  extreme+=Number(best>=target-1e-9);
}
const activeWeeks=[...new Set(rows.map(x=>x.week))];
const result={adjustedP:extreme/8192,possible:possible.length,
  complete:rows.filter(r=>!r.uncertain).length,completeGain:sum(rows.filter(r=>!r.uncertain).map(r=>r.profit)),
  continuousGain:sum(rows.filter(r=>r.continuous).map(r=>r.profit)),
  leaveOut:activeWeeks.map(week=>({week,gain:sum(rows.filter(r=>r.week!==week).map(r=>r.profit))})),
  uncertainty:rows.map(({t,uncertain})=>({t,uncertain}))};
console.log(result);
writeFileSync('research/ideas/renewal/evidence.json',serialize(result));
if(process.argv.includes('--refresh')){
  const {request,validateHistory}=await import('../../books/fetch.mjs');
  const {indexed}=await import('../../books/archive.mjs');
  const {tickerAt}=await import('../../../world-quotes.mjs');
  const checks=[];
  for(const t of possible.filter(t=>rows.some(v=>labels.get(t).settled<=v.t+306&&labels.get(t).settled>v.t+306-WEEK))){
    const ticker=tickerAt('WXBTC15M',t*1000).ticker;
    const url='https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+ticker;
    const book=await request(url+'/price-history?startTs='+(t+300)+'&endTs='+(t+315)+'&resolution=1');
    if(book)validateHistory(book,t+300,t+315);
    const b=indexed(book,t+300,16),x=signal(t,px,()=>0);
    const asks=[0,5,15].map(i=>b[i]?.[x.side]??null);
    const rejected=asks.some(q=>q&&quoteProblem(q))||(asks[0]&&asks.slice(1).some(q=>q&&q.ask+.04>asks[0].ask+1e-12));
    checks.push({t,status:rejected?'rejected':asks.includes(null)?'missing':'eligible',asks});
  }
  writeFileSync('research/ideas/renewal/recheck.json',serialize(checks));
  console.log(checks.length,checks.filter(x=>x.status!=='missing').map(x=>[x.t,x.status]));
}
