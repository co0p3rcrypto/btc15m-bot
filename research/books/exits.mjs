// All sales are hypothetical reductions of an existing position. No additional buys.
import {readFileSync} from 'node:fs';
import {intent,quoteProblem,worst,START,END} from './ledger.mjs';
export function readPredictions(){
  const b=readFileSync('research/data/exit-predictions.f32');
  const f=new Float32Array(b.buffer,b.byteOffset,b.length/4);
  if(f.length!==(END-START)/900*45*3)throw Error('Incomplete predictions');
  return t=>f.subarray((t-START)/900*135,((t-START)/900+1)*135);
}
const salePrice=(bid,extra=0)=>Math.max(0,bid-.005-extra)*.97;
const key=(h,x)=>'repricing-'+h+'-'+x;
export function saleSignals(book,forecasts){
  const entries={};
  for(const h of [30,90]){
    for(const x of [0,3,8,'hold'])entries[key(h,x)]=null;
    for(let s=60,i=0;s<=500;s+=10,i+=3){
      const b=book[s],p=forecasts[i],delta=forecasts[i+(h===30?1:2)];
      if(!b||b.spread>.02+1e-12||!(p>0&&p<1)||!Number.isFinite(delta))continue;
      const expected=Math.min(1,Math.max(0,p+delta));
      const gain=side=>{
        const q=b[side];
        if(quoteProblem(q))return -Infinity;
        const projected=(side==='yes'?expected:1-expected)-(q.ask-q.bid)/2;
        return salePrice(projected)/worst(q.ask)-1.02;
      };
      const y=gain('yes'),n=gain('no'),side=y>=n?'yes':'no';
      for(const x of [0,3,8]){
        const name=key(h,x);
        if(entries[name]||Math.max(y,n)<x/100)continue;
        const opening=intent(book,s,side);
        if(!opening)continue;
        const exit={h,decision:book[s+h-5]?.[side],five:book[s+h]?.[side],ten:book[s+h+5]?.[side]};
        entries[name]={...opening,exit};
        if(x===3)entries[key(h,'hold')]=opening;
      }
    }
  }
  return entries;
}
export function saleOutcome(r,price,delay,extra){
  const shares=Math.floor(1e6/price);
  const x=r.exit;
  if(!x)return null;
  const arrival=r.s+x.h+delay-5;
  if(![30,90].includes(x.h)||arrival>595)throw Error('Late or unknown sale');
  const a=x.decision,b=delay===5?x.five:x.ten;
  const valid=q=>q&&Number.isFinite(q.bid)&&q.bid>0&&q.ask>=q.bid&&q.ask<1&&
    Number.isFinite(q.bidQty)&&q.bidQty*1e6>=shares;
  if(!valid(a)||!valid(b)||b.bid+1e-12<a.bid*.97)return null;
  return {at:r.t+arrival+1+60,profit:Math.floor(shares*salePrice(b.bid,extra))-1020000};
}
