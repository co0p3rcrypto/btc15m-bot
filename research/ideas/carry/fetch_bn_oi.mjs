// Current Binance USDT-M open interest (notional) for every Binance symbol used by S1/S2 in the last 8 weeks.
// node fetch_bn_oi.mjs -> research/data/carry/ctx/bn_oi.json = {SYMBOL: oiNotionalUSDT}
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
const D=new URL('../../data/carry/',import.meta.url).pathname;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const syms=new Set();
for(const f of ['rows_s1_primary.json','rows_s2_primary.json']){if(!existsSync(D+f))continue;const rows=JSON.parse(readFileSync(D+f,'utf8'));
  const weeks=[...new Set(rows.map(r=>r.week))].sort().slice(-8);
  for(const r of rows)if(weeks.includes(r.week))for(const id of r.legs_ids)if(id.startsWith('BN|'))syms.add(id.slice(3));}
const prem=Object.fromEntries((await (await fetch('https://fapi.binance.com/fapi/v1/premiumIndex')).json()).map(x=>[x.symbol,+x.markPrice]));
const out={};
for(const s of syms){const r=await fetch(`https://fapi.binance.com/fapi/v1/openInterest?symbol=${s}`);if(r.ok){const j=await r.json();out[s]=+j.openInterest*(prem[s]||0);}await sleep(150);}
writeFileSync(D+'ctx/bn_oi.json',JSON.stringify(out));console.log('bn oi',Object.keys(out).length);
