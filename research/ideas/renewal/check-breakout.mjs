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
const rows=[];
let coverage=0,candidates=0;
for(let t=END;t<1797465600;t+=900){
  const r=readData('renewal-check/'+t+'.json');
  assert(r.t===t&&r.ticker===tickerAt('WXBTC15M',t*1000).ticker);
  if(!r.book)continue;
  validateHistory(r.book,t,t+315);
  const b=indexed(r.book,t,316);
  const x=signal(t,s=>prices.get(s),()=>0);
  let side=x?.side;
  if(!x){
    let count=0,gap=0,longest=0;
    for(let i=0;i<=300;i++){
      if(b[i]&&b[i].spread<=.06){gap=0;count++;}
      else longest=Math.max(longest,++gap);
    }
    if(count<240||longest>10||!b[270]||!b[300]||b[270].spread>.06||b[300].spread>.06)continue;
    coverage++;
    const before=Math.round(b[270].mid*10000)-5000,now=Math.round(b[300].mid*10000)-5000;
    if(Math.abs(before)>300||Math.abs(now)<800)continue;
    side=now>0?'yes':'no';
    candidates++;
  }
  const [q,trigger,ten]=[300,305,315].map(i=>b[i]?.[side]);
  const cut=x ? .04 : .02;
  if([q,trigger,ten].some(v=>quoteProblem(v))||Math.max(trigger.ask,ten.ask)+cut>q.ask+1e-12)continue;
  const m=await request('https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+r.ticker);
  assert(m.ticker===r.ticker&&m.openTime===t&&m.closeTime===t+900&&m.status==='finalized'&&['yes','no'].includes(m.result));
  rows.push({t,s:305,side,q,ten,cut,primary:!!x,up:m.result==='yes',settled:Math.max(t+900,m.closedAt||0)+60});
}
function score(input){
  const log=[],{trades,wins,net,drawdown}=replay(input,END,END+WEEK,{delay:10,log});
  return {trades,wins,net,drawdown,log};
}
const primary=score(rows.filter(r=>r.primary)),extra=score(rows.filter(r=>!r.primary)),combined=score(rows);
assert.equal(primary.trades,5);
assert.equal(primary.net,2.226311);
const full=score(rows.map(r=>({...r,ten:{...r.ten,ask:r.q.ask-r.cut}})));
const result={coverage,candidates,primary,extra,combined,full};
writeFileSync('research/ideas/renewal/check-breakout.json',serialize(result));
console.log(coverage,candidates,extra,combined.net,full.net);
