import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createQuoteRecorder,tickerAt,minutesOf,PRIMARY} from './world-quotes.mjs';

const T0=Date.UTC(2026,11,16,1,0,30);
const file=()=>path.join(mkdtempSync(path.join(tmpdir(),'quotes-')),'q.sqlite');
const market=(ticker,o={})=>({ticker,status:'active',result:'',yesBid:.42,yesAsk:.43,noBid:.57,noAsk:.58,
  metadata:{open_price:4431985741885242,close_price:null},...o});

test('tickers follow World window naming for 5, 15 and 60 minutes',()=>{
  assert.equal(tickerAt('WXBTC15M',T0).ticker,'WXBTC15M-26DEC160100-15');
  assert.equal(tickerAt('WXNVDA5M',T0+4*60000).ticker,'WXNVDA5M-26DEC160100-5');
  assert.equal(tickerAt('WXETH60M',T0+40*60000).ticker,'WXETH60M-26DEC160100-60');
  assert.equal(tickerAt('WXBTC5M',T0).close-tickerAt('WXBTC5M',T0).open,300000);
  assert.equal(minutesOf('WXSWIFT'),null);
});

test('records changes and heartbeats only, then settles and exports',async()=>{
  let now=T0;const calls=[];let book=market;
  const r=createQuoteRecorder({file:file(),clock:()=>now,series:['WXBTC15M','WXBTC5M'],
    fetchMarket:async t=>{calls.push(t);return book(t);}});
  assert.equal(await r.sample(PRIMARY),true);
  now+=5000;await r.sample(PRIMARY);                       // unchanged: skipped
  now+=5000;book=t=>market(t,{yesAsk:.45});await r.sample(PRIMARY);  // changed: stored
  now+=61000;await r.sample(PRIMARY);                      // heartbeat after 60 s: stored
  let e=r.exportRows({series:PRIMARY});
  assert.equal(e.quotes.length,3);
  assert.equal(e.markets[0].strike,44319.85741885242);
  assert.equal(e.markets[0].result,null);
  // Settles only after close + 2 minutes, from the finalized market page.
  now=tickerAt(PRIMARY,T0).close+130000;
  book=t=>market(t,{status:'finalized',result:'yes',metadata:{open_price:1,close_price:4432000000000000}});
  assert.equal(await r.settle(),1);
  e=r.exportRows({series:PRIMARY});
  assert.equal(e.markets[0].result,'yes');assert.equal(e.markets[0].settle,44320);
  assert.ok(calls.every(t=>/^WX[A-Z0-9]+-\d{2}[A-Z]{3}\d{6}-\d+$/.test(t)),'only market pages are requested');
  const rep=r.report();
  assert.equal(rep.series.find(s=>s.series===PRIMARY).settled,1);
  r.close();
});

test('rejects wrong, inactive or malformed books and survives fetch errors',async()=>{
  let now=T0;let book=market;
  const r=createQuoteRecorder({file:file(),clock:()=>now,series:[PRIMARY],fetchMarket:async t=>book(t)});
  book=()=>market('WXBTC15M-26DEC160045-15');assert.equal(await r.sample(PRIMARY),false);
  book=t=>market(t,{status:'finalized',result:'no'});assert.equal(await r.sample(PRIMARY),false);
  book=t=>market(t,{yesBid:'x',yesAsk:2});assert.equal(await r.sample(PRIMARY),false);
  book=()=>{throw Error('down');};assert.equal(await r.sample(PRIMARY),false);
  assert.equal(r.exportRows().quotes.length,0);
  assert.equal(r.report().series[0].errors,1);
  r.close();
});

test('schedule: primary every 5th call, others in turn, one request per call',async()=>{
  const calls=[];
  const r=createQuoteRecorder({file:file(),clock:()=>T0,series:[PRIMARY,'WXBTC5M','WXETH5M'],
    fetchMarket:async t=>{calls.push(t.split('-')[0]);return null;}});
  for(let i=0;i<10;i++)await r.tick();
  assert.equal(calls.length,10);
  assert.deepEqual(calls.filter(s=>s===PRIMARY).length,2);
  assert.ok(calls.includes('WXBTC5M')&&calls.includes('WXETH5M'));
  r.close();
});
