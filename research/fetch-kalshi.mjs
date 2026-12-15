// Kalshi KXBTC15M public history (read-only market data; no account, no trading).
// For each World window start t: strike, result and 1-minute yes bid/ask closes.
// node research/fetch-kalshi.mjs <startUnix> <endUnix> <out.json>
import {writeFileSync,existsSync,readFileSync} from 'node:fs';
const [start,end,out]=[+process.argv[2],+process.argv[3],process.argv[4]];
const K='https://api.elections.kalshi.com/trade-api/v2';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const fmt=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'2-digit',month:'short',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function ticker(t){
  const p=Object.fromEntries(fmt.formatToParts(new Date((t+900)*1000)).map(x=>[x.type,x.value]));
  return `KXBTC15M-${p.year}${p.month.toUpperCase()}${p.day}${p.hour}${p.minute}-${p.minute}`;
}
async function get(url){
  for(let i=0;i<7;i++){
    try{const r=await fetch(url,{signal:AbortSignal.timeout(20000)});if(r.status===404)return null;if(r.ok)return await r.json();
      if(r.status===429)await sleep(2000*(i+1));}catch{}
    await sleep(400*2**i);
  }
  throw Error('fetch failed '+url);
}
const data=existsSync(out)?JSON.parse(readFileSync(out)):{};
const wins=[];for(let t=start;t<end;t+=900)if(!(t in data))wins.push(t);
let n=0,last=0;
async function worker(){
  while(wins.length){
    const t=wins.shift(),tk=ticker(t);
    // ~10 requests/s overall
    const wait=last+100-Date.now();last=Math.max(Date.now(),last+100);if(wait>0)await sleep(wait);
    // Markets settled before Kalshi's historical cutoff (16 Oct 2026) live under /historical; later ones under /markets.
    let [m,c]=await Promise.all([get(`${K}/historical/markets/${tk}`),
      get(`${K}/historical/markets/${tk}/candlesticks?start_ts=${t}&end_ts=${t+900}&period_interval=1`)]);
    if(!m?.market)[m,c]=await Promise.all([get(`${K}/markets/${tk}`),
      get(`${K}/series/KXBTC15M/markets/${tk}/candlesticks?start_ts=${t}&end_ts=${t+900}&period_interval=1`)]);
    const mk=m?.market;
    if(!mk||Date.parse(mk.close_time)/1000!==t+900){data[t]=null;continue;}
    const q=x=>x==null?null:Number(x.close??x.close_dollars);
    data[t]={tk,strike:mk.floor_strike,result:mk.result,
      bars:(c?.candlesticks||[]).map(b=>[b.end_period_ts-t,q(b.yes_bid),q(b.yes_ask)])};
    if(++n%500===0){writeFileSync(out,JSON.stringify(data));console.log(n,new Date(t*1000).toISOString());}
  }
}
await Promise.all(Array.from({length:4},worker));
writeFileSync(out,JSON.stringify(data));
console.log('done',Object.values(data).filter(Boolean).length,'of',Object.keys(data).length);
