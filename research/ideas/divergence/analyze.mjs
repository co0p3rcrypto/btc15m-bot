// Step 2b + 3: build the 6h panel and run the pre-registered test (see PREREG.md). Writes panel.csv / bets_*.csv / results.json.
import * as L from './lib.mjs';import fs from 'fs';import {legCost,DIVERGE_SERIES} from '../../../world-diverge.mjs';
const R=JSON.parse(fs.readFileSync(L.DATA+'/matches.json'));
const PE=JSON.parse(fs.readFileSync(L.DATA+'/polyevents.json'));
const pmByTok={};for(const e of Object.values(PE))for(const m of e.markets){const t=JSON.parse(m.clobTokenIds||'[]')[0];if(t)pmByTok[t]=m;}
const H=6*3600,SPLIT=Date.UTC(2026,9,1)/1000,MAXE=.40,MINVOL=10000;
// last point with ts<=t and ts>t-H (array sorted by ts)
function at(arr,t,key='ts'){let lo=0,hi=arr.length-1,b=-1;while(lo<=hi){const m=(lo+hi)>>1;if(arr[m][key]<=t){b=m;lo=m+1;}else hi=m-1;}
  return b>=0&&arr[b][key]>t-H?arr[b]:null;}
// --- resolution mismatch (all matched pairs) ---
const matched=R.filter(r=>r.yesToken);
const mism=matched.filter(r=>r.polyResult!==r.result);
const panel=[],cover={outcomes:0,withWorld:0,withPoly:0,withBoth:0,snaps:0};
for(const r of matched){
  cover.outcomes++;
  const f=`${L.DATA}/hist_${r.ticker}.json`;if(!fs.existsSync(f))continue;
  const h=JSON.parse(fs.readFileSync(f));
  const wy=h.world.yes.filter(x=>x.ts).sort((a,b)=>a.ts-b.ts),wn=h.world.no.filter(x=>x.ts).sort((a,b)=>a.ts-b.ts);
  const pp=h.poly.filter(x=>x.resolution_seconds>0).sort((a,b)=>a.timestamp-b.timestamp);
  if(wy.length||wn.length)cover.withWorld++;if(pp.length)cover.withPoly++;if((wy.length||wn.length)&&pp.length)cover.withBoth++;
  const pm=pmByTok[r.yesToken];const pclose=pm?.closedTime?Math.floor(new Date(pm.closedTime.replace(' ','T').replace(/\+00$/,'Z'))/1000):Infinity;
  const tEnd=Math.min(r.closedAt,isFinite(pclose)?pclose:r.closedAt)-86400;
  for(let t=Math.ceil(r.openTime/H)*H;t<=tEnd;t+=H){
    const y=at(wy,t),n=at(wn,t),p=at(pp,t,'timestamp');
    if(!p||(!y&&!n))continue;
    const ya=y&&y.ask>0&&y.ask<1&&y.askQty>0?y.ask:null,na=n&&n.ask>0&&n.ask<1&&n.askQty>0?n.ask:null;
    panel.push({event:r.event,series:r.series,ticker:r.ticker,t,yesAsk:ya,noAsk:na,yesQty:y?.askQty??null,noQty:n?.askQty??null,poly:p.price,
      result:r.result,polyResult:r.polyResult,vol:r.polyVolume,closedAt:r.closedAt});cover.snaps++;
  }
}
const csv=(rows,f)=>{if(!rows.length)return fs.writeFileSync(f,'');const k=Object.keys(rows[0]);fs.writeFileSync(f,k.join(',')+'\n'+rows.map(r=>k.map(x=>r[x]??'').join(',')).join('\n')+'\n');};
csv(panel,L.DATA+'/panel.csv');
function edgeOf(s){
  if(s.poly<.01||s.poly>.99||s.vol<MINVOL)return null;
  const legs=[];if(s.yesAsk!=null)legs.push(['yes',s.yesAsk,s.poly-legCost(s.yesAsk)]);
  if(s.noAsk!=null)legs.push(['no',s.noAsk,(1-s.poly)-legCost(s.noAsk)]);
  return legs.sort((a,b)=>b[2]-a[2])[0]||null;
}
function bets(X,{series=null,extra=0}={}){
  const by=new Map();
  for(const s of panel){if(series&&!series.includes(s.series))continue;if(by.has(s.ticker))continue;
    const e=edgeOf(s);if(!e||e[2]<X||e[2]>MAXE)continue;
    const cost=legCost(e[1])+extra;
    by.set(s.ticker,{...s,side:e[0],ask:e[1],edge:e[2],cost,win:+(s.result===e[0]),profit:+(s.result===e[0])-cost});}
  return [...by.values()];
}
const tstat=a=>{const n=a.length;if(n<2)return null;const m=a.reduce((x,y)=>x+y,0)/n;const v=a.reduce((x,y)=>x+(y-m)**2,0)/(n-1);return v>0?m/Math.sqrt(v/n):null;};
function stats(B){
  const p=B.map(b=>b.profit),ev={};for(const b of B)ev[b.event]=(ev[b.event]||0)+b.profit;const E=Object.values(ev);
  const r=x=>x==null?null:Math.round(x*1000)/1000;
  return {n:B.length,events:E.length,total:r(p.reduce((a,b)=>a+b,0)),mean:B.length?r(p.reduce((a,b)=>a+b,0)/B.length):null,
    win:B.length?r(B.filter(b=>b.win).length/B.length):null,meanCost:B.length?r(B.reduce((a,b)=>a+b.cost,0)/B.length):null,
    meanEdge:B.length?r(B.reduce((a,b)=>a+b.edge,0)/B.length):null,tNaive:r(tstat(p)),tEvent:r(tstat(E)),
    yesBets:B.filter(b=>b.side==='yes').length,noBets:B.filter(b=>b.side==='no').length};
}
const out={coverage:cover,mismatch:{pairs:matched.length,mismatched:mism.length,list:mism.map(r=>[r.ticker,r.result,r.polyResult])},results:{}};
for(const X of [.08,.04,.12]){
  const B=bets(X);csv(B,`${L.DATA}/bets_${Math.round(X*100)}.csv`);
  out.results[X]={all:stats(B),early:stats(B.filter(b=>b.closedAt<SPLIT)),late:stats(B.filter(b=>b.closedAt>=SPLIT)),
    alertSeries:stats(bets(X,{series:DIVERGE_SERIES})),stress2c:stats(bets(X,{extra:.02})),
    byEvent:Object.fromEntries(Object.entries(B.reduce((a,b)=>{(a[b.event]??=[]).push(b);return a;},{})).map(([e,bb])=>[e,stats(bb)]))};
}
fs.writeFileSync('results.json',JSON.stringify(out,null,1));
console.log(JSON.stringify({coverage:out.coverage,mismatch:{pairs:out.mismatch.pairs,mismatched:out.mismatch.mismatched}}));
for(const [X,v] of Object.entries(out.results)){console.log('\nX=',X);for(const k of ['all','early','late','alertSeries','stress2c'])console.log(' ',k.padEnd(11),JSON.stringify(v[k]));}
