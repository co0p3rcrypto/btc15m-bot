import {openPanel} from './cache.mjs';
import {makeBase,makeRunner,save} from './benchmark.mjs';
import {quoteProblem,median,worst,START,WEEK,sum} from '../../books/ledger.mjs';
import {outcomes} from '../../books/archive.mjs';
const panel=openPanel(),{book,prints}=panel,orders=makeBase(panel).all,labels=outcomes();
const buckets={},counts={small:0,markets:0,exact:0,unknown:0};
function sample(name,lag,paid,offer,price,t){
 const key=name+'@'+lag;
 const r=buckets[key]??={gap:[],adverse:[],covered:0,withinCap:0,n:0,notional:0,markets:new Set()};
 r.n++;r.notional+=paid/1e6;r.markets.add(t);
 r.gap.push(price-offer);
 r.adverse.push(price-worst(offer));
 r.covered+=Number(price<=worst(offer));
 r.withinCap+=Number(price<=.70);
}
const same=new Map(orders.map(x=>[x.t,x]));
let matches=0,exactHits=0;
for(const [t,rows] of prints){
 let market=false;
 for(const [s,k,cash,qty] of rows){
  if(!k.startsWith('buy_')||cash<.75e6||cash>1.25e6)continue;
  counts.small++;market=true;
  const side=k.slice(4),price=cash/qty,r=same.get(t);
  if(r&&r.side===side&&Math.abs(s-(r.s+r.wait))<=5){
   matches++;
   if(s===r.s+r.wait)exactHits++;
  }
  if(cash===1e6)counts.exact++;
  if(!book(t,s))counts.unknown++;
  for(const lag of [0,1,3,5,10]){
   if(s<lag)continue;
   const sec=s-lag,q=book(t,sec)?.[side];
   if(quoteProblem(q))continue;
   const prior=sec>=5?book(t,sec-5)?.[side]:null;
   const names=['all',side,q.ask>=.35&&q.ask<=.65?'central':'outer',t<START+13*WEEK?'early':'later'];
   if(cash===1e6)names.push('exact');
   if(!quoteProblem(prior))names.push(q.ask<=prior.ask-.02+1e-12?'drop':q.ask>=prior.ask+.02-1e-12?'rise':'flat');
   for(const name of names)sample(name,lag,cash,q.ask,price,t);
  }
 }
 counts.markets+=Number(market);
}
const dist={};
for(const [key,x] of Object.entries(buckets)){
 const v=x.gap.toSorted((a,b)=>a-b),q=p=>v[Math.floor((v.length-1)*p)];
 dist[key]={trades:x.n,markets:x.markets.size,mean:sum(v)/x.n,median:median(v),p10:q(.1),p90:q(.9),p95:q(.95),p99:q(.99),
  covered:x.covered/x.n,withinCap:x.withinCap/x.n,medianMinusWorst:median(x.adverse)};
}
const run=makeRunner(panel),sensitivity=[];
for(const wait of [0,1,2,3,4,5,10,15,20,30]){
 const a=run(orders,'base',0,26,{addWait:wait,log:true});
 const win=a.log.filter(r=>r.win),lose=a.log.filter(r=>!r.win);
 const quotes=orders.map(o=>({...o,correct:(o.side==='yes')===labels.get(o.t).up}));
 const winners=quotes.filter(o=>o.correct).length;
 sensitivity.push({extraSeconds:wait,mean:a.mean,dd:a.drawdown,wins:a.wins,trades:a.trades,winParticipation:win.length/winners,lossParticipation:lose.length/(orders.length-winners),reject:a.reject});
}
const scenario=[];
for(const extra of [0,.005,.01,.02,.03,.04,.05,.06,.08,.10]){
 const a=run(orders,'base',0,26,{extra});
 scenario.push({extra,mean:a.mean,dd:a.drawdown,trades:a.trades,wins:a.wins,blocked:a.blocks,refused:a.refused.price});
}
save('execution',{counts,matches,exactHits,dist,sensitivity,scenario});
console.log({counts,matches,exactHits});
for(const key of ['all@0','all@1','all@3','all@5','all@10','drop@5','flat@5','rise@5','exact@5']){
 const r=dist[key];if(r)console.log(key,r.trades,...[r.median,r.p90,r.p95,r.covered].map(x=>x.toFixed(4)));
}
for(const r of sensitivity)console.log(r.extraSeconds,r.trades,r.wins,r.mean.toFixed(3),r.winParticipation.toFixed(3),r.lossParticipation.toFixed(3));
