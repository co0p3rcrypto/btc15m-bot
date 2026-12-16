// Exploratory (NOT pre-registered): hourly check for outcomes that closed on/after 2026-10-01, where Polymarket
// still serves 1h buckets. Counts how often World's best-side edge after costs reached 4/8/12c at any hour
// (same guards as PREREG, plus Polymarket points in the first 24h of its series dropped as listing placeholders).
import * as L from './lib.mjs';import fs from 'fs';import {legCost} from '../../../world-diverge.mjs';
const R=JSON.parse(fs.readFileSync(L.DATA+'/matches.json')).filter(r=>r.yesToken&&r.closedAt>=Date.UTC(2026,9,1)/1000&&(r.polyVolume||0)>=10000);
const rows=[];let hours=0;const hits={4:new Map(),8:new Map(),12:new Map()};
for(const r of R){
  const h=JSON.parse(fs.readFileSync(`${L.DATA}/hist_${r.ticker}.json`));
  const wy=h.world.yes.sort((a,b)=>a.ts-b.ts),wn=h.world.no.sort((a,b)=>a.ts-b.ts);if(!wy.length&&!wn.length)continue;
  const from=Math.max(r.openTime,(wy[0]||wn[0]).ts)-((Math.max(r.openTime,(wy[0]||wn[0]).ts))%3600),to=r.closedAt-86400;
  const P=[];for(let s=from;s<to;s+=14*86400){const x=await L.get(`https://data-api.polymarket.com/v2/prices-history?token_id=${r.yesToken}&start=${s}&end=${Math.min(to,s+14*86400)}&bucket_seconds=3600`);P.push(...(x.data||[]).filter(p=>p.resolution_seconds>0));}
  const first6=h.poly.filter(p=>p.resolution_seconds>0).sort((a,b)=>a.timestamp-b.timestamp)[0]?.timestamp??0;
  const pm=new Map(P.map(p=>[p.timestamp,p.price]));
  const last=(arr,t)=>{let b=null;for(const x of arr){if(x.ts<=t)b=x;else break;}return b&&b.ts>t-3*3600?b:null;};
  for(let t=from;t<=to;t+=3600){
    const p=pm.get(t);if(p==null||p<.01||p>.99||t<first6+86400)continue;
    const y=last(wy,t),n=last(wn,t);let best=-1,side=null,ask=null;
    if(y&&y.ask>0&&y.ask<1&&y.askQty>0){const e=p-legCost(y.ask);if(e>best){best=e;side='yes';ask=y.ask;}}
    if(n&&n.ask>0&&n.ask<1&&n.askQty>0){const e=1-p-legCost(n.ask);if(e>best){best=e;side='no';ask=n.ask;}}
    if(!side)continue;hours++;
    for(const X of [4,8,12])if(best>=X/100&&best<=.4&&!hits[X].has(r.ticker))hits[X].set(r.ticker,{event:r.event,t,side,ask,p,edge:best,result:r.result,profit:+(r.result===side)-legCost(ask)});
  }
}
const out={outcomes:R.length,hours,hits:Object.fromEntries(Object.entries(hits).map(([X,m])=>[X,[...m.entries()]]))};
fs.writeFileSync('hourly.json',JSON.stringify(out,null,1));
console.log('outcomes',R.length,'usable hours',hours);for(const X of [4,8,12]){const v=[...hits[X].values()];console.log(X+'c',v.length,'bets, events',new Set(v.map(x=>x.event)).size,'profit',v.reduce((a,b)=>a+b.profit,0).toFixed(3),JSON.stringify(v.slice(0,5)));}
