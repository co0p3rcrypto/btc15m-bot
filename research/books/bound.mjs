// Pre-registration 26: single-leg no-arbitrage bound with the final BTC5M market. Offline only.
// node research/books/bound.mjs
import {existsSync,writeFileSync} from 'node:fs';
import {START,SPLIT,END,WEEK,stats,serialize} from './ledger.mjs';
import {loadBook,outcomes,readData} from './archive.mjs';
import {fileFor} from './fetch.mjs';
const DAY=86400,UNIT=1e6,RESERVE=1010000,INITIAL=23.5e6,LIMIT=5e6;
const worst=(ask,extra=0)=>(ask+.005+extra)/.97,cost=ask=>worst(ask)+.01;
const labels=outcomes(),box=readData('world-box.json');
// X, Y: {book, K, up, settled, t}; aligned seconds. Returns the first qualifying signal.
function scan(X,Y,m){
  const lo=X.K<Y.K?X:Y,hi=X.K<Y.K?Y:X;
  for(let k=10;k<=280;k++){
    const a=lo.book[k],b=hi.book[k];if(!a||!b)continue;
    const c=[];
    const gy=b.mid-cost(a.yes.ask);if(gy>=m)c.push({mk:lo,side:'yes',gap:gy});
    const gn=(1-a.mid)-cost(b.no.ask);if(gn>=m)c.push({mk:hi,side:'no',gap:gn});
    if(!c.length)continue;
    const x=c.sort((p,q)=>q.gap-p.gap)[0],q=x.mk.book[k][x.side];
    return {k,side:x.side,gap:x.gap,q,five:x.mk.book[k+5]?.[x.side]??null,ten:x.mk.book[k+10]?.[x.side]??null,up:x.mk.up,settled:x.mk.settled,market:x.mk.name};
  }
  return null;
}
const variants=[];for(const pair of ['quarter','hour-end'])for(const m of [.03,.06])variants.push({name:`bound · ${pair} · ${m*100}¢`,pair,m});
const rows=Object.fromEntries(variants.map(v=>[v.name,[]]));
for(let t=START;t<END;t+=900){
  const l=labels.get(t),t5=t+600,m5=box.WXBTC5M[t5];
  if(!m5||!existsSync(fileFor('WXBTC5M',t5)))continue;
  const F={name:'5m',book:loadBook('WXBTC5M',t5,0,300),K:m5.open,up:m5.up,settled:t5+360};
  if(m5.open!==l.open){
    const Q={name:'15m',book:loadBook('WXBTC15M',t,600,300),K:l.open,up:l.up,settled:l.settled};
    for(const v of variants.filter(v=>v.pair==='quarter')){const x=scan(F,Q,v.m);if(x)rows[v.name].push({...x,at:t5+x.k+1});}
  }
  if(t%3600!==2700)continue;
  const h=t-2700,m60=box.WXBTC60M[h];
  if(!m60||!existsSync(fileFor('WXBTC60M',h))||m60.open===m5.open)continue;
  const H={name:'60m',book:loadBook('WXBTC60M',h,3300,300),K:m60.open,up:m60.up,settled:h+3660};
  for(const v of variants.filter(v=>v.pair==='hour-end')){const x=scan(F,H,v.m);if(x)rows[v.name].push({...x,at:t5+x.k+1});}
}
function replay(list,start,end,{delay=5,extra=0}={}){
  const weeks=(end-start)/WEEK,pnl=Array(weeks).fill(0),counts=pnl.slice(),profits=[],pending=[],losses=new Map();
  const refused={signal:0,noQuote:0,depth:0,price:0,drift:0},blocks={daily:0,funding:0};let cash=INITIAL,wins=0;
  const settle=u=>{while(pending.length&&pending[0].at<=u){const p=pending.shift();cash+=p.profit;
    if(p.profit<0){const d=Math.floor(p.at/DAY);losses.set(d,(losses.get(d)||0)-p.profit);}
    profits.push(p.profit/UNIT);pnl[p.i]+=p.profit;counts[p.i]++;wins+=Number(p.profit>0);}};
  for(const r of list){
    if(r.at<start||r.at>=end)continue;settle(r.at);
    const ok=q=>q&&q.ask>0&&q.ask*q.askQty>=1&&worst(q.ask,extra)>=.15&&worst(q.ask,extra)<=.85;
    if(!ok(r.q)){refused.signal++;continue;}
    const reserved=(pending.length+1)*RESERVE;
    if(cash<reserved){blocks.funding++;continue;}
    if((losses.get(Math.floor(r.at/DAY))||0)+reserved>LIMIT){blocks.daily++;continue;}
    const e=delay===5?r.five:r.ten;
    if(!e||!(e.ask>0)){refused.noQuote++;continue;}if(!(e.ask*e.askQty>=1)){refused.depth++;continue;}
    if(!ok(e)){refused.price++;continue;}if(e.ask>r.q.ask*1.03+1e-12){refused.drift++;continue;}
    const price=worst(e.ask,extra),correct=(r.side==='yes')===r.up;
    pending.push({at:r.settled,i:Math.floor((r.at-start)/WEEK),profit:(correct?Math.floor(UNIT/price):0)-RESERVE});pending.sort((a,b)=>a.at-b.at);
  }
  settle(Infinity);const trades=profits.length;
  return {...stats(pnl.map(x=>x/UNIT),counts,profits),trades,wins,refused,blocks};
}
const score=(v,a,b)=>({base:replay(rows[v.name],a,b),stress:replay(rows[v.name],a,b,{extra:.01}),slow:replay(rows[v.name],a,b,{delay:10})});
const design=variants.map(v=>({name:v.name,signals:rows[v.name].length,design:score(v,START,SPLIT)}));
const screen=({base,stress})=>base.trades>=60&&base.mean>0&&stress.mean>0&&base.ex5>0;
const finalists=design.filter(x=>screen(x.design)).sort((a,b)=>b.design.stress.t-a.design.stress.t).slice(0,3);
const later=finalists.map(x=>{const test=score(variants.find(v=>v.name===x.name),SPLIT,END),{base,stress,slow}=test;
  return {name:x.name,test,pass:base.trades>=60&&stress.mean>0&&slow.mean>0&&stress.t>2.4&&base.ex5>0&&stress.signP!=null&&stress.signP<=.05/3&&
    [base,stress,slow].every(r=>r.blocks.funding===0)};});
const f=x=>(x>=0?'+':'')+x.toFixed(2);
for(const x of design){const {base:b,stress:s,slow:w}=x.design;console.log(x.name.padEnd(24),'sig',x.signals,'n',b.trades,'won',b.wins,'wk',f(b.mean),'+1¢',f(s.mean),'10s',f(w.mean),'ex5',f(b.ex5),'t',s.t.toFixed(2),JSON.stringify(b.refused));}
for(const x of later){const {base:b,stress:s,slow:w}=x.test;console.log('LATER',x.name,'n',b.trades,'won',b.wins,'wk',f(b.mean),'+1¢',f(s.mean),'10s',f(w.mean),'ex5',f(b.ex5),'t',s.t.toFixed(2),'p',s.signP,'→',x.pass?'PASS':'fail');}
writeFileSync('research/books/bound.json',serialize({tier:'historical_displayed_book',prereg:'research/books/BOUND.md',periods:[START,SPLIT,END],design,finalists:finalists.map(x=>x.name),later}));
