import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
const root='research/data/outside/';
const rows=JSON.parse(readFileSync(root+'windows.json'));
const audit=[];
for(let i=0;i<rows.length;i+=100){
 const [t,id,condition,slug,up]=rows[i];
 const file=root+slug+'.json';
 if(!existsSync(file)){
  const r=await fetch('https://gamma-api.polymarket.com/markets/slug/'+slug,{signal:AbortSignal.timeout(20000)});
  assert(r.ok,'HTTP '+r.status);
  const m=await r.json();
  assert.equal(m.id,id);
  assert.equal(m.conditionId,condition);
  assert.equal(m.slug,slug);
  assert.equal(Date.parse(m.eventStartTime),t*1000);
  assert.equal(Date.parse(m.endDate),(t+900)*1000);
  assert(m.closed&&/Chainlink/i.test(m.description));
  const yes=JSON.parse(m.outcomes).indexOf('Up');
  assert(yes>=0);
  assert.equal(+JSON.parse(m.outcomePrices)[yes],up);
  writeFileSync(file,JSON.stringify({t,id,slug,up,min:m.orderMinSize,fees:m.feeSchedule,average:/TWAP|average/i.test(m.description)}));
  await delay(350);
 }
 audit.push(JSON.parse(readFileSync(file)));
}
console.log('validated',audit.length,'min sizes',new Set(audit.map(x=>x.min)),'averaging language',audit.filter(x=>x.average).length);
writeFileSync('research/ideas/outside/check.json',JSON.stringify(audit,null,2)+'\n');
