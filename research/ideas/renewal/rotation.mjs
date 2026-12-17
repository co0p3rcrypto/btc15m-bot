import {loadBook,outcomes,readData} from '../../books/archive.mjs';
import {END,WEEK,sum,score,intent,serialize} from '../../books/ledger.mjs';
import {sameReference} from '../../books/maturity.mjs';
import {writeFileSync} from 'node:fs';
const start=END-22*WEEK,meta=readData('history/opens.json'),labels=outcomes(),groups={},out={};
for(const n of [30,90])for(const k of ['hour','quarter','same','opposed'])for(const d of [1,-1])groups[[n,k,d]]=[];
let valid=0;
for(let t=start;t<END;t+=900){
 if(t%3600!==2700||!sameReference(meta.WXBTC15M[t],meta.WXBTC60M[t-2700],false))continue;
 valid++;
 const a=loadBook('WXBTC60M',t-2700,2700,600),b=loadBook('WXBTC15M',t);
 const ok=j=>a[j]&&b[j]&&a[j].slot===b[j].slot&&[a[j],b[j]].every(q=>q.spread<=.04&&Math.abs(q.mid-.5)<=.4);
 const seen=new Set();
 for(let s=120;s<=570;s+=30)for(const n of [30,90]){
  const j=s-10,i=j-n;
  if(!ok(i)||!ok(j))continue;
  const x=a[j].mid-a[i].mid,y=b[j].mid-b[i].mid;
  const u=Math.abs(x),v=Math.abs(y);
  const k=u>=.08&&v<=.02?'hour':v>=.08&&u<=.02?'quarter':Math.min(u,v)>=.06?(x*y>0?'same':'opposed'):null;
  if(!k)continue;
  for(const d of [1,-1]){
   const key=[n,k,d].join(',');
   if(seen.has(key))continue;
   const r=intent(b,s,d*(k==='quarter'?y:x)>0?'yes':'no');
   if(!r)continue;
   seen.add(key);groups[key].push({...r,t,...labels.get(t)});
  }
 }
}
for(const [key,rows] of Object.entries(groups)){
 const x=score(rows,start,END),a=x.base;
 const first=sum(a.weekly.slice(0,11)),last=sum(a.weekly.slice(11));
 const pass=a.trades>=30&&Math.min(first,last,a.ex5,x.stress.mean,x.slow.mean)>0&&Object.values(x).every(v=>!v.blocks.funding);
 out[key]={...x,first,last,pass};
 console.log(key,a.trades,...[first,last,a.mean,x.stress.mean,x.slow.mean,a.ex5].map(v=>v.toFixed(2)),pass);
}
writeFileSync('research/ideas/renewal/rotation.json',serialize({valid,out}));
