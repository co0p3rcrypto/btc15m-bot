import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {tickerAt} from '../../../world-quotes.mjs';
import {outcomes,priceSeries,readData} from '../../books/archive.mjs';
import {request} from '../../books/fetch.mjs';
import {WEEK,serialize,signP,sum} from '../../books/ledger.mjs';
import {openPanel} from '../printstudy/cache.mjs';
import {start,end,folder,load} from './fetch.mjs';
import {signal,variants} from './signal.mjs';
import {account} from './ledger.mjs';
const split=start+11*WEEK;
const {book}=openPanel(),px=priceSeries(),labels=outcomes(),hourly=readData('world-box.json').WXBTC60M;
const groups=variants(),coverage={markets:0,valid:0,narrow:0,triggered:0},files=[];
for(let t=start;t<end;t+=3600){
 assert(existsSync(folder+t+'.json.gz'),'incomplete archive at '+t);
 assert(Math.abs(labels.get(t).open-hourly[t].open)<=.01);
 assert(Math.abs(labels.get(t+2700).close-hourly[t].close)<=.01);
 assert.equal(hourly[t].up,hourly[t].close>=hourly[t].open);
}
for(let t=start;t<end;t+=3600){
 const hour=load(t),m=hourly[t];
 coverage.markets++;
 coverage.valid+=Number(hour.some(v=>v));
 coverage.narrow+=Number(hour.some(v=>v?.spread<=.04));
 const orders=signal({t,hour,quarter:book,strike:m.open,open:u=>labels.get(u).open,px,
  settled:(u,now)=>labels.get(u).settled<=now?labels.get(u).up:undefined});
 if(!orders.size)continue;
 coverage.triggered++;
 files.push(t);
 for(const [key,o] of orders){
  const fast=hour[o.s+5]?.[o.side],slow=hour[o.s+10]?.[o.side];
  groups[key].push({...o,up:m.up,get:s=>{
   assert(s===o.s+5||s===o.s+10);
   return s===o.s+5?fast:slow;
  }});
 }
}
console.log('Book coverage',coverage);
const releases=new Map();
for(const t of files){
 const ticker=tickerAt('WXBTC60M',t*1000).ticker;
 const file=folder+t+'-settlement.json';
 if(!existsSync(file)){
  const m=await request('https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+ticker);
  assert(m?.ticker===ticker&&m.openTime===t&&m.closeTime===t+3600&&m.status==='finalized');
  assert.equal(m.result,hourly[t].up?'yes':'no');
  assert(Number.isSafeInteger(m.closedAt)&&m.closedAt>=t+3600);
  writeFileSync(file,JSON.stringify({ticker,closedAt:m.closedAt,up:m.result==='yes'}));
 }
 const r=JSON.parse(readFileSync(file));
 assert.equal(r.ticker,ticker);assert.equal(r.up,hourly[t].up);
 releases.set(t,Math.max(t+3900,r.closedAt+60));
}
for(const rows of Object.values(groups))for(const o of rows)o.settled=releases.get(o.t);
const modes={base:{},stress:{extra:.01},slow:{delay:5},cap:{cap:true},both:{extra:.02,delay:5}};
function report(rows,l,h){
 const data={};
 for(const [mode,opts] of Object.entries(modes))data[mode]=account(rows,l,h,opts);
 const a=data.base;
 data.pass=a.trades>=20&&a.ex5>0&&a.drawdown<=5&&[a,data.stress,data.slow,data.cap].every(r=>r.mean>0&&!r.rejected.funds);
 return data;
}
const table=[];
for(const [key,rows] of Object.entries(groups)){
 const early=report(rows.filter(o=>o.settled<=split),start,split);
 const later=report(rows,split,end),full=report(rows,start,end);
 table.push({key,early,later,full});
}
const top=table.filter(v=>v.early.pass).sort((a,b)=>b.early.stress.mean-a.early.stress.mean)[0];
const best=table.toSorted((a,b)=>b.full.base.mean-a.full.base.mean)[0];
const blocks=table.map(x=>Array.from({length:11},(_,i)=>sum(x.full.base.weekly.slice(2*i,2*i+2))));
const maximum=best.full.base.net;
let hits=0;
for(let mask=0;mask<2048;mask++){
 hits+=Number(blocks.some(row=>row.reduce((v,x,i)=>v+((mask>>i)&1?-x:x),0)>=maximum-1e-8));
}
const summary={coverage,candidates:table.filter(r=>r.early.pass).length,selected:top?.key??null,
 pass:!!(top?.later.pass&&top.later.both.mean>0&&top.later.both.rejected.funds===0),
 laterSignP:top?signP(top.later.stress.weekly):null,best:best.key,maximum,familyP:hits/2048};
console.log(summary);
for(const x of table.toSorted((a,b)=>b.full.base.mean-a.full.base.mean).slice(0,5))console.log(x.key,x.full.base.trades,...[x.early.base.mean,x.later.base.mean,x.full.base.mean,x.full.both.mean,x.full.base.drawdown].map(v=>v.toFixed(3)));
writeFileSync('research/ideas/hourbridge/results.json',serialize({...summary,table}));
