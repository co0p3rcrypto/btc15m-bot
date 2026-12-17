import {START,WEEK,quoteProblem,replay,median,worst} from '../../books/ledger.mjs';
import {outcomes} from '../../books/archive.mjs';
import {makeBase,first,limitOrder,save} from './benchmark.mjs';
import {makeGroups} from './prints.mjs';
import {evaluate,show} from './evaluate.mjs';
import {openPanel} from './cache.mjs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
export const week=t=>Math.floor((t-START)/WEEK);
const bin=ask=>Math.floor(ask*20+1e-9);
function quantiles(raw){
 const v=raw.toSorted((a,b)=>a-b);
 return {n:v.length,mid:median(v),tail:v[Math.floor(.9*(v.length-1))]??null};
}
export function costs({book,prints},lag){
 const all=[],bins=Array.from({length:20},()=>[]),models=[];
 for(const [t,rows] of prints){
  const h=week(t);
  if(models.length===h){
   const fallback=quantiles(all);
   models.push({fallback,bins:bins.map(x=>x.length>=20?quantiles(x):fallback)});
  }
  for(const [s,k,cash,qty] of rows){
   if(s<lag||!k.startsWith('buy_')||cash<750000||cash>1250000)continue;
   const q=book(t,s-lag)?.[k.slice(4)];
   if(quoteProblem(q))continue;
   const gap=cash/qty-q.ask;
   all.push(gap);bins[bin(q.ask)].push(gap);
  }
 }
 return models;
}
export function estimate(models,t,ask,level){
 const model=models[week(t)]?.bins[bin(ask)];
 if(!(model?.n>=20))return;
 return model[level];
}
export function adjust(panel,labels,orders,models,level,strict,lag,lo=4,hi=26){
 const rows=[],refused={book:0,limit:0,model:0,allIn:0,cap:0};
 for(const r of orders){
  if(week(r.t)<lo||week(r.t)>=hi)continue;
  const q=panel.book(r.t,r.s+r.wait+lag)?.[r.side];
  if(quoteProblem(q)){refused.book++;continue;}
  if(q.ask>r.limit+1e-12||q.ask>r.q.ask*1.03+1e-12){refused.limit++;continue;}
  const adjustment=level==='original'?.005:estimate(models,r.t,q.ask,level);
  if(adjustment==null){refused.model++;continue;}
  const ask=q.ask+Math.max(0,adjustment-.005);
  if(strict&&worst(ask)>worst(r.limit)+1e-12){refused.allIn++;continue;}
  if(worst(ask)>.70){refused.cap++;continue;}
  // Raw size and drift have already passed above. Encode the same cash
  // adjustment in both ledger price fields so it does not count as drift.
  const charged={...q,ask};
  rows.push({...r,q:charged,ten:charged,...labels.get(r.t)});
 }
 // Reserve $1.01. No simulated early sale or funding from an open position.
 const a=replay(rows,START+lo*WEEK,START+hi*WEEK,{delay:10});
 return {refused,mean:a.mean,net:a.net,trades:a.trades,wins:a.wins,drawdown:a.drawdown,losing:a.losing,zero:a.zero,target:a.target,ex5:a.ex5,weekly:a.weekly,blocks:a.blocks};
}
export function residualVotes(panel,models){
 const groups={};
 for(const m of [6,7,8,9])for(const cut of [.02,.04])for(const d of [1,-1])for(const c of [0,2])groups[[m,cut,d,c]]=[];
 for(const [t,rows] of panel.prints){
  if(week(t)<4||!rows.length)continue;
  for(const m of [6,7,8,9]){
   const s=m*60,b=panel.book(t,s),a=panel.book(t,s+5);
   if(!a||!b||b.mid<.35||b.mid>.65||b.spread>.04)continue;
   for(const cut of [.02,.04]){
    const seconds=new Map();
    for(const [j,k,cash,qty] of rows){
     if(j<s-120||j>s-10||!k.startsWith('buy_')||cash<1e6||cash>25e6)continue;
     const side=k.slice(4),q=panel.book(t,j)?.[side];
     if(quoteProblem(q))continue;
     const expected=estimate(models,t,q.ask,'mid');
     if(expected==null)continue;
     const residual=cash/qty-q.ask-expected;
     if(Math.abs(residual)<cut)continue;
     const x=seconds.get(j)??[0,0];
     x[0]+=Math.sign(residual)*(side==='yes'?1:-1);x[1]++;
     seconds.set(j,x);
    }
    const vote=[...seconds.values()].reduce((n,[x,k])=>n+x/k,0);
    if(!seconds.size||Math.abs(vote)<.5*seconds.size)continue;
    for(const d of [1,-1])for(const c of [0,2]){
     const o=limitOrder(t,s,'residual',vote*d>0?'yes':'no',b,a,c/100);
     if(o)groups[[m,cut,d,c]].push(o);
    }
   }
  }
 }
 return groups;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const panel=openPanel(),labels=outcomes(),base=makeBase(panel);
 const accounts={frozen:base.frozen,all:base.all,withReverse:first(base.all,makeGroups(panel)['9,reverse,-1,2'])};
 const results={};
 for(const offset of [0,5]){
  const models=costs(panel,offset);
  assert.equal(models.length,26);
  if(!offset){
   const r=evaluate(panel,residualVotes(panel,models),base.all);
   show(r);save('residual',r);
  }
  for(const [account,orders] of Object.entries(accounts)){
   for(const level of ['original','mid','tail'])for(const strict of [false,true])for(const lag of [0,5]){
    if(level==='original'&&(offset||strict))continue;
    const key=[account,offset,level,+strict,lag].join('/');
    const v=adjust(panel,labels,orders,models,level,strict,lag);
    results[key]=v;
    if(account==='all'&&offset===0)console.log(key,v.trades,v.mean.toFixed(3),v.drawdown.toFixed(3));
   }
  }
 }
 save('costs',results);
}
