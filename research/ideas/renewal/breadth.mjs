import {loadBook,outcomes} from '../../books/archive.mjs';
import {WEEK,score,intent,serialize,sum} from '../../books/ledger.mjs';
import {writeFileSync} from 'node:fs';
const end=1797235200,start=end-19*WEEK,labels=outcomes(),groups={},coverage={};
for(const s of [180,300,480])for(const k of ['level','change'])for(const d of [1,-1])groups[[s,k,d]]=[];
for(let h=start;h<end;h+=3600){
 const t=h+2700;
 const books=['ETH','SOL','XRP','HYPE'].map(c=>loadBook('WX'+c+'15M',t,30,580));
 const btc=loadBook('WXBTC15M',t);
 for(const s of [180,300,480]){
  const b=btc[s];
  if(!b||Math.abs(b.mid-.5)>.1)continue;
  for(const k of ['level','change']){
   const votes=books.map(a=>{
    const q=a[s-40],p=a[s-100];
    if(!q||q.spread>.06||(k==='change'&&(!p||p.spread>.06)))return null;
    return q.mid-(k==='change'?p.mid:.5);
   });
   if(votes.includes(null))continue;
   coverage[[s,k]]=(coverage[[s,k]]||0)+1;
   const sign=votes.every(v=>v>=.05)?1:votes.every(v=>v<=-.05)?-1:0;
   if(!sign)continue;
   for(const d of [1,-1]){
    const r=intent(btc,s,sign*d>0?'yes':'no');
    if(r)groups[[s,k,d]].push({...r,t,...labels.get(t)});
   }
  }
 }
}
const out={};
for(const [k,rows] of Object.entries(groups)){
 const a=out[k]=score(rows,start,end);
 console.log(k,a.base.trades,...[a.base.mean,a.stress.mean,a.slow.mean,a.base.drawdown,sum(a.base.weekly.slice(0,9)),sum(a.base.weekly.slice(9))].map(x=>x.toFixed(2)));
}
writeFileSync('research/ideas/renewal/breadth.json',serialize({coverage,out}));
