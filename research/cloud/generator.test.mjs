import test from 'node:test';
import assert from 'node:assert/strict';
import {fresh,observe} from './search.mjs';
import {generate,direction,space} from './generator.mjs';
const t=1800000000,day=86400000;
test('migrates without changing existing wallets and locks before next market',()=>{
 const s=fresh(t),original=structuredClone(s.rules);
 generate(s,t*1000);assert.equal(s.rules.length,28);
 assert.deepEqual(s.rules.slice(0,24),original);
 assert.equal(s.rules[24].born,t+900);
 const resumed=JSON.parse(JSON.stringify(s));
 assert(!generate(resumed,t*1000+day-1));
 assert(generate(resumed,t*1000+day));assert.equal(resumed.generator.count,8);
 assert.deepEqual(resumed.rules.slice(0,28),s.rules);
});
test('a future rule cannot read a price or open exposure on old signals',()=>{
 const s=fresh(t);generate(s,t*1000);s.rules=s.rules.slice(24);
 const r=s.rules.find(x=>x.k===300);Object.assign(r,{pattern:'drift',look:30,gap:2,filter:'any',confirm:'hold'});
 const f={mids:{240:4000,270:4500,300:5000,305:5100}};
 assert(direction(r,f));
 observe(s,id=>{assert(id.startsWith('signal/'));return {ready:(t+308)*1000,research:f}},(t+335)*1000);
 assert(s.rules.every(r=>r.open.length===0));
});
test('only both positive phases with sufficient observations can seed a child',()=>{
 const s=fresh(t);generate(s,t*1000);
 const [a,b,c]=s.rules.slice(24);
 for(const r of [a,b,c])Object.assign(r,{cash:31500000,n:45,best:[1000000],phases:[{n:22,net:4000000},{n:23,net:4000000}]});
 b.phases[1].net=-1;c.open.push({t});
 s.next=a.until;generate(s,a.until*1000);
 assert.deepEqual(s.generator.parents.map(x=>x.id),[a.id]);
 assert.equal(s.generator.closed,3);assert(s.rules.includes(c));
 assert.equal(s.rules.at(-4).parent,a.id);
 assert.equal(s.rules.at(-4).cash,23500000);
});
test('permutation covers grammar exactly once and active set stays bounded',()=>{
 const s=fresh(t);
 for(let i=0;i<space/4+1;i++){
  s.next=t+i*86400;generate(s,t*1000+i*day);
  assert(s.rules.length<=24+57*4);
 }
 assert.equal(s.generator.count,space);assert.equal(Object.keys(s.generator.used).length,space);
});
test('pattern, spread, confirmation and missing readings',()=>{
 const r={pattern:'turn',k:300,look:30,gap:3,filter:'narrowing',confirm:'advance',follow:false};
 const f={mids:{240:5000,270:4300,300:4800,305:4950},spread:200,before:400};
 assert.equal(direction(r,f),-1);
 assert.equal(direction(r,{...f,spread:null,before:null}),0);
 delete f.mids[240];assert.equal(direction(r,f),0);
});
test('records a new rule only on the selected side and retains rejected archives',()=>{
 const s=fresh(t);generate(s,t*1000);
 const r=s.rules.find(x=>x.id==='G4');
 s.rules=[r];s.next=r.born;
 const target=(r.born+311)*1000;
 observe(s,id=>{
  if(id.startsWith('signal/'))return {ready:target-2000,research:{no:'test',mids:{240:4100,270:4300,300:4900,305:5100}}};
  assert(id.endsWith('/no'));
  return {t:r.born,a:'BTC',side:'no',control:true,accepted:false,valid:true,captureVersion:2,mint:'test',target,begin:target,received:target+250,bookAt:target+100,ts:target/1000,ask:.5,qty:10,min:2000000,worst:.5};
 },target+25000);
 assert.equal(r.open.length,1);assert.equal(r.open[0].side,'no');
 r.open=[];s.next=r.until;
 const archive=[];
 generate(s,r.until*1000,(rule,ok)=>archive.push([rule.id,ok]));
 assert.deepEqual(archive,[['G4',false]]);
});
