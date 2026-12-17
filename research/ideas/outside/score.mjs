import {createReadStream,readFileSync,writeFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
import assert from 'node:assert/strict';
import {early} from '../printstudy/benchmark.mjs';
import {account} from '../hourbridge/ledger.mjs';
import {serialize,WEEK} from '../../books/ledger.mjs';
const root='research/data/outside/',read=name=>JSON.parse(readFileSync(root+name));
const origin=1772323200,first=Date.parse('2026-04-06T00:00:00Z')/1000,end=first+2*WEEK;
const bars=Buffer.concat(['03','04'].map(m=>readFileSync(root+'2026-'+m+'.f32')));
const prices=new Float32Array(bars.buffer,bars.byteOffset,bars.byteLength/4);
const px=t=>prices[t-origin],votes=Object.entries(read('votes.json')),windows=read('windows.json');
const gamma=JSON.parse(readFileSync('research/ideas/outside/check.json'));
assert(gamma.length>=10&&gamma.every(x=>x.min===5));
const panel=new Map(windows.map(([t])=>[t,new Array(321)]));
let conflict=0,zero=0,lines=0;
for await(const line of createInterface({input:createReadStream(root+'pairs.csv'),crlfDelay:Infinity})){
 if(line.startsWith('t,'))continue;
 const [t,s,side,ms,bid,ask,size,versions,aligned]=line.split(',');
 assert(panel.has(+t)&&Math.floor(+ms/1000)===+t+(+s)&&aligned==='true');
 const slot=panel.get(+t)[+s]??={};
 const k=side==='Up'?'yes':'no';
 assert(!(k in slot));
 lines++;
 if(+versions!==1)conflict++;
 else if(!(+size>0))zero++;
 slot[k]=+versions===1&&+size>0&&+ask>0&&+ask<1&&+bid>0&&+bid<=+ask?{ts:+t+(+s),bid:+bid,ask:+ask,askQty:+size,ms:+ms}:null;
}
function reconstruct(t,raw,age){
 const b=[];
 let y,n;
 for(let i=0;i<=320;i++){
  const v=raw[i];
  if(v&&'yes' in v)y=v.yes;
  if(v&&'no' in v)n=v.no;
  if(!y||!n||i+t-y.ts>age||i+t-n.ts>age)continue;
  // Preserve the original timestamp. The reconstructed second is the time
  // the observation could have been read, not a new exchange update.
  const yes={...y,source:y.ts,ts:t+i},no={...n,source:n.ts,ts:t+i};
  b[i]={yes,no,mid:(yes.bid+yes.ask+2-no.bid-no.ask)/4,spread:yes.ask+no.ask-1};
 }
 return b;
}
const results={first,end,lines,conflict,zero};
for(const age of [0,2]){
 const cases={primary:[],frozen:[],challenger:[]};
 const coverage={windows:2*WEEK/900,listed:0,any:0,decision:0,path:0,all:0,partialEndpoint:0};
 for(const [t,id,cond,slug,direction,closed] of windows){
  if(t<first||t>=end){coverage.partialEndpoint++;continue;}
  assert(t%900===0&&slug==='btc-updown-15m-'+t&&[0,1].includes(direction));
  coverage.listed++;
  const b=reconstruct(t,panel.get(t),age);
  if(!b.some(v=>v))continue;
  coverage.any++;
  if(b[300]&&b[305])coverage.decision++;
  if(b.slice(0,301).filter(Boolean).length>=240)coverage.path++;
  if([270,300,305,310,315].every(s=>b[s]))coverage.all++;
  const order=early(t,(u,j)=>{assert(u===t&&j<=305);return b[j];},px,votes);
  if(!order)continue;
  const o={...order,up:direction===1,settled:Math.max(t+1200,closed+60),get:s=>b[s]?.[order.side]};
  if(order.kind==='primary')cases.primary.push(o);
  if(!['eth','basis'].includes(order.kind))cases.frozen.push(o);
  cases.challenger.push(o);
 }
 const data={coverage};
 for(const [name,rows] of Object.entries(cases)){
  const base=account(rows,first,end,{history:true}),slow=account(rows,first,end,{delay:5}),cap=account(rows,first,end,{cap:true});
  const priced=base.log.filter(x=>1/(x.price*.97-.005)>=5).length;
  data[name]={intents:rows.length,base,slow,cap,meetsSampleSizeFloor:priced};
  console.log(age,name,rows.length,base.trades,base.wins,base.net,slow.net,cap.net,priced);
 }
 console.log(coverage);results[age]=data;
}
writeFileSync('research/ideas/outside/results.json',serialize(results));
