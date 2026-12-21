// Read-only. No wallet, signing, transaction submission, proxy or custom API hosts.
import assert from 'node:assert/strict';
import {features,startSearch} from './research/cloud/search.mjs';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tickerAt} from './world-quotes.mjs';
import {indexed} from './research/books/archive.mjs';
import {validateHistory} from './research/books/fetch.mjs';
import {early,timeRule,limitOrder} from './research/ideas/printstudy/benchmark.mjs';
import {pressure} from './research/ideas/paper238/rule.mjs';
import {model,signals} from './research/ideas/solrelative/run.mjs';
const CASH='CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH';
const meta='https://api.world.xyz/api/v1/market/',quote='https://quote-api.world.xyz/order?';
const market=(asset,t)=>meta+tickerAt('WX'+asset+'15M',t*1000).ticker;
export function bounds(q,mint){
 assert(q.inputMint===CASH&&q.outputMint===mint&&String(q.inAmount)==='1000000');
 assert(q.isNativePredictionMarketOutput===true&&!q.transaction&&!q.predictionMarketInitPayerMustSign);
 assert((q.inputDecimals??6)===6&&(q.outputDecimals??6)===6);
 const n=Number(q.outAmount),min=Number(q.minOutAmount??q.otherAmountThreshold);
 assert(Number.isSafeInteger(n)&&Number.isSafeInteger(min)&&min>0&&min<=n);
 assert(q.otherAmountThreshold==null||Number(q.otherAmountThreshold)===min);
 assert(Number.isInteger(q.slippageBps)&&q.slippageBps>=0&&q.slippageBps<=300);
 assert(min>=Math.floor(n*(10000-q.slippageBps)/10000));
 return {n,min,price:1e6/n,worst:1e6/min};
}
export function client(key,fetcher=fetch){
 assert(key&&key.trim()===key);
 let paused=0;
 async function get(url,refresh=false,deadline=Infinity){
  assert(url.startsWith(meta)||url.startsWith(quote));
  if(Date.now()<paused)throw Error('paused');
  const budget=Math.min(3800,deadline-Date.now());
  if(budget<=0)throw Error("deadline");
  const r=await fetcher(url,{headers:{'x-api-key':key,...(refresh?{'cache-control':'no-cache'}:{})},cache:refresh?'no-store':'default',redirect:'error',signal:AbortSignal.timeout(budget)});
  if(!r.ok){
   if([401,403].includes(r.status))paused=Infinity;
   if(r.status===429)paused=Date.now()+Math.max(60000,Number(r.headers.get('retry-after')||0)*1000||0);
   await r.body?.cancel();throw Error('HTTP '+r.status);
  }
  return r.json();
 }
 return {
  market:(a,t)=>get(market(a,t)),
  orderbook:(a,t)=>get(market(a,t)+"/orderbook?_="+Date.now(),true),
  async history(a,t,s){
   const lo=t+(s===300?0:s===420?300:180),hi=t+s+5;
   const url=market(a,t)+'/price-history?'+new URLSearchParams({startTs:lo,endTs:hi,resolution:1});
   const deadline=(hi+6)*1000;
   const first=await get(url,true);
   validateHistory(first,lo,hi);
   const b=indexed(first,t,s+6);
   let latest=first;
   // Only fill unpublished seconds. Never replace a partial or invalid pair.
   for(let retry=0;!b[s]||!b[s+5];retry++){
    const missing=b[s]?'trigger unavailable':'reference unavailable';
    const absent=[s,s+5].filter(j=>!b[j]);
    if(retry>=3||Date.now()+950>deadline||
       absent.some(j=>[latest.yes,latest.no].some(rows=>rows.some(x=>x.ts===t+j))))throw Error(missing);
    await new Promise(resolve=>setTimeout(resolve,600));
    latest=await get(url,true,deadline);
    validateHistory(latest,lo,hi);
    assert(latest.yesMint===first.yesMint&&latest.noMint===first.noMint);
    for(const j of absent)b[j]=indexed(latest,t+j,1)[0];
   }
   return {h:first,book:(_,j)=>b[j]};
  },
  async sample(a,t,side,pinnedMint,target=Date.now(),shared=null){
   const deadline=target+4000;
   if(Date.now()<target||Date.now()>=deadline)throw Error('deadline');
   function snapshot(key,url){
    if(!shared)return get(url,true,deadline);
    return shared[key]??=get(url,true,deadline);
   }
   const begin=Date.now(),url=market(a,t)+'/orderbook';
   const validMint=m=>typeof m==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(m);
   const requestQuote=m=>get(quote+new URLSearchParams({inputMint:CASH,outputMint:m,amount:'1000000',slippageBps:'300',predictionMarketSlippageBps:'300'}),true,deadline);
   // Only a signal with an already identified token can overlap the requests.
   if(pinnedMint!==undefined)assert(validMint(pinnedMint));
   const pending=pinnedMint?requestQuote(pinnedMint).then(value=>({value,at:Date.now()}),error=>({error})):null;
   let b=await snapshot('first',url+'?_='+begin),bookAt=Date.now(),refresh=null;
   // Only refresh stale snapshots. Never retry a price, a quote or an order.
   const first=b[side];
   if(b.status==='active'&&Number.isSafeInteger(first?.ts)&&bookAt-first.ts*1000>4000&&bookAt-begin<2500){
    refresh={bookAt,ts:first.ts,ask:first.ask};
    const next=await snapshot('refresh',url+'?_='+bookAt+'&refresh=1');
    bookAt=Date.now();
    assert(next.yesMint===b.yesMint&&next.noMint===b.noMint&&next[side]?.ts>=first.ts);
    b=next;
   }
   const mint=b[side+'Mint'],q=b[side];
   assert(b.status==='active'&&validMint(mint)&&q&&(!pending||mint===pinnedMint));
   const parallel=await pending;
   if(parallel?.error)throw parallel.error;
   const v=parallel?parallel.value:await requestQuote(mint);
   const received=Date.now(),quoteAt=parallel?.at??received,p=bounds(v,mint);
   const valid=received<=deadline&&quoteAt>=begin&&received>=bookAt&&b.yes?.ts===b.no?.ts&&[b.yes,b.no].every(x=>x&&x.bid>0&&x.bid<=x.ask&&x.ask<1&&Number.isSafeInteger(x.ts)&&x.ts>=t&&x.ts*1000<=Math.min(bookAt,quoteAt)+250&&received-x.ts*1000<=4000)&&
    Number.isSafeInteger(q.slotId)&&b.yes.slotId===b.no.slotId&&q.ask*q.askQty>=1&&received-begin<=4000;
   const proxy=(q.ask+.005)/.97;
   return {captureVersion:2,sharedBook:!!shared,parallel:!!pending,quoteAt,a,t,side,mint,begin,bookAt,refresh,received,ts:q.ts,slot:q.slotId,bid:q.bid,ask:q.ask,qty:q.askQty,valid,...p,proxy,gap:p.worst-proxy};
  }
 };
}
export async function bars(asset,t,step,count,perp=false){
 const deadline=(t+step*count+(step===60?11:5))*1000;
 try{return await readBars(asset,t,step,count,perp,2500)}
 catch(e){
  if(!['TimeoutError','TypeError','AssertionError','TransientHTTP'].includes(e.name)||Date.now()+850>deadline)throw e;
  await new Promise(resolve=>setTimeout(resolve,350));
  const left=deadline-Date.now();
  if(left<=0)throw e;
  return readBars(asset,t,step,count,perp,Math.min(1500,left));
 }
}
async function readBars(asset,t,step,count,perp,timeout){
 const base=perp?'https://fapi.binance.com/fapi/v1':'https://api.binance.com/api/v3';
 const r=await fetch(base+'/klines?'+new URLSearchParams({symbol:asset+'USDT',startTime:t*1000,interval:step===1?'1s':'1m',limit:count}),{redirect:'error',signal:AbortSignal.timeout(timeout)});
 if(!r.ok)throw Object.assign(Error("bar response unavailable"),{name:r.status>=500?"TransientHTTP":"BarHTTP"});
 const rows=await r.json();
 assert(rows.length===count&&rows.every((v,i)=>v[0]===(t+i*step)*1000&&v[6]===v[0]+step*1000-1&&v[6]<Date.now()&&+v[4]>0&&+v[5]>=+v[9]&&+v[9]>=0));
 return rows;
}
async function spot(a,t){
 const [m,s]=await Promise.all([bars(a,t-3660,60,61),bars(a,t,1,176)]);
 return u=>Math.fround(+(u<t?m[(u-t+3660-59)/60]:s[u-t])[4]);
}
function votes(t,a,p,e){
 const im=x=>2*x.slice(-5).reduce((s,r)=>s+Number(r[9]),0)/x.slice(-5).reduce((s,r)=>s+Number(r[5]),0)-1;
 const u=im(a),v=im(e),move=a[310][4]-a[305][4];
 const premium=i=>Math.log(Math.fround(+p[i][4])/Math.fround(+a[i][4]));
 const d=i=>premium(i)-premium(i-5);
 const past=Array.from({length:60},(_,k)=>d(305-5*k));
 const avg=past.reduce((s,x)=>s+x,0)/60;
 const sd=Math.sqrt(past.reduce((s,x)=>s+(x-avg)**2,0)/59);
 const change=d(310);
 return [['pressure',{[t]:pressure(a,p)}],['eth',{[t]:Math.min(Math.abs(u),Math.abs(v))>=.2&&u*v<0&&u*move<0?u<0:undefined}],
 ['basis',{[t]:sd>0&&Math.abs(change)>=Math.max(.0001,2*sd)&&change*move>0?change<0:undefined}]];
}
export async function decision(api,a,t,s){
 const data=api.history(a,t,s);
 if(a==='SOL'){
  const [{h,book},btc,sol]=await Promise.all([data,spot('BTC',t),spot('SOL',t)]);
  const dir=signals(j=>book(t,j),180,model(t,btc,sol)(180))?.[0];
  return {h,o:dir?limitOrder(t,s,'residual',dir>0?'yes':'no',book(t,s),book(t,s+5),0):null};
 }
 if(s===420){const {h,book}=await data;return {h,book,o:timeRule(t,book)};}
 const external=Promise.all([bars('BTC',t-60,1,366),bars('BTC',t-18360,60,311),bars('BTC',t-18360,60,311,true),bars('ETH',t-18360,60,311)]).catch(()=>null);
 const {h,book}=await data;
 const bundle=await external;
 // Missing bars veto the main order. World-only observations still have an independent clock.
 if(!bundle)return {h,book,o:null,reason:'missing inputs'};
 const [px,b,p,e]=bundle;
 return {h,book,o:early(t,book,u=>Math.fround(+px[u-t+60][4]),votes(t,b,p,e))};
}
const risk=1010000,day=86400000;
export function ledger(file){
 const db=new DatabaseSync(file);
 db.exec('CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, body TEXT NOT NULL)');
 const put=db.prepare('INSERT OR IGNORE INTO events VALUES (?,?)'),read=db.prepare('SELECT body FROM events WHERE id=?');
 const save=(id,v)=>put.run(id,JSON.stringify(v)).changes===1;
 const get=id=>JSON.parse(read.get(id)?.body??'null');
 const all=prefix=>db.prepare("SELECT body FROM events WHERE id LIKE ? ORDER BY id").all(prefix+'%').map(r=>JSON.parse(r.body));
 function status(now=Date.now()){
  let bank=23500000,loss=0,locked=0,wins=0,trades=0;
  const pending=[];
  for(const o of all('buy/')){
   const r=get('result/'+o.id);
   if(!r||r.at>now){locked+=risk;pending.push(o);continue;}
   trades++;
   const win=r.side===o.side;
   bank+=(win?o.min:0)-risk;
   if(win)wins++;else if(Math.floor(now/day)===Math.floor(r.at/day))loss+=risk;
  }
  return {bank,loss,locked,pending,wins,trades,available:bank-locked};
 }
 function buy(id,q,limit){
  db.exec('BEGIN IMMEDIATE');
  try{
   const z=status(q.received);
   const ok=id===q.a+'/'+q.t&&Number.isSafeInteger(q.min)&&q.min>0&&q.worst===1e6/q.min&&q.valid&&q.received<=(q.t+600)*1000&&q.ask<=limit&&q.worst<=Math.min(.70,(limit+.005)/.97)&&q.worst>=.15&&
    z.available>=risk&&z.loss+z.locked+risk<=5000000;
   const accepted=ok&&save('buy/'+id,{id,...q,limit});
   db.exec('COMMIT');return accepted;
  }catch(e){db.exec('ROLLBACK');throw e;}
 }
 function summary(){
  const {bank,locked,loss,trades,wins,pending}=status();
  const rows=db.prepare("SELECT body FROM events WHERE id LIKE 'quote/%' ORDER BY rowid DESC LIMIT 12").all()
   .map(({body})=>{
    const {a,side,received,valid,accepted,control,price,worst,proxy}=JSON.parse(body);
    return {a,side,received,valid,accepted,control,price,worst,proxy};
   });
  const count=k=>db.prepare('SELECT count(*) AS n FROM events WHERE id LIKE ?').get(k+'/%').n;
  return {start:get('start'),bank,locked,loss,trades,wins,pending:pending.length,rows,
   quotes:count('quote'),errors:count('error'),checks:count('check'),attempts:count('attempt')};
 }
 return {save,get,all,status,buy,summary,close:()=>db.close()};
}
export const studySeconds=72*3600;
export function checksDue(start,now,continuous=false){
 if(!start)return 0;
 return [187,307,427].reduce((n,k)=>n+Math.max(0,Math.min(continuous?Infinity:studySeconds/900,Math.floor((now-start-k)/900)+1)),0);
}
export function startForward({key,dir,autoTrade=false,continuous=false}){
 assert(!autoTrade&&key&&dir&&typeof continuous==='boolean');
 const api=client(key);
 mkdirSync(dir,{recursive:true});
 const db=ledger(join(dir,'world-forward.sqlite'));
 db.save('start',Math.ceil(Date.now()/900000)*900);
 if(continuous)db.save('continuous-v2',{at:Date.now()});
 const start=db.get('start'),end=continuous?Infinity:start+studySeconds;
 let busy=false,settling=false,nextSettlement=0,finished=false;
 async function settle(){
  for(const o of db.status().pending){
   if(Date.now()<(o.t+960)*1000)continue;
   const m=await api.market(o.a,o.t);
   if(m.status!=='finalized')continue;
   assert(m.ticker===tickerAt('WX'+o.a+'15M',o.t*1000).ticker&&m.openTime===o.t&&m.closeTime===o.t+900&&['yes','no'].includes(m.result));
   assert(m.accounts[CASH][o.side+'Mint']===o.mint);
   db.save('result/'+o.id,{side:m.result,at:Date.now()});
  }
 }
 async function tick(){
  if(busy)return;
  busy=true;
  try{
   const now=Date.now(),t=Math.floor(now/900000)*900,s=now/1000-t;
   if(t>=start&&t<end){
    for(const [asset,k] of [['SOL',180],['BTC',300],['BTC',420]]){
     const id=asset+'/'+t,step=id+'/'+k;
     if(s<k+7||s>=k+35)continue;
     if(db.get('check/'+step)||!db.save('check/'+step,{at:now}))continue;
     let o,h,book,reason;
     if(s>=k+11)reason='missed';
     else if(db.get('attempt/'+id))reason='already attempted';
     else try{
      ({o,h,book,reason}=await decision(api,asset,t,k));
      if(Date.now()>(t+k+11)*1000){o=null;reason='late inputs';}
     }catch(e){reason=['reference unavailable','trigger unavailable','HTTP 401','HTTP 403','HTTP 429','paused'].includes(e.message)?e.message:'missing inputs';}
     const ready=Date.now();
     const research=search&&book&&(!reason||reason==='missing inputs')&&!o?features(book,t,k,h):undefined;
     db.save('signal/'+step,{ready,o:o??null,reason:reason??null,research});
     if(o&&!db.save('attempt/'+id,{step,ready}))continue;
     const target=Math.max((t+k+6+(o?.wait??5))*1000,ready+(o?.wait??0)*1000);
     if(target>Date.now())await new Promise(r=>setTimeout(r,target-Date.now()));
     const shared=o?null:{};
     await Promise.all((o?[o.side]:['yes','no']).map(async side=>{
      try{
       const q=await api.sample(asset,t,side,h?.[side+'Mint'],target,shared);
       const eligible=o&&q.mint===h[side+'Mint']&&q.begin<=target+500&&q.received<=target+4000&&q.ts>=t+k+5;
       const accepted=!!eligible&&db.buy(id,q,o.limit);
       db.save('quote/'+step+'/'+side,{...q,target,control:!o,accepted});
      }catch(e){
       const at=Date.now();
       const reason=at>=target+4000||e?.name==='TimeoutError'||e?.message==='deadline'?'timeout':
        ['HTTP 401','HTTP 403','HTTP 429','paused'].includes(e?.message)?e.message:'capture failed';
       db.save('error/'+step+'/'+side,{at,target,reason});
      }
     }));
    }
   }
   if(!settling&&now>=nextSettlement){
    nextSettlement=now+30000;
    settling=true;
    // Settlement must never hold the capture loop across a checkpoint.
    void settle().then(()=>{
     if(t>=end&&!db.status().pending.length){clearInterval(timer);finished=true;}
    }).catch(()=>console.warn('[world-forward] settlement unavailable'))
      .finally(()=>{settling=false;});
   }
  }catch{console.warn('[world-forward] observation unavailable');}finally{busy=false;}
 }
 let search=null;
 if(continuous){
  try{search=startSearch(dir,db.get,client(key).market)}
  catch{console.warn('[research] unavailable')}
 }
 const timer=setInterval(tick,250);
 console.log('[world-forward] paper only',new Date(start*1000).toISOString(),continuous?'continuous v2':new Date(end*1000).toISOString());
 let cached,until=0;
 return {db,research:()=>search?.snapshot(),stop:()=>{clearInterval(timer);search?.stop()},snapshot(){
  if(Date.now()>=until){cached={...db.summary(),finished,continuous,captureVersion:2,end:continuous?null:end,expected:checksDue(start,Date.now()/1000,continuous)};until=Date.now()+5000;}
  return cached;
 }};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const dir=process.env.DATA_DIR||'./data';
 if(process.argv.includes('--status')){
  const db=ledger(join(dir,'world-forward.sqlite'));
  const rows=db.all('quote/'),z=db.status();
  const comparison={};
  const reasons={};
  for(const signal of db.all('signal/')){
   const reason=signal.reason??signal.o?.kind??'no signal';
   reasons[reason]=(reasons[reason]??0)+1;
  }
  for(const a of ['BTC','SOL']){
   const sample=rows.filter(q=>q.a===a&&q.valid);
   const gaps=sample.map(q=>q.gap*100).sort((a,b)=>a-b);
   comparison[a]={count:gaps.length,medianGapCents:gaps[Math.floor(gaps.length/2)]??null,
    p90GapCents:gaps[Math.floor(gaps.length*.9)]??null,
    overCap:sample.filter(q=>q.worst>.70).length,accepted:sample.filter(q=>q.accepted).length};
  }
  console.log({comparison,reasons});
  const now=Math.floor(Date.now()/1000),start=db.get('start');
  const continuous=!!db.get('continuous-v2'),expected=checksDue(start,now,continuous);
  console.log({start,continuous,end:start&&!continuous?start+studySeconds:null,expected,probes:db.all('probe/').length,checks:db.all('check/').length,errors:db.all('error/').length,
   quotes:rows.length,valid:rows.filter(q=>q.valid).length,attempts:db.all('attempt/').length,
   ...z,pending:z.pending.length});
  db.close();
 }else{
  assert(/^(false|0|off|no)$/i.test(process.env.WORLD_AUTO_TRADE??'false'));
  const key=process.env.WORLD_API_KEY?.trim();
  if(process.argv.includes('--probe')){
   const api=client(key);
   mkdirSync(dir,{recursive:true});
   const db=ledger(join(dir,'world-forward.sqlite'));
   for(const a of ['BTC','SOL'])for(const side of ['yes','no']){
    try{
     const q=await api.sample(a,Math.floor(Date.now()/900000)*900,side);
     db.save('probe/'+q.begin+'/'+a+'/'+side,q);
     console.log(a,side,q.valid,q.price,q.worst,q.proxy);
    }catch{console.log(a,side,'unavailable');process.exitCode=1;}
   }
   db.close();
  }else startForward({key,dir});
 }
}
