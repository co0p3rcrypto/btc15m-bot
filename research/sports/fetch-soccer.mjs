// Public, read-only: World soccer 3-way markets and their 1-minute books around kickoff. No credential or order.
// node research/sports/fetch-soccer.mjs
import {existsSync,mkdirSync,writeFileSync,renameSync} from 'node:fs';
const B='https://markets-api-proxy.world-xyz.workers.dev/api/v1',h={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
const OUT='research/data/sports/soccer';mkdirSync(OUT,{recursive:true});
const get=async u=>{for(let i=0;i<6;i++){try{const r=await fetch(B+u,{headers:h,signal:AbortSignal.timeout(25000)});if(r.ok)return r.json();if(r.status===404)return null;}catch{}await new Promise(r=>setTimeout(r,1500*2**i));}throw Error(u)};
const todo=[];
for(const s of ['WXEPL','WXLIG','WXBUNDESLIGA','WXSERIEA','WXLIGUE1','WXUCL','WXMLS']){
  let cur=null;do{const j=await get(`/events?seriesTicker=${s}&limit=200${cur?'&cursor='+cur:''}`);
    for(const e of j.events)if(e.strikeDate&&e.strikeDate<Date.now()/1000-3*3600&&!existsSync(`${OUT}/${e.ticker}.json`))todo.push({s,e});cur=j.cursor;}while(cur);
}
console.log('todo',todo.length);let n=0;
async function w(){while(todo.length){const {s,e}=todo.shift();
  const ms=(await get(`/markets?eventTicker=${e.ticker}&limit=20`))?.markets||[];
  const books=[];for(const m of ms){const hist=await get(`/market/${m.ticker}/price-history?startTs=${e.strikeDate-1800}&endTs=${e.strikeDate+60}&resolution=60`);
    books.push({ticker:m.ticker,title:m.title,status:m.status,result:m.result,yes:hist?.yes??null});}
  const f=`${OUT}/${e.ticker}.json`;writeFileSync(f+'.part',JSON.stringify({series:s,event:e.ticker,title:e.title,kickoff:e.strikeDate,books}));renameSync(f+'.part',f);
  if(++n%100===0)console.log(n);}}
await Promise.all(Array.from({length:3},w));console.log('done',n);
