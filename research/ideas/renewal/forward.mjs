import {existsSync,mkdirSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {request,validateHistory} from '../../books/fetch.mjs';
import {indexed} from '../../books/archive.mjs';
import {tickerAt} from '../../../world-quotes.mjs';
import {signal} from './signal.mjs';
import {intent,quoteProblem,replay,signP,WEEK} from '../../books/ledger.mjs';
import {fallback,canEnter} from './companion-forward.mjs';
const start=Date.parse('2026-12-17T03:45:00Z')/1000,finish=start+13*WEEK;
const root='research/data/renewal-forward';
mkdirSync(root,{recursive:true});
const strict=[],candidate=[],full=[],combined=[],uncertain=[];
function choose(t,prices){
  const primary=signal(t,s=>prices[s-t+60],()=>0);
  if(primary)return primary;
  if(canEnter(start,t,candidate.map(r=>r.settled),uncertain))return fallback(prices);
  return null;
}
let end=start,signals=0,missing=0;
async function collect(t){
  const bars=await request('https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1s&startTime='+(t-60)*1000+'&limit=361');
  if(bars?.length!==361||bars.some((r,i)=>r[0]!==1000*(t-60+i)||r[6]!==r[0]+999||!(+r[4]>0)))throw Error('Invalid BTC sequence');
  const prices=bars.map(r=>Math.fround(+r[4]));
  const x=choose(t,prices);
  if(!x)return {t,prices};
  const ticker=tickerAt('WXBTC15M',t*1000).ticker;
  const url='https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+ticker;
  const m=await request(url);
  if(m?.ticker!==ticker||m.openTime!==t||m.closeTime!==t+900)throw Error('Market identity');
  if(m.status!=='finalized'||!['yes','no'].includes(m.result)||Math.max(t+900,m.closedAt||0)+60>Date.now()/1000)return null;
  const book=await request(url+'/price-history?startTs='+(t+300)+'&endTs='+(t+315)+'&resolution=1');
  validateHistory(book,t+300,t+315);
  return {t,prices,book,up:m.result==='yes',settled:Math.max(t+900,m.closedAt||0)+60};
}
const now=Date.now()/1000;
for(let t=start;t<finish&&t+960<=now;t+=900){
  const f=root+'/'+t+'.json';
  let r;
  if(existsSync(f))r=JSON.parse(readFileSync(f));
  else{
    r=await collect(t);
    if(!r)break;
    writeFileSync(f+'.tmp',JSON.stringify(r));renameSync(f+'.tmp',f);
  }
  if(r.t!==t||r.prices.length!==361||r.prices.some(p=>!(p>0)))throw Error('Invalid cache');
  end=t+900;
  const x=choose(t,r.prices);
  if(!x)continue;
  if(!x.fallback)signals++;
  validateHistory(r.book,t+300,t+315);
  const b=new Array(300).concat(indexed(r.book,t+300,16));
  if(!b[300]||!b[305]||!b[315]){
    if(!x.fallback){missing++;uncertain.push(r.settled);}
  }
  const order=intent(b,300,x.side);
  if(!order)continue;
  const row={...order,t,up:r.up,settled:r.settled};
  if(!x.fallback)strict.push(row);
  const limit=row.q.ask-.04;
  if(quoteProblem(row.five)||row.five.ask>limit+1e-12)continue;
  const submit=intent(b,305,x.side);
  if(!submit||quoteProblem(submit.ten)||submit.ten.ask>limit+1e-12)continue;
  // Retain original cap for the ledger drift check. The second-305 trigger is separately validated.
  const fill={...row,s:305,ten:submit.ten};
  combined.push(fill);
  if(x.fallback)continue;
  candidate.push(fill);full.push({...fill,ten:{...fill.ten,ask:limit}});
}
const score=(rows,delay)=>replay(rows,start,finish,{delay});
const a=score(strict,5),b=score(candidate,10),c=score(full,10);
const brief=({net,trades,drawdown,blocks})=>({net,trades,drawdown,blocks});
const companion=score(combined,10);
const result={combined:brief(companion),increment:companion.net-b.net,start,end,windows:(end-start)/900,signals,missing,strict:brief(a),candidate:brief(b),full:brief(c)};
if(end===finish){
  const p=signP(b.weekly.map((x,i)=>x-a.weekly[i]));
  result.companionTest={weekly:companion.weekly,p:signP(companion.weekly.map((x,i)=>x-b.weekly[i]))};
  result.final={a,b,c,p,pass:c.net>0&&!b.blocks.funding&&!c.blocks.funding&&b.ex5>0&&b.trades>=60&&p<=.05};
}
console.log(JSON.stringify(result,null,2));
