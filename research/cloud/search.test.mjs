import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {tickerAt} from '../../world-quotes.mjs';
import {observe,settle,fresh,features,startSearch} from './search.mjs';
const start=1800000000,cash='CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH';
function feed(t,patch={}){
 const target=(t+311)*1000;
 return id=>{
  if(id.startsWith('signal'))return {ready:target-2000,research:features((_,s)=>({spread:.02,mid:s<300?.4:.5}),t,300,{yesMint:'aaa',noMint:'bbb'})};
  const side=id.endsWith('yes')?'yes':'no';
  return {a:'BTC',side,t,target,mint:side==='yes'?'aaa':'bbb',valid:true,control:true,accepted:false,captureVersion:2,ts:t+311,bookAt:target+50,begin:target,received:target+300,ask:.5,qty:10,min:2000000,worst:.5,...patch};
 };
}
function market(t){return {ticker:tickerAt('WXBTC15M',t*1000).ticker,openTime:t,closeTime:t+900,status:'finalized',result:'yes',accounts:{[cash]:{yesMint:'aaa',noMint:'bbb'}}}}
test('separate wallets, exact timing, verified settlement and no duplicate',()=>{
 const s=fresh(start),now=(start+335)*1000;
 assert.equal(s.rules.length,24);assert(!observe(s,feed(start),now-1));
 assert(observe(s,feed(start),now));assert(!observe(s,feed(start),now));
 assert.equal(s.rules.filter(r=>r.open.length).length,12);
 const at=(start+960)*1000;
 assert(!settle(s,start,market(start),at-1));assert(!settle(s,start,{...market(start),accounts:{}},at));
 assert(settle(s,start,market(start),at));assert(!settle(s,start,market(start),at));
 assert.equal(s.rules[0].cash,24490000);assert.equal(s.rules[1].cash,22490000);
});
test('no fills for missing, late, invalid, expensive or mismatched quotes',()=>{
 for(const p of [{valid:false},{control:false},{mint:'wrong'},{worst:.8,min:1250000},{received:(start+316)*1000},{qty:1},{ts:start+300}]){
  const s=fresh(start);observe(s,feed(start,p),(start+335)*1000);
  assert(s.rules.every(r=>!r.open.length));
 }
 const s=fresh(start);observe(s,()=>null,(start+335)*1000);assert.equal(s.missing,1);
});
test('pending reservations prevent a fifth dollar of exposure',()=>{
 const s=fresh(start);
 for(let i=0;i<5;i++){
  const t=start+i*900;
  observe(s,feed(t),(t+335)*1000);observe(s,()=>null,(t+455)*1000);
 }
 assert.equal(s.rules[0].open.length,4);assert.equal(s.rules[0].blocked,1);
});
test('restart preserves state and summary excludes raw market tokens',ctx=>{
 ctx.mock.timers.enable({apis:['Date'],now:(start+200)*1000});
 const dir=mkdtempSync(join(tmpdir(),'spotter-research-'));
 try{
  const boot=()=>startSearch(dir,feed(start),async()=>null);
  const a=boot();a.stop();ctx.mock.timers.tick(150000);
  const b=boot();assert.equal(b.snapshot().checks,1);b.stop();
  const c=boot();assert.equal(c.snapshot().checks,1);assert.equal(c.snapshot().rules[0].pending,1);
  assert(!JSON.stringify(c.snapshot()).includes('aaa'));c.stop();
 }finally{rmSync(dir,{recursive:true,force:true})}
});
test('dashboard script parses',()=>new Function(readFileSync(new URL('index.html',import.meta.url),'utf8').split('<script>')[1].split('</script>')[0]));
test('missing external bars never create a main intent and do not erase valid World evidence',async ctx=>{
 const {decision}=await import('../../world-forward.mjs');
 ctx.mock.method(globalThis,'fetch',async()=>{throw Error('offline')});
 const h={yesMint:'aaa',noMint:'bbb'},book=(_,s)=>({spread:.02,mid:s<300?.4:.5});
 const r=await decision({history:async()=>({h,book})},'BTC',start,300);
 assert.equal(r.o,null);assert.equal(r.reason,'missing inputs');
 for(const reason of [r.reason,'late inputs']){
  const s=fresh(start);
  observe(s,id=>id.startsWith('signal')?{...feed(start)(id),reason,research:features(r.book,start,300,r.h)}:feed(start)(id),(start+335)*1000);
  assert.equal(s.rules[0].open.length,Number(reason===r.reason));
 }
});
