// Public, read-only: settled 5-minute results (open/close/result/volume) for the newer 5m series. No credential or order.
// node research/books/fetch-stock5.mjs WXANT5M 2600
import {writeFileSync,renameSync,existsSync,readFileSync} from 'node:fs';
const B='https://markets-api-proxy.world-xyz.workers.dev/api/v1',h={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
const get=async u=>{for(let i=0;i<6;i++){try{const r=await fetch(B+u,{headers:h,signal:AbortSignal.timeout(25000)});if(r.ok)return r.json();}catch{}await new Promise(r=>setTimeout(r,1500*2**i));}throw Error(u)};
const s=process.argv[2],N=+process.argv[3]||2600,OUT=`research/data/stock5/${s}.json`;
const have=existsSync(OUT)?JSON.parse(readFileSync(OUT)):{};
let cur=null,evs=[];do{const j=await get(`/events?seriesTicker=${s}&limit=200${cur?'&cursor='+cur:''}`);evs.push(...j.events);cur=j.cursor;}while(cur&&evs.length<N);
evs=evs.slice(0,N).filter(e=>!have[e.ticker]?.result);let n=0;
async function w(){while(evs.length){const e=evs.shift();const m=(await get(`/markets?eventTicker=${e.ticker}`)).markets[0];
  if(m)have[e.ticker]={t:e.strikeDate,status:m.status,result:m.result,o:Number(m.metadata?.open_price)/1e11,c:Number(m.metadata?.close_price)/1e11,vol:+m.volume||0,trades:m.tradesTotal};
  if(++n%300===0){console.log(s,n);writeFileSync(OUT+'.part',JSON.stringify(have));renameSync(OUT+'.part',OUT);}}}
await Promise.all(Array.from({length:3},w));
writeFileSync(OUT+'.part',JSON.stringify(have));renameSync(OUT+'.part',OUT);console.log(s,'done',Object.keys(have).length);
