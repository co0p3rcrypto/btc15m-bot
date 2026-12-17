import {parseDesc,utcStamp} from '../hip4/hip4_snap.mjs';
import {tickerAt} from '../../../world-quotes.mjs';
import assert from 'node:assert/strict';
export const start=Date.parse('2026-12-17T21:30:00Z')/1000,end=start+92*900;
export const times=Array.from({length:8},(_,i)=>138+60*i);
export const root='research/data/twinfeeds/';
export const host='https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/';
export const worldURL=t=>host+tickerAt('WXBTC15M',t*1000).ticker;
const headers={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
const stream='https://data.chain.link/streams/btc-usd-twap-60s-streams';
const blocked=new Map();
async function fetchPublic(url,fn,params={},timeout=3100){
 const begin=Date.now(),domain=new URL(url).hostname;
 if((blocked.get(domain)??0)>begin)return {begin,received:begin,error:'paused'};
 try{
  const res=await fetch(url,{...params,signal:AbortSignal.timeout(timeout)});
  if(!res.ok){
   await res.body?.cancel();
   if(res.status===429)blocked.set(domain,Date.now()+Math.max(90000,1000*(Number(res.headers.get('retry-after'))||0)));
   if([401,403].includes(res.status))blocked.set(domain,Infinity);
   return {begin,received:Date.now(),error:res.status};
  }
  const raw=await res.json(),received=Date.now();
  return {begin,received,date:res.headers.get('date'),age:res.headers.get('age'),data:fn(raw)};
 }catch(e){return {begin,received:Date.now(),error:e.name};}
}
function info(body,fn,timeout){
 assert(['outcomeMeta','l2Book'].includes(body.type));
 return fetchPublic('https://api.hyperliquid.xyz/info',fn,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)},timeout);
}
export function market(t,m){
 assert(m.ticker===tickerAt('WXBTC15M',t*1000).ticker&&m.openTime===t&&m.closeTime===t+900);
 assert(m.status==='active'&&!m.result&&m.rulesPrimary?.tokens?.source?.value==='Chainlink BTC/USD 60-second time-weighted average');
 const strike=Number(m.metadata?.open_price)/1e11;
 assert(Number.isFinite(strike)&&strike>0);
 const [bid,ask,noBid,noAsk]=[m.yesBid,m.yesAsk,m.noBid,m.noAsk].map(Number);
 return {ticker:m.ticker,strike,bid,ask,noBid,noAsk};
}
export const getWorld=t=>fetchPublic(worldURL(t),m=>market(t,m),{headers});
export function selectFox(t,meta){
 const candidates=[];
 for(const o of meta.outcomes){
  if(o.venue!=='fox'||o.name!=='template:binaryPriceExternal')continue;
  const d=parseDesc(o.description);
  if(d.feed!==stream||d.instrument!=='BTC/USD'||d.shortName!=='BTC'||d.seconds!=='60'||
    /5-minute|5m round/i.test(d.priceDescription)||utcStamp(d.time)!==(t+900)*1000)continue;
  assert(o.sideSpecs?.[0]?.name==='template:Yes'&&o.sideSpecs[1]?.name==='template:No');
  assert(+d.threshold>0&&Number.isSafeInteger(o.outcome));
  candidates.push({id:o.outcome,coin:'#'+o.outcome+'0',strike:+d.threshold,quote:o.quoteToken,expiry:t+900});
 }
 assert(candidates.length===1);return candidates[0];
}
export const getFoxId=t=>info({type:'outcomeMeta'},r=>selectFox(t,r),9000);
export function selectPoly(t,e){
 const m=e.markets[0];
 assert(e.markets.length===1&&e.slug==='btc-updown-15m-'+t&&m.slug===e.slug);
 assert(Date.parse(m.eventStartTime)===t*1000&&Date.parse(m.endDate)===(t+900)*1000);
 assert(m.resolutionSource===stream&&m.description.includes('60-second')&&m.active&&!m.closed);
 assert(JSON.parse(m.outcomes).join('/')==='Up/Down'&&m.conditionId);
 const token=JSON.parse(m.clobTokenIds)[0];
 assert(/^\d+$/.test(token));
 const strike=e.eventMetadata?.priceToBeat==null?null:Number(e.eventMetadata.priceToBeat);
 assert(strike===null||strike>0);
 return {condition:m.conditionId,token,strike,expiry:t+900};
}
export const getPolyId=t=>fetchPublic('https://gamma-api.polymarket.com/events/slug/btc-updown-15m-'+t,r=>selectPoly(t,r),{},9000);
export const getFox=id=>info({type:'l2Book',coin:id.coin},r=>{
 assert(r.coin===id.coin);
 const [b,a]=r.levels.map(v=>v[0]);
 return {ts:+r.time,bid:+b?.px,ask:+a?.px,bs:+b?.sz,as:+a?.sz};
});
export const getPoly=id=>fetchPublic('https://clob.polymarket.com/book?token_id='+id.token,r=>{
 assert(r.market===id.condition&&r.asset_id===id.token);
 const b=r.bids.reduce((p,v)=>!p||+v.price>+p.price?v:p,null);
 const a=r.asks.reduce((p,v)=>!p||+v.price<+p.price?v:p,null);
 return {ts:+r.timestamp,bid:+b?.price,ask:+a?.price,bs:+b?.size,as:+a?.size};
});
