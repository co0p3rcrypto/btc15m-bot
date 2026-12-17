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
import {replay} from '../../books/ledger.mjs';
for(const n of [30,90])for(const cut of [0,.01,.02])for(const spread of [false,true]){
 const rows=groups[[n,'same',1]];
 const run=(delay,extra,log)=>replay(rows,start,END,{delay,extra,log,exclude:r=>{
 const q=delay===5?r.five:r.ten;
 return q.ask+extra>r.q.ask-cut+1e-12||spread&&q.ask-q.bid>r.q.ask-r.q.bid+1e-12;
 }});
 const log=[],a=run(5,0,log),stress=run(5,.01),slow=run(10,0);
 const prices=new Map(rows.map(r=>[r.t,r.q.ask-cut]));
 const full=sum(log.map(r=>(r.win?Math.floor(970000/(prices.get(r.t)+.005)):0)-1010000))/22e6;
 const first=sum(a.weekly.slice(0,11)),last=sum(a.weekly.slice(11));
 const pass=a.trades>=30&&Math.min(first,last,a.ex5,stress.mean,slow.mean,full)>0&&[a,stress,slow].every(v=>!v.blocks.funding);
 out[[n,cut,spread]]={a,stress,slow,full,first,last,pass};
 console.log(n,cut,spread,a.trades,...[first,last,a.mean,stress.mean,slow.mean,full,a.ex5,a.drawdown].map(v=>v.toFixed(2)),pass);
}
writeFileSync('research/ideas/renewal/rotation-cap.json',serialize({valid,out}));
