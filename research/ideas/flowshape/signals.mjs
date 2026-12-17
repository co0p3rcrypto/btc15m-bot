// Four checkpoints per market. External data ends strictly before s-5.
import {limitOrder} from '../printstudy/benchmark.mjs';
import {START,END} from '../../books/ledger.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
export const checkpoints=[180,300,420,540];
export const kinds=['replenish','local','spot','perp','cross','sweep'];
function imbalance(total,net,minSize,minRatio){
 if(![total,net].every(Number.isFinite)||total<minSize||Math.abs(net)<minRatio*total)return 0;
 assert(Math.abs(net)<=total+1e-4);
 return Math.sign(net);
}
export function votes(values,move){
 const [near,outer,prior,large,ls,small,ss,,,big,bs,tiny,ts,sweeps,sw]=values;
 assert.equal(values.length,15);
 const spot=imbalance(large,ls,100000,.25),little=imbalance(small,ss,10000,.1);
 const perp=imbalance(big,bs,250000,.25),retail=imbalance(tiny,ts,25000,.1);
 const sweep=imbalance(sweeps,sw,250000,.3);
 const d=Math.sign(near),change=near-prior;
 return {
  replenish:Math.abs(change)>=.20&&d*change>0&&Math.abs(near)>=.1?d:0,
  local:Math.abs(near)>.15&&near*outer<0?d:0,
  spot:spot*little<0?spot:0,
  perp:perp*retail<0?perp:0,
  cross:spot*perp<0&&spot*move<0?spot:0,
  sweep:sweep*d<0&&Math.abs(near)>=.1?d:0,
 };
}
export function readFeatures(){
 const b=readFileSync('research/data/flowshape/summary.f64');
 const meta=JSON.parse(readFileSync(new URL('./metadata.json',import.meta.url)));
 assert(meta.start===START&&meta.end===END&&meta.records===4*(END-START)/900);
 assert.equal(b.length,16*8*meta.records);
 assert.equal(createHash('sha256').update(b).digest('hex'),meta.sha256);
 const data=new Float64Array(b.buffer,b.byteOffset,b.length/8);
 return (t,s)=>{
  const at=16*((t-START)/900*4+checkpoints.indexOf(s));
  assert.equal(data[at],t+s);
  return data.subarray(at+1,at+16);
 };
}
export function build(book,px,features){
 const groups={},coverage={};
 for(const k of kinds)for(const s of checkpoints){
  coverage[[k,s]]={signals:0,priced:0};
  for(const d of [1,-1])for(const c of [0,2])groups[[k,s,d,c]]=[];
 }
 for(let t=START;t<END;t+=900)for(const s of checkpoints){
  const a=px(t+s-125),z=px(t+s-6);
  const v=votes(features(t,s),a>0&&z>0?Math.sign(z-a):0);
  const b=book(t,s);
  for(const k of kinds){
   if(!v[k])continue;
   coverage[[k,s]].signals++;
   if(!b||b.mid<.35||b.mid>.65||b.spread<0||b.spread>.04)continue;
   coverage[[k,s]].priced++;
   for(const d of [1,-1])for(const c of [0,2]){
    const order=limitOrder(t,s,k,d*v[k]>0?'yes':'no',b,book(t,s+5),c/100);
    if(order)groups[[k,s,d,c]].push(order);
   }
  }
 }
 return {groups,coverage};
}
