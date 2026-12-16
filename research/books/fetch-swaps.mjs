// Public on-chain market activity only. Strip signatures, addresses and redemption events.
// Files and the local HMAC key stay in the ignored cache. No wallet or RPC access.
import {createHmac,randomBytes} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync,mkdirSync,renameSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {tickerAt} from '../../world-quotes.mjs';
const DIR='research/data/swaps', keyPath=DIR+'/.cache-salt';
const CASH='CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH';
const BASE='https://markets-api-proxy.world-xyz.workers.dev/api/v1/trades/by-market/';
const headers={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
export const swapFile=(series,t)=>DIR+'/'+series+'/'+t+'.json';
const amount=x=>typeof x==='string'&&/^\d+$/.test(x)&&Number.isSafeInteger(+x)?Number(x):null;
export function sanitize(x,ticker,start,end,salt) {
  if (x.marketTicker!==ticker) throw Error('Mismatched ticker');
  if (x.kind!=='swap'|| !['buy_yes','buy_no','sell_yes','sell_no'].includes(x.side)) return;
  const buy=x.side.startsWith('buy'), cash=buy?x.inputMint:x.outputMint;
  const paid=amount(buy?x.inputAmount:x.outputAmount),shares=amount(buy?x.outputAmount:x.inputAmount);
  const ts=x.blockTimestamp;
  if(cash!==CASH||!Number.isSafeInteger(ts)||ts<start||ts>=end||!(paid>0&&shares>0))return;
  const group=x.signers?.[0]?createHmac('sha256',salt).update(x.signers[0]).digest('hex').slice(0,24):null;
  // First signer is only an anonymous route cohort. It might be a relayer, not an individual.
  return [ts-start,x.side,paid,shares,group,x.feeMint===CASH?amount(x.feeAmount):null];
}
let next=0;
async function page(url){
  for(let i=0;i<6;i++){
    while(next>Date.now())await delay(next-Date.now());
    next=Date.now()+450;
    let res;
    try {
      res=await fetch(url,{headers,signal:AbortSignal.timeout(20000)});
      if(res.ok)return await res.json();
      if(res.status===404)return null;
    }catch(err){if(i===5)throw err;}
    if([400,401,403].includes(res?.status))throw Error('HTTP '+res.status);
    if(res?.status===429)next=Date.now()+Math.max(30000,Number(res.headers.get('retry-after'))*1000||0);
    await res?.body?.cancel().catch(()=>{});
    await delay(800*2**i);
  }
  throw Error('Unavailable');
}
export async function fetchSwaps(series,start,end){
  const step=Number(/^WX[A-Z]+(\d+)M$/.exec(series)?.[1])*60;
  if(!step||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start%step||end%step||end<=start||end>Date.now()/1000)throw Error('bad bounds');
  mkdirSync(DIR+'/'+series,{recursive:true});
  if(!existsSync(keyPath))writeFileSync(keyPath,randomBytes(32),{flag:'wx',mode:0o600});
  const salt=readFileSync(keyPath);
  const todo=[];
  for(let t=start;t<end;t+=step)if(!existsSync(swapFile(series,t)))todo.push(t);
  console.log('Fetching',todo.length,series);
  let done=0,unavailable=0,failed=0,count=0;
  async function worker(){
    while(todo.length){
      const t=todo.shift(),ticker=tickerAt(series,t*1000).ticker;
      try{
        const seen=new Set(), pages=new Set(), rows=[];
        let cursor=null,missing=false,skipped=0;
        do{
          if(pages.has(cursor)||pages.size>100)throw Error('Cursor loop');
          pages.add(cursor);
          const url=BASE+ticker+'?limit=250&sortBy=blockTimestamp&sortOrder=asc'+(cursor?'&cursor='+encodeURIComponent(cursor):'');
          const data=await page(url);
          if(!data){ if(cursor)throw Error('Page missing'); missing=true; unavailable++; break; }
          if(!Array.isArray(data.trades)) throw Error('Unexpected response');
          for(const x of data.trades){
            if(x.kind!=='swap')continue;
            const id=x.signature+'/'+x.eventIndex;
            if(seen.has(id))continue;
            seen.add(id);
            const r=sanitize(x,ticker,t,t+step,salt);
            if(r)rows.push(r);else skipped++;
          }
          cursor=data.cursor;
        }while(cursor);
        rows.sort((a,b)=>a[0]-b[0]);
        const path=swapFile(series,t);
        writeFileSync(path+'.part',JSON.stringify({t,ticker,missing,skipped,rows}));
        renameSync(path+'.part',path);
        count+=rows.length;
        if(++done%500===0)console.log(series,done,'swaps',count,'missing',unavailable,'failed',failed);
      }catch(err){
        console.error(ticker,err.message);
        if(/^HTTP 40/.test(err.message)||++failed>=10)throw err;
      }
    }
  }
  await Promise.all(Array.from({length:3},worker));
  if(failed)throw Error('Incomplete, rerun to resume');
  console.log(series,'done',done,'swaps',count,'missing',unavailable);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [s='WXBTC15M',a='1781512200',b='1797237000']=process.argv.slice(2);
  await fetchSwaps(s,+a,+b);
}
