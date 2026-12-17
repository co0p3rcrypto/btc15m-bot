// Paper only. Require completed buckets, including second 305 for the veto.
import {signal} from './signal.mjs';
import {quoteProblem} from '../../books/ledger.mjs';
export function frozen(t,px,path,b,a,f){
 if(!b||!a)return;
 const primary=signal(t,px,()=>0);
 let side=primary?.side;
 if(!side){
  let count=0,gap=0,max=0;
  for(let j=0;j<=300;j++){
   if(path[j]==null)max=Math.max(max,++gap);
   else{count++;gap=0;}
  }
  if(count<240||max>10||path[270]==null||path[300]==null||Math.abs(path[270]-5000)>300||Math.abs(path[300]-5000)<800)return;
  side=path[300]>5000?'yes':'no';
  const move=(side==='yes'?1:-1)*Math.log(px(t+305)/px(t+290));
  if(!Number.isFinite(move)||move<-.0001)return;
 }
 const q=b[side],check=a[side],ten=f?.[side];
 if([q,check,ten].some(v=>quoteProblem(v)))return;
 if(!primary&&check.ask-check.bid>q.ask-q.bid)return;
 const limit=q.ask-(primary?.side ? .04 : .02);
 if(Math.max(check.ask,ten.ask)>limit+1e-12)return;
 return {t,s:305,side,q,ten,limit,kind:primary?'primary':'breakout'};
}
