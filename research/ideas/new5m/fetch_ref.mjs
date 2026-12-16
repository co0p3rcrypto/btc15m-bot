// Read-only: 1m candles from Hyperliquid public info API and Binance ZECUSDT klines. node fetch_ref.mjs
import fs from 'node:fs';
const OUT='/Users/cooperthorne/Downloads/btc15m-bot/research/data/new5m/';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function j(u,o){for(let a=0;a<6;a++){try{const r=await fetch(u,{...o,signal:AbortSignal.timeout(30000)});if(r.ok)return r.json();}catch{}await sleep(1000*2**a);}throw Error(u)}
const post=b=>j('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});
const start=1797120000*1000,now=Date.now();
for(const coin of ['xyz:ANT','xyz:NVDA','ZEC','para:ANTH','io:NVDA','io:ANTH']){
  const rows=new Map();let s=start;
  while(s<now){const e=Math.min(s+4000*60000,now);
    const c=await post({type:'candleSnapshot',req:{coin,interval:'1m',startTime:s,endTime:e}});
    for(const k of c)rows.set(k.t,[k.t/1000,+k.o,+k.h,+k.l,+k.c,+k.v]);s=e;await sleep(400);}
  const r=[...rows.values()].sort((a,b)=>a[0]-b[0]);fs.writeFileSync(OUT+'hl_'+coin.replace(':','_')+'_1m.json',JSON.stringify(r));
  console.log(coin,r.length,r[0]?.[0],r.at(-1)?.[0]);}
const rows=new Map();let s=start;
while(s<now){const k=await j(`https://api.binance.com/api/v3/klines?symbol=ZECUSDT&interval=1m&startTime=${s}&limit=1000`);if(!k.length)break;
  for(const x of k)rows.set(x[0],[x[0]/1000,+x[1],+x[2],+x[3],+x[4],+x[5]]);s=k.at(-1)[0]+60000;await sleep(400);}
const r=[...rows.values()].sort((a,b)=>a[0]-b[0]);fs.writeFileSync(OUT+'bn_ZECUSDT_1m.json',JSON.stringify(r));console.log('binance',r.length);
