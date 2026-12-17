import {frozen} from '../renewal/frozen.mjs';
import {signal} from '../renewal/signal.mjs';
import {quoteProblem,replay,WEEK} from '../../books/ledger.mjs';
import assert from 'node:assert/strict';
export function pressure(spot,perp){
 for(const n of [1,5]){
  function imbalance(a){
   const rows=a.slice(-n),sum=i=>rows.reduce((v,r)=>v+Number(r[i]),0);
   return sum(5)>0?2*sum(9)/sum(5)-1:NaN;
  }
  const u=imbalance(spot),v=imbalance(perp);
  if(Math.min(Math.abs(u),Math.abs(v))>=.2&&u*v<0&&u*(spot.at(-1)[4]-spot.at(-1-n)[4])<0)return u<0;
 }
}
export function decide(t,px,path,b,a,f,fast,vote){
 if(!b||!a)return;
 const primary=frozen(t,px,path,b,a,f);
 if(primary)return primary;
 if(vote===undefined||Math.abs(b.mid-.5)>.1||b.spread>.04||signal(t,px,()=>0))return;
 let count=0,gap=0,max=0;
 for(const p of path){if(p==null)max=Math.max(max,++gap);else{gap=0;count++;}}
 if(count>=240&&max<=10&&path[270]!=null&&path[300]!=null&&Math.abs(path[270]-5000)<=300&&Math.abs(path[300]-5000)>=800)return;
 const side=vote?'yes':'no',q=b[side],u=a[side],ten=fast?.[side];
 if([q,u,ten].some(v=>quoteProblem(v))||Math.max(u.ask,ten.ask)>q.ask+1e-12||u.ask-u.bid>q.ask-q.bid+1e-12)return;
 return {t,s:305,side,q,ten,limit:q.ask,kind:'pressure'};
}
export function account(rows,start,weeks){
 for(const r of rows)assert.equal(r.ten.ts,r.t+(r.kind==='pressure'?310:315));
 // Ledger uses the later time for its minimum-time gate only. Reservations start at 306.
 const log=[],a=replay(rows,start,start+weeks*WEEK,{delay:10,log});
 return {net:a.net,cash:a.endingCash,drawdown:a.drawdown,blocks:a.blocks,weekly:a.weekly,log};
}
