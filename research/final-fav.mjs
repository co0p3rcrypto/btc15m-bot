// Pre-registration 5: final-30-second favourite rule on WXBTC5M, WXETH5M, WXBTC60M (unseen).
// node research/final-fav.mjs
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
const data=JSON.parse(readFileSync('research/data/world-final.json'));
const qc=existsSync('research/data/quote-vs-chart.json')?JSON.parse(readFileSync('research/data/quote-vs-chart.json')).report:null;
const sum=x=>x.reduce((a,b)=>a+b,0);
// WXBTC60M quotes at real hourly closes (research/quote-60m-close.mjs): last 35 s, favourite ask minus chart.
const q60=existsSync('research/data/quote-60m-close.json')?(()=>{
  const hrs=JSON.parse(readFileSync('research/data/quote-60m-close.json'));const xs=[],noAsk=[];
  for(const h of hrs)for(const x of h.quotes){if(x.left<20||x.left>35||!(x.chart>0))continue;
    const fav=x.chart>=.5,ask=fav?x.ask:(x.bid==null?null:1-x.bid);noAsk.push(!(ask>0&&ask<1));
    if(ask>0&&ask<1)xs.push(ask-(fav?x.chart:1-x.chart));}
  xs.sort((a,b)=>a-b);
  return {hours:hrs.length,samples:noAsk.length,noQuoteShare:noAsk.length?sum(noAsk.map(Number))/noAsk.length:null,favAskMinusChart:xs.length?xs[xs.length>>1]:null};})():null;
function stats(rows,extra){
  const byDay=new Map();let n=0,tot=0,wins=0;const price=[];
  for(const r of rows){const entry=(r.fp+.01+extra/100)/.97,net=r.won?1/entry-1:-1;
    n++;tot+=net;wins+=r.won;price.push(r.fp);const d=Math.floor(r.t/86400);byDay.set(d,(byDay.get(d)||0)+net);}
  const m=tot/n,days=[...byDay.values()],D=days.length;
  // day-clustered SE of the per-trade mean
  const resid=[...byDay.keys()].map(d=>{let s=0;for(const r of rows)if(Math.floor(r.t/86400)===d){const e=(r.fp+.01+extra/100)/.97;s+=(r.won?1/e-1:-1)-m;}return s;});
  const seC=Math.sqrt(D/(D-1)*sum(resid.map(x=>x*x)))/n;
  return {trades:n,days:D,winRate:wins/n,avgPrice:sum(price)/n,netPerTrade:m,t:m/seC,perWeek:tot/(D/7)};
}
const results=Object.entries(data).map(([s,wins])=>{
  const rows=[];
  for(const [t,v] of Object.entries(wins)){if(!v||!(v.p30>0)||!(v.p25>0))continue;
    const fav=v.p30>=.5?'UP':'DOWN',f=fav==='UP'?v.p30:1-v.p30;if(f<.6||f>.9)continue;
    rows.push({t:+t,fp:fav==='UP'?v.p25:1-v.p25,won:(fav==='UP')===v.up});}
  const r={series:s,windows:Object.values(wins).filter(Boolean).length,c0:stats(rows,0),c1:stats(rows,1)};
  r.pass=r.c1.netPerTrade>0&&r.c1.t>2.4;
  return r;
});
const buyable=qc?.['favourite ≥60¢ in last 60 s']?qc['favourite ≥60¢ in last 60 s'].favAskMinusChart<=.01:null;
const buyable60=q60&&q60.favAskMinusChart!=null?q60.favAskMinusChart<=.01&&q60.noQuoteShare<.5:null;
for(const r of results)r.buyable=r.series==='WXBTC60M'?buyable60:buyable;
for(const r of results)console.log(r.series.padEnd(9),`windows ${r.windows} trades ${r.c1.trades} win ${(r.c1.winRate*100).toFixed(1)}% avg price ${(r.c1.avgPrice*100).toFixed(1)}¢ | net/trade +0¢ ${(r.c0.netPerTrade*100).toFixed(2)}% +1¢ ${(r.c1.netPerTrade*100).toFixed(2)}% t ${r.c1.t.toFixed(2)} →`,r.pass?'PASS':'fail');
console.log('chart buyable 15m/5m:',buyable,qc?.['favourite ≥60¢ in last 60 s'],'| 60m:',buyable60,q60);
writeFileSync('backtestfinal.json',JSON.stringify({tier:'chart_proxy',prereg:'research/PREREG-EDGE.md#pre-registration-5',
  rule:'30 s before close, favourite 60–90¢, buy at 25 s before close',period:'1 Aug – 14 Dec 2026',quoteCheck:qc,quoteCheck60:q60,buyable,results},
  (_,v)=>typeof v==='number'?+v.toFixed(5):v)+'\n');
