// Records WXBTC60M bid/ask once a second over the last 120 s of the next N hourly windows, then the chart
// for the same seconds. Read-only check for Pre-registration 5. node research/quote-60m-close.mjs <hours> <out.json>
import {writeFileSync} from 'node:fs';
const [hours,out]=[+process.argv[2],process.argv[3]];
const B='https://markets-api-proxy.world-xyz.workers.dev/api/v1',H={Origin:'https://world.xyz',Referer:'https://world.xyz/'};
const M=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'],pad=n=>String(n).padStart(2,'0');
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),res=[];
for(let k=0;k<hours;k++){
  const t=Math.floor(Date.now()/3600000)*3600,close=t+3600,d=new Date(t*1000);
  const tk='WXBTC60M-'+pad(d.getUTCFullYear()%100)+M[d.getUTCMonth()]+pad(d.getUTCDate())+pad(d.getUTCHours())+'00-60';
  await sleep(Math.max(0,(close-120)*1000-Date.now()));
  const q=[];
  while(Date.now()/1000<close+2){const ts=Math.floor(Date.now()/1000);
    try{const m=await (await fetch(B+'/market/'+tk,{headers:H,signal:AbortSignal.timeout(3000)})).json();q.push({ts,left:close-ts,bid:m.yesBid==null?null:+m.yesBid,ask:m.yesAsk==null?null:+m.yesAsk,status:m.status});}catch{}
    await sleep(Math.max(0,(ts+1)*1000-Date.now()));}
  await sleep(60000);
  const h=await (await fetch(`${B}/event/${tk.replace(/-60$/,'')}/percentage-history?startTs=${close-120}&endTs=${close}&resolution=1`,{headers:H})).json();
  const pts=new Map((h?.markets?.find(x=>x.ticker===tk)?.points||[]).map(p=>[p.ts,p.percentage]));
  const m=await (await fetch(B+'/market/'+tk,{headers:H})).json();
  for(const x of q)x.chart=pts.get(x.ts)??null;
  res.push({ticker:tk,result:m.result??null,quotes:q});
  console.log(tk,'result',m.result);
  for(const x of q.filter(x=>x.left%10===0||x.left<=30&&x.left%5===0))console.log(' ',x.left+'s left','bid',x.bid,'ask',x.ask,'chart',x.chart,x.status);
  writeFileSync(out,JSON.stringify(res));
}
