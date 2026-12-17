// Snapshot of current listings, OI and 24h volume on all venues (public, read-only). node snap_ctx.mjs
import {writeFileSync} from 'node:fs';
const D=new URL('../../data/carry/ctx/',import.meta.url).pathname;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const post=b=>fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}).then(async r=>{if(!r.ok)throw Error('HL '+r.status);return r.json();});
const get=async u=>{for(let a=0;a<4;a++){const r=await fetch(u);if(r.ok)return r.json();await sleep(2000*(a+1));}throw Error('GET '+u);};
const stamp=new Date().toISOString();
const out={stamp};
const dexes=['',...(await post({type:'perpDexs'})).filter(Boolean).map(d=>d.name)];
out.hl={};
for(const dex of dexes){out.hl[dex||'main']=await post({type:'metaAndAssetCtxs',dex});await sleep(1500);}
out.hlSpot=await post({type:'spotMetaAndAssetCtxs'});await sleep(1500);
out.hlPredicted=await post({type:'predictedFundings'});
out.bnInfo=await get('https://fapi.binance.com/fapi/v1/exchangeInfo');
out.bnFundingInfo=await get('https://fapi.binance.com/fapi/v1/fundingInfo');
out.bnTicker=await get('https://fapi.binance.com/fapi/v1/ticker/24hr');
out.bnPremium=await get('https://fapi.binance.com/fapi/v1/premiumIndex');
out.bnSpotInfo=await get('https://api.binance.com/api/v3/exchangeInfo?permissions=SPOT');
out.byInstr=[];let cur='';do{const j=await get('https://api.bybit.com/v5/market/instruments-info?category=linear&limit=1000'+(cur?'&cursor='+encodeURIComponent(cur):''));out.byInstr.push(...j.result.list);cur=j.result.nextPageCursor;}while(cur);
out.byTickers=(await get('https://api.bybit.com/v5/market/tickers?category=linear')).result.list;
out.bySpot=(await get('https://api.bybit.com/v5/market/instruments-info?category=spot&limit=1000')).result.list;
out.okxInstr=(await get('https://www.okx.com/api/v5/public/instruments?instType=SWAP')).data;
out.okxTickers=(await get('https://www.okx.com/api/v5/market/tickers?instType=SWAP')).data;
out.okxOI=(await get('https://www.okx.com/api/v5/public/open-interest?instType=SWAP')).data;
out.kraken=(await get('https://api.kraken.com/0/public/AssetPairs')).result;
out.coinbase=await get('https://api.exchange.coinbase.com/products');
writeFileSync(D+'snapshot.json',JSON.stringify(out));
console.log('saved',stamp,Object.fromEntries(Object.entries(out).map(([k,v])=>[k,Array.isArray(v)?v.length:typeof v==='object'?Object.keys(v).length:v])));
