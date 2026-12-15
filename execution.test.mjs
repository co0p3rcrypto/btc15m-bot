// node --test execution.test.mjs. Copy the source into an isolated directory,
// remove its boot hook and substitute only external I/O. Never load real .env files.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
const root = fs.mkdtempSync(path.join(os.tmpdir(),'spotter-execution-'));
const source = name => fs.readFileSync(new URL(name,import.meta.url),'utf8');
const bot=source('bot.mjs');
const end=bot.lastIndexOf("process.on('SIGTERM'");
assert(end>0 && !bot.slice(0,end).includes('main().catch('));
fs.writeFileSync(path.join(root,'quant-core.cjs'),source('quant-core.cjs'));
fs.writeFileSync(path.join(root,'p5b-score.mjs'),source('p5b-score.mjs'));
const harness=bot.slice(0,end).replace('loadDotEnv();','').replaceAll('process.env','env');
const env={DATA_DIR:root,MAX_SHARE_CENTS:'99',WORLD_MAX_DAILY_LOSS_USD:'500',WORLD_SOL_USD_CEILING:'200'};
fs.writeFileSync(path.join(root,'fixture.mjs'), 'const env='+JSON.stringify(env)+';const fetch=async()=>{throw Error("No network")};\n'+harness+`
const alerts=[];
notifyPhone=async ({title})=>alerts.push(title);
fetchWorldWalletBalances=async()=>({});
function mock(rpc,http,send){solanaRpcCall=rpc;fetchJson=http;sendSolanaTransaction=send}
function close(){ledger.close()}
function setKey(key){worldKeypair=key}
export {CONFIG,state,alerts,close,openLedger,exposure,reserve,handleImport,resetWinLoss,quoteBounds,
readOrder,executeWorldTrade,worldByWin,worldTradeWindows,parseSolanaKeypair,base58Encode,base58Decode,
mock,reconcileLedger,riskStatus,setKey,le64,loadPolicy,env,decodeRoute,guardWindow};
`);
const api=await import(pathToFileURL(path.join(root,'fixture.mjs')));
const {CONFIG,state,quoteBounds,base58Encode:enc,base58Decode:dec}=api;
const key=api.parseSolanaKeypair(JSON.stringify(Array(32).fill(7)));
const wallet=key.pubKeyBase58;
const [input,output,market,program,sourceKey,destination,noMint,hash,order]=Array.from({length:9},(_,i)=>enc(Buffer.alloc(32,i+1)));
const token='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
CONFIG.worldCashMint=input;
const realNow=Date.now;
let now=Date.UTC(2026,11,14,12,1);
Date.now=()=>now;
const sample={inputMint:input,outputMint:output,inAmount:'1000000',outAmount:'2000000',minOutAmount:'1940000',slippageBps:300};
const bounds=(changes={},amount=1000000)=>quoteBounds({...sample,...changes},input,output,amount,6,300);
const policy={program,marketProgram:program,maxLamports:5000,
  marketLayout:{prefix:'fa12abcd12345678',yes:8,no:40,cash:72,closeSeconds:104,result:112,yesFinal:1,noFinal:2},data:'aabbccdd11223344{in}{min}',
  accounts:['wallet','source','destination','market','input','output'].map((key,i)=>({key,writable:i<4}))};
api.env.WORLD_ROUTE_POLICY=JSON.stringify(policy);
api.loadPolicy(); api.setKey(key); api.openLedger();
let height=90,secondary=null,sent=0,checks=0,mode='ok',status=null,receipt=null,history=[],escrow=false;
function fixture() {
  now=Math.floor(now/900000)*900000+128000;
  const winId=Math.floor(now/900000), closeMs=(winId+1)*900000;
  const m={winId,closeMs,closeTime:closeMs,status:'active',ticker:'WXBTC15M-TEST',settlementMint:input,
    yesMint:output,noMint,marketLedger:market,updatedMs:now};
  api.worldByWin.set(winId,m);state.currentWindowId=winId;
  const call=state.activeWindowCall={grade:'A',direction:'LONG',windowId:winId};
  const keys=[wallet,sourceKey,destination,market,...(escrow?[order]:[]),input,output,program];
  const data=Buffer.from('aabbccdd11223344'+api.le64(1000000)+api.le64(1940000),'hex');
  const transaction=Buffer.concat([Buffer.from([1]),Buffer.alloc(64),Buffer.from([128,1,0,3,keys.length]),
    ...keys.map(dec),Buffer.alloc(32,winId%255),Buffer.from([1,keys.length-1,keys.length-1,...keys.slice(0,-1).map((_,i)=>i),data.length]),data,Buffer.from([0])]).toString('base64');
  const tok=(mint,amount)=>({owner:token,data:{parsed:{type:'account',info:{mint,owner:wallet,state:'initialized',tokenAmount:{amount:String(amount),decimals:6}}}}});
  const mint={owner:token,data:{parsed:{type:'mint',info:{isInitialized:true,decimals:6}}}};
  const marketBytes=Buffer.concat([Buffer.from(policy.marketLayout.prefix,'hex'),dec(output),dec(noMint),dec(input),
    Buffer.from(api.le64(closeMs/1000),'hex'),Buffer.from([0])]);
  const ledgerAccount=()=>({owner:program,data:[marketBytes.toString('base64'),'base64']});
  const rpc=async (name,args)=>{
    switch(name){
      case 'getMultipleAccounts':return {value:args[0].length===1?[ledgerAccount()]:args[0].length===2?[mint,mint]:
        [tok(input,3000000),tok(output,0),ledgerAccount(),{executable:true},...(escrow?[null]:[])]};
      case 'getFeeForMessage':return {value:5000};
      case 'simulateTransaction':return {value:{err:null,accounts:[tok(input,2000000),tok(output,escrow?0:2000000),{owner:program}],preBalances:[100000],postBalances:[95000]}};
      case 'getBlockHeight':return height;
      case 'isBlockhashValid':return {value:true};
      case 'getSignatureStatuses':checks++;assert(args[1].searchTransactionHistory);return {value:[status]};
      case 'getTransaction':return args[0]==='fulfill'?secondary:receipt;
      case 'getSignaturesForAddress':return history;
      default:throw Error(name);
    }
  };
  api.mock(rpc,async url=>{
    if(String(url).includes('/order?'))return {...sample,transaction,lastValidBlockHeight:100};
    if(String(url).includes('/SOL-USD/'))return {price:100,time:new Date(now).toISOString()};
    return {markets:[m]};
  },async signed=>{
    sent++;
    const sig=enc(Buffer.from(signed,'base64').subarray(1,65));
    assert.equal(api.readOrder(winId).txSig,sig);
    assert.equal(api.readOrder(winId).reserved,1001000);
    if(mode==='timeout')throw Error('timeout');
    return sig;
  });
  function makeReceipt(sig,err=null,before=[3000000,0],after=[2000000,2000000],slot=42) {
    const tokens=a=>a.map((n,i)=>({accountIndex:i+1,owner:wallet,mint:i?output:input,uiTokenAmount:{amount:String(n),decimals:6}}));
    return {slot,transaction:{signatures:[sig],message:{accountKeys:keys.slice(),instructions:[{programIdIndex:keys.length-1,accounts:keys.map((_,i)=>i)}]}},
      meta:{err,fee:5000,preBalances:[100000],postBalances:[95000],preTokenBalances:tokens(before),postTokenBalances:tokens(after)}};
  }
  return {call,m,transaction,makeReceipt,marketBytes};
}
test.after(()=>{Date.now=realNow;api.close();fs.rmSync(root,{recursive:true,force:true})});
test('complete module and bot parse',()=>{
  const html=source('legacy.html');
  const script=html.split('<script type="module">')[1].split('</script>')[0];
  assert(script.includes('/*__QC_S__*/')&&script.includes('/*__QC_E__*/'));
  for(const code of [bot,script])execFileSync(process.execPath,['--check','--input-type=module'],{input:code});
});
test('missing, zero, mismatched or conflicting amounts fail closed',()=>{
  for(const patch of [{outAmount:undefined},{outAmount:0},{inAmount:null},{inAmount:999999},
    {outAmount:1.2},{minOutAmount:0},{minOutAmount:2000001},{minOutAmount:1900000},
    {otherAmountThreshold:1940001},{outputMint:input},{outputDecimals:9},{slippageBps:301}])
    assert.throws(()=>bounds(patch));
});
test('integer cap includes exactly 70 cents but rejects 70.04 worst case',()=>{
  assert.equal(CONFIG.maxShareCents,70);assert.equal(CONFIG.worldMaxDailyLossUsd,5);
  const price=n=>bounds({inAmount:n,outAmount:1020000,minOutAmount:1000000},n);
  assert.equal(price(700000).withinCap,true);
  assert(price(700400).impliedCents<70);
  assert.equal(price(700400).worstCents,70.04);assert.equal(price(700400).withinCap,false);
});
test('wrong program, instruction bytes, market, deadline and late entry are rejected',()=>{
  const {transaction,m,call}=fixture(), q={...bounds(),transaction,deadline:now+10000};
  assert.throws(()=>api.decodeRoute(q,m,wallet,{...policy,program:input}));
  assert.throws(()=>api.decodeRoute({...q,minimum:'1900000'},m,wallet,policy));
  assert.throws(()=>api.decodeRoute(q,{...m,marketLedger:noMint},wallet,policy));
  assert.throws(()=>api.guardWindow(call,m,{...q,deadline:now}));
  const late=m.closeMs-299999;m.updatedMs=late;
  assert.throws(()=>api.guardWindow(call,m,{...q,deadline:m.closeMs},late),/Too late/);
});
function observation(call) {
  const t=now;
  return {tier:'executable_quote',profile:'turbo',status:'observed',checkpoint:2,started:t,
    heldSince:t-8000,holdMs:8000,windowStart:call.windowId*900000,close:(call.windowId+1)*900000,
    ticker:'WXBTC15M-TEST',identity:{cash:input,yesMint:output,noMint,ledger:market},
    observedAt:t,side:'UP',spotterProbability:.6,btcNow:{value:101,at:t},btc60Ago:{value:100,at:t-60000},
    worldMid:{value:.5,at:t},worldMid60Ago:{value:.5,at:t-60000},
    quote:{status:'ok',quotedAt:t,deadline:t+10000,inAmount:1,outAmount:2,impliedCents:49,worstCents:50}};
}
const execute=call=>api.executeWorldTrade(call,observation(call));
test('dry-run default never sends',async()=>{
  assert.equal(CONFIG.worldAutoTrade,false);
  const {call}=fixture(), o=observation(call);
  assert.equal((await api.executeWorldTrade(call)).reason,'missing-5b-signal');
  for(const quote of [{status:'no_route'},{...o.quote,deadline:now},{...o.quote,outAmount:1,worstCents:100}]){
    assert.equal((await api.executeWorldTrade(call,{...o,quote})).ok,false);
    assert.equal(api.worldTradeWindows.has(call.windowId),false);
  }
  assert.match((await api.executeWorldTrade(call,{...o,spotterProbability:.51,btcNow:{value:99,at:now}})).reason,/edge_below_3pp,lag_failed/);
  assert.equal((await execute(call)).reason,'already-traded-window');
  now+=900000;
  assert.equal((await execute(fixture().call)).dryRun,true);
  assert.equal(sent,0);
});
test('live flag alone cannot authorize a route or spend past the fee cap',async()=>{
  now+=900000;CONFIG.worldAutoTrade=true;
  delete api.env.WORLD_ROUTE_POLICY;api.loadPolicy();
  assert.equal(api.riskStatus().autoTrade,false);
  assert.match((await execute(fixture().call)).reason,/WORLD_ROUTE_POLICY/);
  now+=900000;
  api.env.WORLD_ROUTE_POLICY=JSON.stringify({...policy,maxLamports:4999});api.loadPolicy();
  assert.match((await execute(fixture().call)).reason,/SOL spend/);
  assert.equal(sent,0);
  api.env.WORLD_ROUTE_POLICY=JSON.stringify(policy);api.loadPolicy();
});
test('timeout queries signature, survives restart, failed tx only charges fee',async()=>{
  now+=900000;CONFIG.worldAutoTrade=true;mode='timeout';
  const {call,makeReceipt}=fixture();
  const result=await execute(call);
  assert.equal(result.status,'unresolved',result.reason);
  assert.equal(checks,1);assert.equal(sent,1);
  assert(!call.worldTraded);assert.equal(api.alerts.length,0);
  api.close();api.openLedger();api.worldTradeWindows.clear();
  assert.equal((await execute(call)).reason,'already-traded-window');
  assert.equal(sent,1);
  const err={InstructionError:[0,'Failed']};
  status={confirmationStatus:'finalized',slot:42,err}; receipt=makeReceipt(result.txSig,err);
  await api.reconcileLedger();assert.equal(api.readOrder(call.windowId).status,'failed');
  assert.equal(api.exposure().lost,1000);assert.equal(api.exposure().held,0);
  assert(!call.worldTraded);assert.equal(api.alerts.length,0);
});
test('submitted is not filled, finalized token deltas confirm once, payout reconciles',async()=>{
  now+=900000;mode='ok';status=null;
  const {call,makeReceipt,m}=fixture(), result=await execute(call);
  assert.equal(result.status,'submitted',result.reason);
  status={confirmationStatus:'confirmed',err:null,slot:42};
  await api.reconcileLedger();assert(!call.worldTraded);assert.equal(api.alerts.length,0);
  status.confirmationStatus='finalized';receipt=makeReceipt(result.txSig,null,[3000000,0],[2000000,0]);
  await api.reconcileLedger();assert(!call.worldTraded);assert.equal(api.alerts.length,0);
  receipt=makeReceipt(result.txSig);await api.reconcileLedger();await api.reconcileLedger();
  assert.equal(call.worldTraded,true);assert.equal(api.alerts.length,1);
  assert.equal(api.exposure().held,1001000);
  now=m.closeMs+5000;
  history=[{signature:'redeem',slot:50,blockTime:now/1000}];
  receipt=makeReceipt('redeem',null,[2000000,2000000],[4000000,0],50);
  receipt.transaction.message.accountKeys[0]=noMint;
  await api.reconcileLedger();
  assert.equal(api.exposure().held,0);assert.equal(api.readOrder(call.windowId).payout,2000000);
  assert.equal(api.exposure().lost,1000);
});
test('escrow requires a separate linked outcome receipt and final losing market settles at zero',async()=>{
  now+=900000;escrow=true;mode='ok';history=[];status=null;
  const accounts=policy.accounts.slice();
  accounts.splice(4,0,{key:'order',writable:true});
  api.env.WORLD_ROUTE_POLICY=JSON.stringify({...policy,accounts});api.loadPolicy();
  const {call,makeReceipt,m,marketBytes}=fixture(), result=await execute(call);
  assert.equal(result.status,'submitted',result.reason);
  status={confirmationStatus:'finalized',slot:42,err:null};
  receipt=makeReceipt(result.txSig,null,[3000000,0],[2000000,0]);
  const starting=api.alerts.length;
  await api.reconcileLedger();
  assert.equal(api.readOrder(call.windowId).status,'unresolved');
  assert(!call.worldTraded);
  history=[{signature:'fulfill',slot:51,blockTime:now/1000}];
  secondary=makeReceipt('fulfill',null,[2000000,0],[2000000,2000000],51);
  secondary.transaction.message.accountKeys[0]=noMint;
  await api.reconcileLedger();
  assert.equal(api.readOrder(call.windowId).fillSig,'fulfill');
  assert.equal(api.alerts.length,starting+1);
  now=m.closeMs+2000;marketBytes[112]=2;
  await api.reconcileLedger();
  assert.equal(api.readOrder(call.windowId).payout,0);
  assert.equal(api.exposure().held,0);assert.equal(api.exposure().lost,1002000);
  secondary=null;escrow=false;api.env.WORLD_ROUTE_POLICY=JSON.stringify(policy);api.loadPolicy();
});
test('unknown after expiry stays reserved and is never resent',async()=>{
  now+=900000;status=null;history=[];mode='ok';height=90;
  const {call,makeReceipt}=fixture(), result=await execute(call);
  assert.equal(result.status,'submitted',result.reason);
  const n=sent;height=101;
  await api.reconcileLedger();
  assert.equal(api.readOrder(call.windowId).status,'expired');
  assert.equal(api.exposure().held,1001000);
  await execute(call);assert.equal(sent,n);
  status={confirmationStatus:'finalized',slot:42,err:{failed:true}};
  receipt=makeReceipt(result.txSig,status.err);
  await api.reconcileLedger();assert.equal(api.exposure().held,0);
});
test('settled losses, reservations and proposed fees count together',()=>{
  const {lost}=api.exposure();
  assert(lost>0);
  const intent={winId:110,txSig:'prior',ts:now,reserved:5000000-lost-1000000,status:'intent',deadline:now+1};
  api.reserve(intent);
  assert.equal(api.exposure().available,1000000);
  assert.throws(()=>api.reserve({...intent,winId:109,txSig:'fees',reserved:1000001}),/daily-loss-limit/);
});
test('provably unsent intents expire without a broadcast',async()=>{
  now+=10; const previous=sent;
  await api.reconcileLedger();
  assert.equal(api.readOrder(110).status,'expired');
  assert.equal(sent,previous);assert.equal(api.exposure().held,0);
});
test('$5 reservation survives reset, import, UTC midnight and reopen, blocks even one extra microdollar',async()=>{
  now+=86400000;
  const intent={winId:111,txSig:'held',ts:now,reserved:5000000,status:'intent'};
  api.reserve(intent);
  await api.resetWinLoss('test');await api.handleImport({windowHistory:[],orders:[],dailyLossUsd:0});
  now+=86400000;api.close();api.openLedger();
  assert.equal(api.exposure().held,5000000);assert.equal(api.exposure().available,0);
  assert.throws(()=>api.reserve({...intent,winId:112,txSig:'extra',reserved:1}),/daily-loss-limit/);
  assert.equal(api.riskStatus().openReservationsUsd,5);
});
