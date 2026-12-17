import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {choose,evaluate} from './replay.mjs';
const root='research/data/afternoon/';
const asof=Number(process.argv[2]||1797541796);
const read=file=>JSON.parse(readFileSync(file));
const metadata=read(root+'metadata-'+asof+'.json');
const sites=read('research/ideas/weather2/cities.json');
const models=Object.fromEntries(Object.keys(sites).map(city=>[city,read(root+city+'.json')]));
const digest=f=>createHash('sha256').update(readFileSync(f)).digest('hex');
const hash={};
for(const [city,v] of Object.entries(models)){
 const station=sites[city].icao;
 assert.equal(digest(root+station+'.csv'),v.history);
 assert.equal(digest('research/data/weather2/metar/'+station+'.csv'),v.sample);
 hash[city]=[v.history,v.sample];
}
const eventList=[];
const coverage={days:0,missing:{},status:{}};
for(const [key,data] of Object.entries(metadata)){
 const code=key.split('-')[1];
 const file=['weather/','weather2/world/','weather2/world_unsettled/'].map(
  s=>'research/data/'+s+key+'.json').find(f=>existsSync(f));
 assert(file);
 const event=read(file);
 assert.equal(event.event,key);
 assert.equal(event.metadata.icao,data.station);
 assert.equal(event.metadata.date,data.date);
 assert.equal(sites[code].icao,data.station);
 assert.equal(event.markets.length,Object.keys(data.outcomes).length);
 for(const m of event.markets){
  const r=data.outcomes[m.ticker];
  assert(r&&r.closeTime===m.closeTime&&event.close===r.closeTime);
  if(m.result&&r.status==='finalized')assert.equal(m.result,r.result);
  coverage.status[r.status]=(coverage.status[r.status]||0)+1;
  for(const side of ['yes','no']){
   let prev=-Infinity;
   for(const q of m[side]??[]){
    assert(Number.isSafeInteger(q.ts)&&q.ts>prev);
    prev=q.ts;
   }
  }
 }
 const pred={};
 for(const lag of [20,40])for(const h of [13,15,17]){
  const model=models[code].predictions[[data.date,h,lag].join('/')];
  if(!model)coverage.missing[[lag,h]]=(coverage.missing[[lag,h]]||0)+1;
  else assert.equal(model.when,event.close-(24-h)*3600);
  pred[[h,lag]]=model;
 }
 eventList.push({event,pred});
 coverage.days++;
}
assert.equal(coverage.days,238);
const tests=[];
for(const rule of ['cooled','higher','against'])for(const h of [13,15,17])for(const cut of [.06,.12]){
 const key=[rule,h,cut].join('/');
 const opportunities={cityDays:0,forecast:0,condition:0,target:0,usableOffer:0,eligible:0};
 const evaluateAt=({lag=20,twoSided=false,counts,...options}={})=>{
  const orders=eventList.map(({event,pred})=>choose(event,pred[[h,lag]],rule,cut,{twoSided,counts})).filter(Boolean);
  return evaluate(orders,metadata,asof,options);
 };
 const base=evaluateAt({counts:opportunities}),extra=evaluateAt({extra:.01}),slow=evaluateAt({delay:120}),
  lagged=evaluateAt({lag:40}),both=evaluateAt({twoSided:true});
 const pass=base.trades>=15&&base.ex2>0&&base.drawdown<=5&&Math.min(...base.weekly)>0&&
  [base,extra,slow,lagged].every(x=>x.net>0&&!x.unresolved&&!x.reject.cash);
 assert.equal(base.intents,opportunities.eligible);
 tests.push({key,pass,opportunities,base,extra,slow,lagged,both});
}
console.log(coverage);
for(const r of tests)console.log(r.key,r.base.intents,r.base.trades,r.base.wins,r.base.unresolved,
 ...[r.base,r.extra,r.slow,r.lagged,r.both].map(x=>x.mean.toFixed(3)),r.pass);
const result={asof,coverage,hash,metadataSha:digest(root+'metadata-'+asof+'.json'),tests};
writeFileSync(new URL('./results-'+asof+'.json',import.meta.url),JSON.stringify(result,null,1)+'\n');
