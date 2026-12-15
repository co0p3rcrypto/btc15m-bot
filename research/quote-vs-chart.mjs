// Records World live bid/ask once a second for WXBTC15M and WXBTC5M, then compares them with the public
// percentage-history the backtests use. Read-only. node research/quote-vs-chart.mjs <minutes> <out.json>
import {writeFileSync} from 'node:fs';
const [mins,out]=[+process.argv[2],process.argv[3]];
const B='https://markets-api-proxy.world-xyz.workers.dev/api/v1',H={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
const M=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'],pad=n=>String(n).padStart(2,'0');
const tk=(s,t,len)=>{const d=new Date(t*1000);return s+'-'+pad(d.getUTCFullYear()%100)+M[d.getUTCMonth()]+pad(d.getUTCDate())+pad(d.getUTCHours())+pad(d.getUTCMinutes())+'-'+len;};
const S=[['WXBTC15M',15],['WXBTC5M',5]],quotes=[],sleep=ms=>new Promise(r=>setTimeout(r,ms));
const stop=Date.now()+mins*60000;
while(Date.now()<stop){
  const now=Math.floor(Date.now()/1000);
  await Promise.all(S.map(async([s,len])=>{const t=Math.floor(now/(len*60))*len*60,ticker=tk(s,t,len);
    try{const m=await (await fetch(`${B}/market/${ticker}`,{headers:H,signal:AbortSignal.timeout(3000)})).json();
      quotes.push({s,len,t,ticker,ts:now,bid:+m.yesBid,ask:+m.yesAsk});}catch{}}));
  await sleep(Math.max(0,(now+1)*1000-Date.now()));
}
await sleep(90000); // let the history settle
const byTicker=new Map();for(const q of quotes)(byTicker.get(q.ticker)||byTicker.set(q.ticker,[]).get(q.ticker)).push(q);
const rows=[];
for(const [ticker,qs] of byTicker){
  const {t,len}=qs[0];
  const h=await (await fetch(`${B}/event/${ticker.replace(/-\d+$/,'')}/percentage-history?startTs=${t}&endTs=${t+len*60}&resolution=1`,{headers:H})).json();
  const pts=new Map((h?.markets?.find(x=>x.ticker===ticker)?.points||[]).map(p=>[p.ts,p.percentage]));
  for(const q of qs){const c=pts.get(q.ts);if(c>0&&c<1&&q.bid>0&&q.ask>0)rows.push({...q,chart:c,left:t+len*60-q.ts});}
}
const sum=x=>x.reduce((a,b)=>a+b,0),med=x=>{const s=[...x].sort((a,b)=>a-b);return s[s.length>>1];};
const report={};
for(const [label,f] of [['all',()=>true],['last 60 s',r=>r.left<=60],['last 30 s',r=>r.left<=30],['favourite ≥60¢ in last 60 s',r=>r.left<=60&&Math.max(r.chart,1-r.chart)>=.6]]){
  const x=rows.filter(f);if(!x.length)continue;
  report[label]={n:x.length,medianSpread:med(x.map(r=>r.ask-r.bid)),
    chartMinusMid:med(x.map(r=>r.chart-(r.bid+r.ask)/2)),insideBook:sum(x.map(r=>+(r.chart>=r.bid-1e-9&&r.chart<=r.ask+1e-9)))/x.length,
    // cost to buy the chart's favourite at the ask vs the chart price
    favAskMinusChart:med(x.map(r=>r.chart>=.5?r.ask-r.chart:(1-r.bid)-(1-r.chart)))};
}
console.log(JSON.stringify(report,null,1));
writeFileSync(out,JSON.stringify({report,rows}));
