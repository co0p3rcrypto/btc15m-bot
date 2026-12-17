import {request,validateHistory} from '../../books/fetch.mjs';
import {indexed,priceSeries,readData} from '../../books/archive.mjs';
import {START,WEEK,replay,quoteProblem,serialize} from '../../books/ledger.mjs';
import {signal} from '../renewal/signal.mjs';
import {frozen} from '../renewal/frozen.mjs';
import {tickerAt} from '../../../world-quotes.mjs';
import {writeFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
const px=priceSeries();
async function bars(host,start,end,interval,symbol='BTCUSDT'){
 const step=interval==='1s'?1:60,out=[];
 for(let t=start;t<end;t+=step*1000){
  const n=Math.min(1000,(end-t)/step);
  const a=await request(host+'/klines?symbol='+symbol+'&interval='+interval+'&startTime='+t*1000+'&limit='+n);
  assert.equal(a.length,n);
  for(const [i,r] of a.entries()){
   assert(r[0]===(t+i*step)*1000&&r[6]===r[0]+step*1000-1&&+r[4]>0);
   out.push(r);
  }
 }
 return out;
}
const result={};
for(const [name,start,end] of [['early',1781183700,START],['recent',1797465600,1797497100]]){
 const spot='https://api.binance.com/api/v3';
 const a=await bars(spot,start-60,end,'1m'),p=await bars('https://fapi.binance.com/fapi/v1',start-60,end,'1m');
 const eth=await bars(spot,start-60,end,'1m','ETHUSDT');
 const rows=[],main=[],alone=[],delayed=[];
 let signals=0,missing=0;
 for(let t=start;t<end;t+=900){
  const i=(t-start)/60+5,imb=r=>2*r[9]/r[5]-1,u=imb(a[i]),v=imb(p[i]);
  const original=Math.min(Math.abs(u),Math.abs(v))>=.2&&u*v<0&&u*(a[i][4]-a[i-1][4])<0;
  const agg=bars=>{
   const x=bars.slice(i-4,i+1);
   return 2*x.reduce((s,r)=>s+Number(r[9]),0)/x.reduce((s,r)=>s+Number(r[5]),0)-1;
  };
  const U=agg(a),V=agg(p);
  const occupied=Math.min(Math.abs(U),Math.abs(V))>=.2&&U*V<0&&U*(a[i][4]-a[i-5][4])<0;
  const E=agg(eth);
  const hit=!original&&!occupied&&Math.min(Math.abs(U),Math.abs(E))>=.2&&U*E<0&&U*(a[i][4]-a[i-5][4])<0;
  if(hit)signals++;
  const ticker=tickerAt('WXBTC15M',t*1000).ticker,url='https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+ticker;
  let book,get=px;
  if(name==='early')book=readData('renewal-early/'+t+'.json').book;
  else{
   const file='research/data/frozen-forward/'+t+'.json';
   if(!existsSync(file)){
    const prices=(await bars(spot,t-60,t+306,'1s')).map(r=>Math.fround(+r[4]));
    const hist=await request(url+'/price-history?startTs='+t+'&endTs='+(t+315)+'&resolution=1');
    validateHistory(hist,t,t+315);writeFileSync(file,JSON.stringify({ticker,px:prices,book:hist}));
   }
   const r=readData('frozen-forward/'+t+'.json');assert.equal(r.ticker,ticker);book=r.book;get=s=>r.px[s-t+60];
  }
  const b=indexed(book,t,316),path=Array.from({length:301},(_,j)=>b[j]&&b[j].spread<=.06?Math.round(b[j].mid*10000):null);
  if(!b[300]||!b[305]){missing++;continue;}
  const o=frozen(t,get,path,b[300],b[305],b[315]);
  const side=U<0?'yes':'no',q=b[300][side],ten=b[305][side];
  const valid=hit&&Math.abs(b[300].mid-.5)<=.1&&b[300].spread<=.04&&!quoteProblem(q)&&!quoteProblem(ten)&&ten.ask<=q.ask+1e-12&&ten.ask-ten.bid<=q.ask-q.bid+1e-12;
  if(!o&&!valid)continue;
  const m=await request(url);
  assert(m.ticker===ticker&&m.openTime===t&&m.closeTime===t+900&&m.status==='finalized'&&['yes','no'].includes(m.result));
  const l={up:m.result==='yes',settled:Math.max(t+900,m.closedAt||0)+60};
  if(o){main.push({...o,...l});rows.push({...o,...l});delayed.push({...o,...l});}
  if(!valid)continue;
  const r={t,s:300,side,q,ten,...l};alone.push(r);
  let count=0,gap=0,max=0;
  for(const z of path){if(z==null)max=Math.max(max,++gap);else{gap=0;count++;}}
  if(signal(t,get,()=>0)||(count>=240&&max<=10&&path[270]!=null&&path[300]!=null&&Math.abs(path[270]-5000)<=300&&Math.abs(path[300]-5000)>=800))continue;
  rows.push(r);
  const later=b[310]?.[side];
  if(!quoteProblem(later)&&later.ask<=q.ask+1e-12)delayed.push({...r,s:305,ten:later});
 }
 function run(input){const log=[],x=replay(input,start,start+WEEK,{delay:10,log});return {net:x.net,trades:x.trades,log};}
 result[name]={start,end,windows:(end-start)/900,signals,missing,main:run(main),alone:run(alone),combined:run(rows),delayed:run(delayed)};
 console.log(result[name]);
}
writeFileSync('research/ideas/paper238/extension.json',serialize(result));
