// Pre-registration 17: late favourite scalp on World's recorded books. Offline only.
// node research/books/scalp.mjs
import {writeFileSync} from 'node:fs';
import {START,SPLIT,END,WEEK,median,stats,serialize} from './ledger.mjs';
import {loadBook,outcomes,tape} from './archive.mjs';

const DAY=86400,UNIT=1e6,STAKE=1e6,FEE=10000,INITIAL=23.5e6,LIMIT=5e6;
const labels=outcomes();
const books=new Map();
const book=t=>{if(!books.has(t))books.set(t,loadBook('WXBTC15M',t,0,900));return books.get(t);};

// 1. Late-window premium over the displayed ask, design period only.
const diffs=[];
for(let t=START;t<SPLIT;t+=900){
  const b=book(t),tp=tape('WXBTC15M',t);
  for(const [s,kind,paid,qty] of tp.rows){
    if(s<840||s>899||!kind.startsWith('buy_')||paid<750000||paid>5e6)continue;
    const side=kind==='buy_yes'?'yes':'no',q=b[s]?.[side],p=paid/qty;
    if(!q||q.ask<.85||!(q.ask*q.askQty>=paid/1e6)||!(p>0&&p<=1))continue;
    diffs.push(p-q.ask);
  }
  books.delete(t);
}
const P=Math.max(0,median(diffs)??0);
console.log('late premium sample',diffs.length,'median',median(diffs),'used',P);

// 2. Signals: first qualifying second, fill 5 or 10 s later.
const variants=[];
for(const F of [.90,.95])for(const [hi,lo] of [[35,13],[60,13]])variants.push({name:`fav ≥${F*100}¢ · ${hi}–${lo}s left`,F,hi,lo});
function signal(b,v,delay){
  for(let s=900-v.hi;s<=900-v.lo;s++){
    const x=b[s];if(!x)continue;
    const side=x.yes.ask>=x.no.ask?'yes':'no',q=x[side];
    if(q.ask<v.F||q.ask>.99||!(q.ask*q.askQty>=1))continue;
    const f=s+delay;if(f>897)return {refused:'late'};
    const y=b[f]?.[side];
    if(!y||y.ask<v.F||y.ask>.99||y.ask>q.ask+.01+1e-12||!(y.ask*y.askQty>=1))return {refused:'fill'};
    return {s,side,ask:y.ask};
  }
  return null;
}
const rows=Object.fromEntries(variants.map(v=>[v.name,{5:[],10:[]}]));
for(let t=START;t<END;t+=900){
  const b=book(t),l=labels.get(t);
  for(const v of variants)for(const d of [5,10]){
    const x=signal(b,v,d);
    if(x&&!x.refused)rows[v.name][d].push({t,...x,up:l.up,settled:l.settled});
    else if(x?.refused)rows[v.name][d].push({t,refused:x.refused});
  }
  books.delete(t);
}

// 3. Account: $1 + 1¢ per trade, $5 gross daily cap with reservations, never reset.
function replay(list,start,end,extra=0){
  const weeks=(end-start)/WEEK,pnl=Array(weeks).fill(0),counts=pnl.slice(),profits=[],pending=[],losses=new Map();
  let cash=INITIAL,signals=0,trades=0,wins=0,refused=0,blocked=0,exhausted=0,worstDay=0;
  const dayLoss=new Map();
  const settle=until=>{while(pending.length&&pending[0].at<=until){const p=pending.shift();cash+=p.profit;
    const d=Math.floor(p.at/DAY);if(p.profit<0){losses.set(d,(losses.get(d)||0)-p.profit);}
    dayLoss.set(d,(dayLoss.get(d)||0)+p.profit);worstDay=Math.min(worstDay,dayLoss.get(d));
    profits.push(p.profit/UNIT);pnl[p.i]+=p.profit;counts[p.i]++;trades++;wins+=Number(p.profit>0);}};
  for(const r of list){
    if(r.t<start||r.t>=end)continue;
    signals++;
    if(r.refused){refused++;continue;}
    const at=r.t+r.s+1;settle(at);
    const reserved=(pending.length+1)*(STAKE+FEE);
    if(cash<reserved){exhausted++;continue;}
    if((losses.get(Math.floor(at/DAY))||0)+reserved>LIMIT){blocked++;continue;}
    const price=r.ask+P+extra;
    if(!(price<1))continue;
    const correct=(r.side==='yes')===r.up;
    const profit=(correct?Math.floor(STAKE/price):0)-STAKE-FEE;
    pending.push({at:r.settled,i:Math.floor((r.t-start)/WEEK),profit});pending.sort((a,b)=>a.at-b.at);
  }
  settle(Infinity);
  return {...stats(pnl.map(x=>x/UNIT),counts,profits),signals,trades,wins,losses:trades-wins,refused,blocked,exhausted,
    lossRate:trades?(trades-wins)/trades:null,worstDay:worstDay/UNIT,endingCash:cash/UNIT};
}
const score=(v,a,b)=>({base:replay(rows[v.name][5],a,b),stress:replay(rows[v.name][5],a,b,.01),slow:replay(rows[v.name][10],a,b)});
const design=variants.map(v=>({name:v.name,design:score(v,START,SPLIT)}));
const screen=({base,stress})=>base.trades>=60&&base.mean>0&&stress.mean>0&&base.ex5>0;
const finalists=design.filter(x=>screen(x.design)).sort((a,b)=>b.design.stress.t-a.design.stress.t).slice(0,3);
const later=finalists.map(x=>{const test=score(variants.find(v=>v.name===x.name),SPLIT,END);
  const {base,stress,slow}=test;
  return {name:x.name,test,pass:base.trades>=60&&stress.mean>0&&slow.mean>0&&stress.t>2.4&&stress.signP!=null&&stress.signP<=.05/3&&
    [base,stress,slow].every(r=>r.exhausted===0)};});
for(const x of design){const {base:b,stress:s}=x.design;
  console.log(x.name.padEnd(24),'n',b.trades,'lost',b.losses,`(${((b.lossRate||0)*100).toFixed(1)}%)`,'wk $'+b.mean.toFixed(2),'+1¢ $'+s.mean.toFixed(2),'ex5 $'+b.ex5.toFixed(2),'t',s.t.toFixed(2),'worst day $'+b.worstDay.toFixed(2));}
for(const x of later){const {base:b,stress:s,slow:w}=x.test;
  console.log('LATER',x.name,'n',b.trades,'lost',b.losses,'wk $'+b.mean.toFixed(2),'+1¢ $'+s.mean.toFixed(2),'10s $'+w.mean.toFixed(2),'t',s.t.toFixed(2),'p',s.signP,'→',x.pass?'PASS':'fail');}
writeFileSync('research/books/scalp.json',serialize({tier:'historical_displayed_book',prereg:'research/books/SCALP.md',
  premium:{sample:diffs.length,median:median(diffs),used:P},periods:[START,SPLIT,END],design,finalists:finalists.map(x=>x.name),later}));
