import {quoteProblem} from '../../books/ledger.mjs';
export function add(groups,t,b,m){
 const j=m*60,x=b[j],y=b[j+5];
 if(!x||!y||Math.abs(x.mid-.5)>.1)return;
 let skew=0,energy=0,time=0,n=0,flip=0,last=0;
 for(let i=j-120;i<=j;i++){
  if(!b[i]||b[i].spread>.04)return;
  const a=Math.round(10000*b[i].mid)-Math.round(10000*x.mid);
  if(Math.abs(a)>=200)time+=Math.sign(a);
  if(i===j-120)continue;
  const v=Math.round(10000*b[i].mid)-Math.round(10000*b[i-1].mid);
  skew+=v*Math.abs(v);energy+=v*v;
  if(Math.abs(v)>=100){n++;if(last*v<0)flip++;last=Math.sign(v);}
 }
 const votes={jumps:Math.abs(skew)>=.6*energy&&skew*(x.mid-b[j-120].mid)<0?Math.sign(skew):0,time:Math.abs(time)>=90?Math.sign(time):0,alternation:n>=6&&flip>=.75*(n-1)?last:0};
 for(const [type,v] of Object.entries(votes))if(v)for(const d of [1,-1]){
  const side=v*d>0?'yes':'no',q=x[side],u=y[side];
  if(quoteProblem(q)||quoteProblem(u)||u.ask-u.bid>q.ask-q.bid+1e-12)continue;
  for(const c of [2,4]){
   const limit=q.ask-c/100;
   if(u.ask<=limit+1e-12)groups[[m,type,d,c]]?.push({t,s:j+5,side,q,limit,fast:b[j+10]?.[side],slow:b[j+15]?.[side]});
  }
 }
}
