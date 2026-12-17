import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {model,signals} from './run.mjs';
import {loadBook} from '../../books/archive.mjs';
import {WEEK} from '../../books/ledger.mjs';
import {account} from '../hourbridge/ledger.mjs';
import {limitOrder} from '../printstudy/benchmark.mjs';
const start=1797235200,end=1797465600,origin=end-3*86400;
const labels=JSON.parse(readFileSync('research/data/sol15-all-outcomes.json'));
const hashes={};
function prices(sym){
 const a=[];
 for(const day of [14,15,16]){
  const name=sym+'USDT-1s-2026-12-'+day+'.zip',file='research/data/solrelative/'+name;
  const hash=createHash('sha256').update(readFileSync(file)).digest('hex');
  assert.equal(hash,readFileSync(file+'.CHECKSUM','utf8').split(/\s+/)[0]);
  hashes[name]=hash;
  const csv=execFileSync('unzip',['-p',file],{encoding:'utf8',maxBuffer:32000000});
  for(const line of csv.trim().split('\n')){
   const row=line.split(',');
   assert.equal(+row[0],(origin+a.length)*1e6);
   assert.equal(+row[6],+row[0]+999999);
   assert(+row[4]>0);a.push(+row[4]);
  }
 }
 assert.equal(a.length,end-origin);
 return t=>a[t-origin];
}
const btc=prices('BTC'),sol=prices('SOL');
const groups={};
let count=0;
for(let t=start;t<end;t+=900){
 const label=labels[t];
 assert(label&&label.open>0&&label.close>0&&label.up===(label.close>=label.open));
 const b=loadBook('WXSOL15M',t,30,580),book=j=>b[j-30];
 count+=Number(b.some(Boolean));
 const f=model(t,btc,sol);
 for(const [name,s,i,d] of [['residual',180,0,1],['path',420,3,-1]])for(const shift of [0,1,2]){
  const list=groups[[name,shift]]??=[];
  const j=s+shift,dir=signals(book,j,f(s))?.[i];
  if(!dir)continue;
  const side=dir*d>0?'yes':'no',o=limitOrder(t,j,name,side,book(j),book(j+5),0);
  if(o)list.push({...o,...label,series:'WXSOL15M',get:k=>book(k)?.[side]});
 }
}
const results={start,end,count,hashes,tests:{}};
for(const [k,list] of Object.entries(groups)){
 // Account requires whole weeks. All orders are confined to the stated 64 hours.
 function test(opts){
  const {net,trades,wins,drawdown,rejected}=account(list,start,start+WEEK,opts);
  return {net,trades,wins,drawdown,rejected};
 }
 const base=test({}),slow=test({delay:5}),extra=test({extra:.01}),cap=test({cap:true});
 const trace=list.map(o=>({t:o.t,side:o.side,limit:o.limit,trigger:o.trigger.ask,
  ask:o.get(o.s+5)?.ask??null,quantity:o.get(o.s+5)?.askQty??null,
  filled:account([o],start,start+WEEK).trades===1,up:o.up}));
 results.tests[k]={attempts:list.length,base,slow,extra,cap,trace};
 console.log(k,list.length,base.trades,base.wins,base.net,slow.net,extra.net,cap.net);
}
console.log('markets with synced books',count);
writeFileSync(new URL('./extension.json',import.meta.url),JSON.stringify(results,null,2)+'\n');
