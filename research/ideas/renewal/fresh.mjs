import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {request,validateHistory} from '../../books/fetch.mjs';
import {indexed} from '../../books/archive.mjs';
import {tickerAt} from '../../../world-quotes.mjs';
import {END,WEEK,intent,replay,worst,serialize} from '../../books/ledger.mjs';
const stop=1797465600;
const prices=new Map();
for(const d of [14,15,16]){
  const f='research/data/binance1s/BTCUSDT-1s-2026-12-'+d+'.zip';
  for(const line of execFileSync('unzip',['-p',f],{encoding:'utf8',maxBuffer:48000000}).trim().split('\n')){
    const x=line.split(','),t=Math.floor(Number(x[0])/1e6),p=Math.fround(Number(x[4]));
    if(!Number.isSafeInteger(t)||!(p>0)||prices.has(t))throw Error('Invalid bar');
    prices.set(t,p);
  }
}
const base='https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/';
const rows=[];
let signals=0;
for(let t=END;t<stop;t+=900){
  function price(s){
    const p=prices.get(t+s);
    if(!p)throw Error('Missing bar '+(t+s));
    return p;
  }
  let opening=0;
  for(let s=-60;s<0;s++)opening+=price(s)/60;
  let side=0,changes=0,last=-1;
  for(let s=1;s<=300;s++){
    const r=Math.log(price(s)/opening),next=r>.00015?1:r<-.00015?-1:0;
    if(next&&next!==side){if(side)changes++;side=next;last=s;}
  }
  if(changes<3||last<270)continue;
  signals++;
  const ticker=tickerAt('WXBTC15M',t*1000).ticker;
  const url=base+ticker;
  const book=await request(url+'/price-history?startTs='+(t+300)+'&endTs='+(t+310)+'&resolution=1');
  if(book)validateHistory(book,t+300,t+310);
  const sparse=[];
  indexed(book,t+300,11).forEach((value,i)=>{sparse[300+i]=value;});
  const ticket=intent(sparse,300,side>0?'no':'yes');
  if(!ticket)continue;
  const m=await request(url);
  if(m?.ticker!==ticker||m.openTime!==t||m.closeTime!==t+900||m.status!=='finalized'||!['yes','no'].includes(m.result))throw Error('Unverified settlement '+ticker);
  rows.push({...ticket,t,up:m.result==='yes',settled:Math.max(t+900,m.closedAt||0)+60});
}
function evaluate(limit,delay,extra){
  return replay(rows,END,END+WEEK,{delay,extra,exclude:limit?r=>{
    const arrival=delay===5?r.five:r.ten;
    return arrival&&worst(arrival.ask,extra)>worst(r.q.ask)+1e-12;
  }:null});
}
const results={start:END,stop,days:(stop-END)/86400,signals,eligible:rows.length};
for(const [name,limit] of [['original',false],['limited',true]]){
  results[name]={};
  for(const [variant,d,e] of [['base',5,0],['stress',5,.01],['slow',10,0]]){
    const x=evaluate(limit,d,e);
    // The ledger requires whole weeks. Only report cash P&L in the observed partial week.
    results[name][variant]={pnl:x.net,trades:x.trades,wins:x.wins,drawdown:x.drawdown,refused:x.refused,blocks:x.blocks};
  }
}
writeFileSync('research/ideas/renewal/fresh.json',serialize(results));
console.log(results);
