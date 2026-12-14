import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, readFileSync, writeFileSync, copyFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {bookFrom, createShadow, tickerFor, finalSide} from './world-shadow.mjs';
import {features, predict, compare} from './market-aware.mjs';

const start = Date.UTC(2026,11,14,9,30);
const win = start / 900000;
const cash = 'cash';
const accounts = {yesMint:'yes',noMint:'no',marketLedger:'ledger',isInitialized:true};
const raw = {
  ticker:'WXBTC15M-26DEC140930-15',openTime:start/1000,closeTime:start/1000+900,
  status:'active',metadata:{open_price:4689458026454563},yesSubTitle:'Price to beat: $46,894.58',
  yesBid:'0.37',yesAsk:'0.39',noBid:'0.61',noAsk:'0.63',accounts:{cash:accounts},
  openInterest:5000,volume:300
};
const signal={side:'DOWN',upProbability:.28,profile:'hyper',regime:'CHOP',holdMs:12000};
const q={input:cash,output:'no',debit:1000000,impliedCents:64,worstCents:66,withinCap:true,
  deadline:start+150000,minimum:'1515152',quoted:'1562500',decimals:6};
function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'world5a-'));
  let now=start+120000;
  const options={
    cash,clock:()=>now,file:join(root,'shadow.sqlite'),getSignal:()=>signal,
    getSpot:()=>46800,fetchMarket:async()=>raw,fetchQuote:async()=>q,
    minMinutes:5,capCents:70,dailyLimit:5,hasKey:true
  };
  let collector;
  const startCollector=()=>{
    collector?.close();
    collector=createShadow(options);
    return collector;
  };
  t.after(()=>{collector?.close();rmSync(root,{recursive:true,force:true})});
  async function advance(seconds){
    for(let i=0;i<seconds;i++){
      await collector.tick();
      now+=1000;
    }
  }
  return {options,startCollector,advance,setTime:value=>{now=value}};
}

test('World start ticker, strike, binary finality and identity',()=>{
  assert.equal(tickerFor(win),raw.ticker);
  assert.equal(tickerFor(Date.UTC(2026,11,31,23,45)/900000),'WXBTC15M-26DEC312345-15');
  const book=bookFrom(raw,win,cash,46800,start);
  assert.throws(()=>bookFrom({...raw,openTime:raw.openTime+1},win,cash,46800,start));
  assert.throws(()=>bookFrom({...raw,yesSubTitle:'TBD'},win,cash,46800,start));
  assert.throws(()=>bookFrom({...raw,yesAsk:'0.22'},win,cash,46800,start));
  assert.equal(finalSide(raw,win,book.identity),null);
  const resolved={...raw,status:'finalized',result:'no',yesRedemptionValue:0};
  assert.equal(finalSide(resolved,win,book.identity),'DOWN');
  assert.throws(()=>finalSide({...resolved,yesRedemptionValue:10000},win,book.identity));
  assert.throws(()=>finalSide(resolved,win,{...book.identity,noMint:'other'}));
});

test('side-normalized momentum, liquidity and history gaps',()=>{
  const history=[0,60,90,120].map((s,i)=>bookFrom({...raw,noBid:.55+.02*i,noAsk:.57+.02*i},
    win,cash,46890-i*10,start+s*1000));
  const r=features(signal,history,q,start+121000);
  assert.equal(r.base,.72);
  assert.equal(r.mid,.62);
  assert(Math.abs(r.baseEdge-.08)<1e-9);
  assert(r.moves[30].btcBps>0 && r.moves[120].probability>r.moves[60].probability);
  assert.equal(r.openInterest,5000);
  assert.equal(features(signal,history.slice(-1),q,start+121000).moves[30],null);
  assert.throws(()=>features(signal,history,q,start+136000));
});

test('hold, restart, one sample per window and finalized settlement retry',async t=>{
  const f=fixture(t);
  const c=f.startCollector();
  await f.advance(12);
  assert.equal(c.info().sampleCount,0);
  await f.advance(1);
  assert.equal(c.info().pending,1);
  assert.equal(c.info().latest.prediction,null);
  f.options.fetchMarket=async()=>({...raw,status:'closed',result:'no'});
  const restarted=f.startCollector();
  await f.advance(4);
  assert.equal(restarted.exportData().attempts.length,1);
  f.setTime(start+910000);
  await restarted.tick();
  assert.equal(restarted.info().pending,1);
  f.setTime(start+980000);
  f.options.fetchMarket=async()=>({...raw,status:'finalized',result:'no',yesRedemptionValue:0});
  const settled=f.startCollector();
  await settled.tick();
  assert.equal(settled.info().settled,1);
  assert.equal(settled.exportData().samples[0].win,1);
});

test('over cap, absent route, late, expired, stale and missing key cannot train',async t=>{
  for(const change of [
    {fetchQuote:async()=>({...q,worstCents:70.04})},
    {fetchQuote:async()=>{throw Object.assign(Error('route_not_found'),{status:400})}},
    {fetchQuote:async()=>({...q,deadline:start+132000})},
    {fetchQuote:async()=>({...q,output:'other'})},
    {hasKey:false},{getSignal:()=>null}
  ]){
    const f=fixture(t);
    Object.assign(f.options,change);
    const c=f.startCollector();
    await f.advance(15);
    assert.equal(c.info().sampleCount,0);
    if(c.info().phase==='Quote unavailable')assert.equal(c.exportData().attempts[0].error,'DFlow route unavailable');
  }
  const f=fixture(t);
  f.setTime(start+589000);
  f.options.fetchQuote=async()=>({...q,deadline:start+620000});
  const c=f.startCollector();
  await f.advance(15);
  assert.equal(c.exportData().attempts.length,0);
});

test('market residual is deterministic and requires both classes',()=>{
  const row=features(signal,[bookFrom(raw,win,cash,46800,start)],q,start);
  const training=Array.from({length:100},(_,i)=>({...row,win:Number(i<78)}));
  assert.equal(predict(row,training.slice(0,99)),null);
  assert.equal(predict(row,training.map(r=>({...r,win:1}))),null);
  const p=predict(row,training);
  assert(p>row.mid&&p<1);
  assert.equal(p,predict(row,training));
});

test('comparison reserves unsettled risk, applies UTC gross guard and excludes warmup',()=>{
  const rows=Array.from({length:8},(_,i)=>({
    prediction:i===0?null:.75,mid:.6,base:.60,worst:.65,at:start+i*900000,
    settledAt:i===1?null:start+(i+1)*900000,win:i===1?null:0
  }));
  rows.push({...rows[2],at:start+86400000,settledAt:start+86400000+900000});
  const report=compare(rows,5);
  assert.equal(report.marketAware.blocked,2);
  assert.equal(report.marketAware.pending,1);
  assert.equal(report.marketAware.pnlUSD,-5);
  assert.equal(report.spotter.count,0);
  assert.equal(report.scored,7);
  assert.equal(report.brier.marketAware,.75**2);
});

test('only earlier finalized World windows train the frozen forecast across restarts',async t=>{
  const f=fixture(t);
  const records=new Map();
  let time=start;
  f.options.clock=()=>time;
  f.options.fetchMarket=async ticker=>{
    const entry=records.get(ticker);
    if(time<entry.closeTime*1000)return entry;
    const up=(entry.openTime/900-win)%4===0;
    return {...entry,status:'finalized',result:up?'yes':'no',yesRedemptionValue:up?10000:0};
  };
  f.options.fetchQuote=async()=>({...q,deadline:time+10000});
  const c=f.startCollector();
  for(let i=0;i<=100;i++){
    const ticker=tickerFor(win+i);
    const openTime=start/1000+i*900;
    records.set(ticker,{...raw,ticker,openTime,closeTime:openTime+900});
    time=openTime*1000+120000;
    for(let j=0;j<=12;j++){
      await c.tick();
      time+=1000;
    }
  }
  const {samples}=c.exportData();
  assert.equal(samples.length,101);
  assert(samples.slice(1).every(row=>row.prediction===null));
  const last=samples[0];
  assert.equal(last.trainingCount,100);
  assert(last.prediction>0&&last.prediction<1);
  assert.equal(last.win,null);
  assert.equal(c.info().comparison.scored,0);
  const next=f.startCollector();
  time=start+101*900000+10000;
  await next.tick();
  assert.equal(next.info().latest.prediction,last.prediction);
  assert.equal(next.info().latest.win,0);
  assert.equal(next.info().comparison.scored,1);
});

test('bot adapter requests one dollar without a wallet or transaction, even with signer configured',async t=>{
  const root=mkdtempSync(join(tmpdir(),'shadow-adapter-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  for(const name of ['quant-core.cjs','world-shadow.mjs','market-aware.mjs']){
    copyFileSync(new URL(name,import.meta.url),join(root,name));
  }
  let src=readFileSync(new URL('bot.mjs',import.meta.url),'utf8');
  src=src.slice(0,src.lastIndexOf("process.on('SIGTERM'")).replace('loadDotEnv();','').replaceAll('process.env','env');
  src=src.replace('server.listen(CONFIG.port,', "server.listen(0,'127.0.0.1',");
  const env={DATA_DIR:root,WORLD_SHADOW_5A:'true',DFLOW_API_KEY:'test-only',BOT_API_TOKEN:'fixture-token'};
  writeFileSync(join(root,'fixture.mjs'),'const env='+JSON.stringify(env)+';\n'+src+`
    const seen=[];
    fetchWorldWalletBalances=async()=>({});
    mintPair=async()=>[6,6];
    fetchJson=async(url,opts)=>{
      seen.push({url:String(url),headers:opts.headers});
      return {inputMint:CONFIG.worldCashMint,outputMint:'no',inAmount:'1000000',outAmount:'1600000',
        minOutAmount:'1552000',slippageBps:300,isNativePredictionMarketOutput:true};
    };
    worldKeypair={pubKeyBase58:'unused'};
    async function run(){
      await startShadow();
      for(const timer of timers)clearInterval(timer);
      const info=shadow.info();
      startHttpServer();
      await new Promise(resolve=>server.once('listening',resolve));
      const base='http://127.0.0.1:'+server.address().port+'/api/world/';
      let unauth,authorized,status;
      try {
        unauth=(await fetch(base+'shadow')).status;
        const headers={'x-bot-token':'fixture-token'};
        authorized=await (await fetch(base+'shadow',{headers})).json();
        status=await (await fetch(base+'status',{headers})).json();
      } finally {
        server.close();
        shadow.close();
      }
      const result=await fetchDflowOrder({inputMint:CONFIG.worldCashMint,outputMint:'no',amountBaseUnits:MICRO,
        quoteOnly:true,slippageBps:300});
      return {info,result,seen,unauth,authorized,status};
    }
    export {run};
  `);
  const {run}=await import(pathToFileURL(join(root,'fixture.mjs')));
  const {info,result,seen,unauth,authorized,status}=await run();
  assert.equal(unauth,401);
  assert.equal(authorized.ok,true);
  assert.equal(status.shadow5a.phase,info.phase);
  assert.equal(status.autoTrade,false);
  assert(!JSON.stringify(authorized).includes('test-only'));
  assert.equal(info.sampleCount,0);
  assert.equal(seen.length,1);
  const url=new URL(seen[0].url);
  assert.equal(url.origin,'https://quote-api.dflow.net');
  assert.equal(url.searchParams.has('userPublicKey'),false);
  assert.equal(url.searchParams.get('amount'),'1000000');
  assert.equal(seen[0].headers['x-api-key'],'test-only');
  assert(result.withinCap);
});
