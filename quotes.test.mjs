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

test('hourly payout floor: lower hourly strike buys 60m YES + 15m NO, costs include fees',async()=>{
  const {floorCheck,legCost}=await import('./world-quotes.mjs');
  const m=(ticker,open,o)=>({ticker,status:'active',result:'',metadata:{open_price:open*1e11},yesAsk:.5,noAsk:.5,...o});
  const f=floorCheck(m('H',100,{yesAsk:.30}),m('Q',101,{noAsk:.40}),'H','Q');
  assert.equal(f.side,'yes');assert.equal(f.gross,.7);
  assert.ok(Math.abs(f.total-(legCost(.30)+legCost(.40)))<1e-12&&f.total<1);
  const g=floorCheck(m('H',102,{noAsk:.25}),m('Q',101,{yesAsk:.45}),'H','Q');
  assert.equal(g.side,'no');assert.equal(g.gross,.7);
  assert.equal(floorCheck(m('H',101),m('Q',101),'H','Q'),null);
  assert.equal(floorCheck(m('H',100,{status:'finalized'}),m('Q',101),'H','Q'),null);
  assert.equal(floorCheck(m('X',100),m('Q',101),'H','Q'),null);
});

test('floor watcher runs only in its windows (minutes 45-55, 55-60) and logs sub-$1 seconds',async()=>{
  const hour=Date.UTC(2026,11,16,3);let now=hour+2700000+60000;
  const book=t=>t.startsWith('WXBTC60M')?{ticker:t,status:'active',result:'',metadata:{open_price:100e11},yesAsk:.3,noAsk:.71}
    :{ticker:t,status:'active',result:'',metadata:{open_price:101e11},yesAsk:.61,noAsk:.4};
  const r=createQuoteRecorder({file:file(),clock:()=>now,series:[PRIMARY],fetchMarket:async t=>book(t)});
  assert.ok((await r.floorTick()).total<1);
  now=hour+600000;assert.equal(await r.floorTick(),null);
  now=hour+3590000;assert.equal(await r.floorTick(),null);
  const f=r.report().floors;assert.equal(f.all.seconds,1);assert.equal(f.all.hours,1);assert.equal(f.recent[0].s,60);
  r.close();
});

test('floor watcher rotates BTC with ETH, SOL, XRP and HYPE at the BTC-only request rate',async()=>{
  const hour=Date.UTC(2026,11,16,3);let now=hour+2700000+60000;const calls=[];
  const book=t=>{const sixty=/60M-/.test(t);return t.startsWith('WXETH')?
    {ticker:t,status:'active',result:'',metadata:{open_price:(sixty?100:101)*1e11},yesAsk:sixty?.3:.6,noAsk:sixty?.71:.4}:
    {ticker:t,status:'active',result:'',metadata:{open_price:(sixty?100:101)*1e11},yesAsk:sixty?.6:.6,noAsk:sixty?.41:.5}};
  const r=createQuoteRecorder({file:file(),clock:()=>now,series:[PRIMARY],fetchMarket:async t=>{calls.push(t.split('-')[0]);return book(t);}});
  const coins=[];for(let i=0;i<8;i++){const f=await r.floorTick();coins.push(f.coin);now+=1000;}
  assert.deepEqual(coins,['BTC','ETH','BTC','SOL','BTC','XRP','BTC','HYPE']);
  assert.equal(calls.length,16);
  const f=r.report().floors;
  assert.equal(f.all.hours,1);assert.equal(f.recent[0].coin,'ETH');assert.deepEqual(f.coins.map(c=>c.coin),['ETH']);assert.equal(f.coins[0].pair,'15m');
  r.close();
});

test('floor table from before the coin column migrates and reads as BTC',async()=>{
  const {DatabaseSync}=await import('node:sqlite');const path=file();
  const old=new DatabaseSync(path);
  old.exec('CREATE TABLE floors(at INTEGER,hour INTEGER,s INTEGER,side TEXT,a1 REAL,a2 REAL,gross REAL,total REAL)');
  old.prepare('INSERT INTO floors VALUES(?,?,?,?,?,?,?,?)').run(1,0,60,'yes',.3,.4,.7,.79);old.close();
  const r=createQuoteRecorder({file:path,series:[PRIMARY],fetchMarket:async()=>null});
  const f=r.report().floors;assert.equal(f.recent[0].coin,'BTC');assert.equal(f.coins[0].coin,'BTC');
  r.close();
});

test('hour-end floor rotates BTC with the alt 60m + final 5m pairs in minutes 55-60',async()=>{
  const hour=Date.UTC(2026,11,16,3);let now=hour+3300000+10000;const calls=[];
  const book=t=>/^WX[A-Z]+60M/.test(t)?{ticker:t,status:'active',result:'',metadata:{open_price:100e11},yesAsk:.3,noAsk:.71}
    :{ticker:t,status:'active',result:'',metadata:{open_price:101e11},yesAsk:.61,noAsk:.4};
  const r=createQuoteRecorder({file:file(),clock:()=>now,series:[PRIMARY],fetchMarket:async t=>{calls.push(t.split('-')[0]);return book(t);}});
  const coins=[];
  for(let i=0;i<8;i++){const f=await r.floorTick();assert.equal(f.pair,'5m');coins.push(f.coin);now+=1000;}
  assert.deepEqual(coins,['BTC','ETH','BTC','SOL','BTC','XRP','BTC','HYPE']);
  assert.ok(calls.includes('WXETH5M')&&calls.includes('WXHYPE60M'));
  assert.equal(calls.length,16);
  now=hour+3300000+281000;assert.equal(await r.floorTick(),null);
  now=hour+3300000+5000;assert.equal(await r.floorTick(),null);
  const f=r.report().floors;assert.equal(f.recent.at(-1).pair,'5m');assert.equal(f.recent.at(-1).s,10);assert.equal(f.all.hours,5);
  r.close();
});

test('floor legs are quoted once per hour, priced per share, and stay off without a quoter',async()=>{
  const hour=Date.UTC(2026,11,16,3);let now=hour+2700000+30000;const asked=[];
  const book=t=>/^WX[A-Z]+60M/.test(t)?{ticker:t,status:'active',result:'',metadata:{feed_id_hex:'same',open_price:100e11},yesAsk:.3,noAsk:.71,accounts:{C:{yesMint:'Y60',noMint:'N60'}}}
    :{ticker:t,status:'active',result:'',metadata:{feed_id_hex:'same',open_price:101e11},yesAsk:.61,noAsk:.4,accounts:{C:{yesMint:'Y15',noMint:'N15'}}};
  const quoteLeg=async({market,side,amountBaseUnits})=>{asked.push(market.accounts.C[side+'Mint']);
    return side==='yes'?{debit:amountBaseUnits,quoted:'1342428',minimum:'1300000',decimals:6}:{debit:amountBaseUnits,quoted:'1358152380',minimum:'1310000000',decimals:9};};
  const r=createQuoteRecorder({file:file(),clock:()=>now,series:[PRIMARY],fetchMarket:async t=>book(t),quoteLeg});
  await r.floorTick();now+=2000;await r.floorTick();now+=1000;await r.floorTick();
  assert.deepEqual(asked.slice(0,2),['Y60','N15']);
  const q=r.report().floors.quotes;assert.equal(q.enabled,true);assert.equal(q.n,2); // BTC and ETH, once each
  const btc=q.recent.find(x=>x.coin==='BTC');assert.ok(Math.abs(btc.p1-.32)<1e-6);assert.ok(Math.abs(btc.p2-.42)<1e-6);
  assert.equal(q.covered,2);assert.equal(q.measured,2);assert.equal(btc.minNetMicro,280000);
  assert.ok(Math.abs(btc.total-.74)<1e-6);assert.equal(btc.status,'ok');
  r.close();
  const off=createQuoteRecorder({file:file(),clock:()=>now,series:[PRIMARY],fetchMarket:async t=>book(t)});
  await off.floorTick();assert.equal(off.report().floors.quotes.enabled,false);assert.equal(off.report().floors.quotes.n,0);off.close();
});

test('equal CASH inputs require the smaller minimum payout to cover both legs',async()=>{
  const {minimumPairNet}=await import('./world-quotes.mjs');
  const leg=(minOutAmount,outputDecimals=6)=>({inAmount:'1000000',outAmount:minOutAmount,minOutAmount,outputDecimals});
  assert.equal(minimumPairNet([leg('3333333'),leg('1666666')]),-353334);
  assert.equal(minimumPairNet([leg('2300000'),leg('2100000999',9)]),80000);
  assert.equal(minimumPairNet([leg('2020000'),leg('2100000')]),0);
  assert.equal(minimumPairNet([leg('2100000'),{}]),null);
  assert.equal(minimumPairNet([leg('2100000'),{...leg('2100000'),otherAmountThreshold:'1'}]),null);
});

test('split sizing fixes a dollar before repricing and rejects a mismatched debit',async()=>{
  const {splitInputs,minimumPairNet}=await import('./world-quotes.mjs');
  assert.equal(splitInputs(.1,.6),null);
  assert.equal(splitInputs(.45,.53),null);
  const inputs=splitInputs(.3,.4);
  assert.deepEqual(inputs,[429577,570423]);
  const pair=inputs.map(inAmount=>({inAmount,outputDecimals:6,minOutAmount:'1050000',outAmount:'1100000'}));
  assert.equal(minimumPairNet(pair,inputs),30000);
  pair[1].inAmount++;
  assert.equal(minimumPairNet(pair,inputs),null);
});
