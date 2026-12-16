// Read-only: World price-history (1 s) for 5m windows of a series between open times [from,to). Also pulls settled results.
// node fetch_ph.mjs WXANT5M <fromOpenTs> <toOpenTs> <outTag>
import fs from 'node:fs';
const B='https://markets-api-proxy.world-xyz.workers.dev/api/v1',H={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
const [s,from,to,tag]=[process.argv[2],+process.argv[3],+process.argv[4],process.argv[5]||'seen'];
const OUT=`/Users/cooperthorne/Downloads/btc15m-bot/research/data/new5m/ph_${s}_${tag}.json`;
const have=fs.existsSync(OUT)?JSON.parse(fs.readFileSync(OUT)):{};
let last=0;const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function get(u){for(let a=0;a<6;a++){const w=last+(+process.env.GAP||340)-Date.now();if(w>0)await sleep(w);last=Date.now();
  try{const r=await fetch(B+u,{headers:H,signal:AbortSignal.timeout(25000)});if(r.ok)return r.json();if(r.status===404)return null;}catch{}await sleep(1000*2**a);}return null}
const M=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
const tk=t=>{const d=new Date(t*1000);const p=n=>String(n).padStart(2,'0');return `${s}-${String(d.getUTCFullYear()).slice(2)}${M[d.getUTCMonth()]}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}`};
const rd=x=>Math.round(x*1e5)/1e5;let n=0;
for(let o=from;o<to;o+=300){const ev=tk(o);if(have[ev]?.result)continue;
  const m=(await get(`/markets?eventTicker=${ev}`))?.markets?.[0];if(!m||m.status!=='finalized')continue;
  const ph=await get(`/market/${m.ticker}/price-history?startTs=${o-5}&endTs=${o+305}&resolution=1`);
  const f=a=>(a||[]).map(r=>[r.ts-o,rd(r.bid??NaN),rd(r.ask??NaN),rd(r.bidQty??0),rd(r.askQty??0)]);
  have[ev]={o,result:m.result,op:Number(m.metadata?.open_price)/1e11,cp:Number(m.metadata?.close_price)/1e11,vol:+m.volume||0,trades:m.tradesTotal,yes:f(ph?.yes),no:f(ph?.no)};
  if(++n%100===0){fs.writeFileSync(OUT,JSON.stringify(have));console.log(s,tag,n);}}
fs.writeFileSync(OUT,JSON.stringify(have));console.log(s,tag,'done',Object.keys(have).length);
