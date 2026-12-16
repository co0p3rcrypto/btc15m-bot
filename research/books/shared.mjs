// Pre-registration 18: shared-close relative value on World's recorded books. Offline only.
// node research/books/shared.mjs [hour|quarter|all]
import {writeFileSync,existsSync} from 'node:fs';
import {START,SPLIT,END,WEEK,worst,quoteProblem,stats,serialize} from './ledger.mjs';
import {loadBook,outcomes,priceSeries,readData} from './archive.mjs';
import {fileFor} from './fetch.mjs';

const DAY=86400,UNIT=1e6,RESERVE=1010000,INITIAL=23.5e6,LIMIT=5e6;
export const Phi=x=>{const t=1/(1+.2316419*Math.abs(x)),d=.3989422804014327*Math.exp(-x*x/2),
  p=d*t*(.31938153+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));return x>0?1-p:p;};
export function PhiInv(p){ // Acklam
  const a=[-39.69683028665376,220.9460984245205,-275.9285104469687,138.357751867269,-30.66479806614716,2.506628277459239],
    b=[-54.47609879822406,161.5858368580409,-155.6989798598866,66.80131188771972,-13.28068155288572],
    c=[-.007784894002430293,-.3223964580411365,-2.400758277161838,-2.549732539343734,4.374664141464968,2.938163982698783],
    d=[.007784695709041462,.3224671290700398,2.445134137142996,3.754408661907416],lo=.02425;
  if(p<lo){const q=Math.sqrt(-2*Math.log(p));return(((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5])/((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1);}
  if(p>1-lo)return -PhiInv(1-p);
  const q=p-.5,r=q*q;return(((((a[0]*r+a[1])*r+a[2])*r+a[3])*r+a[4])*r+a[5])*q/(((((b[0]*r+b[1])*r+b[2])*r+b[3])*r+b[4])*r+1);
}
// Fair YES of the traded strike from the oracle midpoint. Null when the width is not identified.
export function fairYes(S,kOracle,mid,kTraded){
  if(!(mid>=.12&&mid<=.88))return null;
  const x=Math.log(S/kOracle);if(Math.abs(x)<2e-4)return null;
  const w=x/PhiInv(mid);if(!(w>0&&Number.isFinite(w)))return null;
  return Phi(Math.log(S/kTraded)/w);
}
const px=priceSeries(),labels=outcomes(),box=readData('world-box.json');
const mean60=t=>{let s=0;for(let x=t-60;x<t;x++)s+=px(x);return s/60;};
const cost=q=>worst(q.ask)+.01;

// For each traded market, scan the grid, return the first qualifying signal (or nothing).
function scan({traded,oracle,grid,S,kO,kT,M}){
  for(const s of grid){
    const o=oracle[s],x=traded[s];if(!o||!x)continue;
    const fy=fairYes(S(s),kO,o.mid,kT);if(fy==null)continue;
    const ey=fy-cost(x.yes),en=1-fy-cost(x.no),side=ey>=en?'yes':'no',edge=Math.max(ey,en);
    if(edge<M)continue;
    return {s,side,edge,fair:side==='yes'?fy:1-fy,q:x[side],five:traded[s+5]?.[side]??null,ten:traded[s+10]?.[side]??null};
  }
  return null;
}
const variants=[];
for(const M of [.05,.10]){
  variants.push({name:`hour · 15m→60m · ${M*100}¢`,pair:'hour',trade:'60',M});
  variants.push({name:`hour · 60m→15m · ${M*100}¢`,pair:'hour',trade:'15',M});
  variants.push({name:`quarter · 15m→5m · ${M*100}¢`,pair:'quarter',M});
}
const rows=Object.fromEntries(variants.map(v=>[v.name,[]]));
const which=process.argv[2]??'all';
let hours=0,quarters=0,missingFiles=0;
const range=(a,b,st)=>{const r=[];for(let x=a;x<=b;x+=st)r.push(x);return r;};
for(let t=START;t<END;t+=900){
  const l=labels.get(t);
  // Hour pair: final 15m of hour h.
  if(t%3600===2700&&which!=='quarter'){
    const h=t-2700,m=box.WXBTC60M[h];
    if(m&&existsSync(fileFor('WXBTC60M',h))){
      hours++;
      const b60=loadBook('WXBTC60M',h,2700,610),b15=loadBook('WXBTC15M',t,0,610);
      const basis=Math.log(l.open)-Math.log(mean60(t)),S=s=>px(t+s)*Math.exp(basis);
      for(const v of variants.filter(v=>v.pair==='hour')){
        const to60=v.trade==='60';
        const x=scan({traded:to60?b60:b15,oracle:to60?b15:b60,grid:range(60,590,5),S,kO:to60?l.open:m.open,kT:to60?m.open:l.open,M:v.M});
        if(x)rows[v.name].push({...x,t:to60?h:t,at:t+x.s+1,up:to60?m.up:l.up,settled:to60?h+3660:l.settled});
      }
    }
  }
  // Quarter pair: final 5m of this 15m.
  if(which!=='hour'){
    const t5=t+600,m5=box.WXBTC5M[t5];
    if(m5&&existsSync(fileFor('WXBTC5M',t5))){
      quarters++;
      const b5=loadBook('WXBTC5M',t5,0,300),b15=loadBook('WXBTC15M',t,600,200);
      const basis=Math.log(m5.open)-Math.log(mean60(t5)),S=u=>px(t5+u)*Math.exp(basis);
      for(const v of variants.filter(v=>v.pair==='quarter')){
        const x=scan({traded:b5,oracle:b15,grid:range(30,180,5),S,kO:l.open,kT:m5.open,M:v.M});
        if(x)rows[v.name].push({...x,t:t5,at:t5+x.s+1,up:m5.up,settled:t5+360});
      }
    }else if(m5)missingFiles++;
  }
}

// Protocol 9 account for any market length: decision time `at`, fill 5 or 10 s later.
function replay(list,start,end,{delay=5,extra=0}={}){
  const weeks=(end-start)/WEEK,pnl=Array(weeks).fill(0),counts=pnl.slice(),profits=[],pending=[],losses=new Map();
  const refused={noQuote:0,depth:0,price:0,drift:0},blocks={daily:0,funding:0};
  let cash=INITIAL,signals=0,wins=0,spent=0;
  const settle=until=>{while(pending.length&&pending[0].at<=until){const p=pending.shift();cash+=p.profit;
    if(p.profit<0){const d=Math.floor(p.at/DAY);losses.set(d,(losses.get(d)||0)-p.profit);}
    profits.push(p.profit/UNIT);pnl[p.i]+=p.profit;counts[p.i]++;wins+=Number(p.profit>0);}};
  for(const r of list.toSorted((a,b)=>a.at-b.at)){
    if(r.at<start||r.at>=end)continue;
    signals++;settle(r.at);
    const issue0=quoteProblem(r.q);if(issue0){refused[issue0]++;continue;}
    const reserved=(pending.length+1)*RESERVE;
    if(cash<reserved){blocks.funding++;continue;}
    if((losses.get(Math.floor(r.at/DAY))||0)+reserved>LIMIT){blocks.daily++;continue;}
    const e=delay===5?r.five:r.ten,issue=quoteProblem(e,extra);
    if(issue){refused[issue]++;continue;}
    if(e.ask>r.q.ask*1.03+1e-12){refused.drift++;continue;}
    const price=worst(e.ask,extra);spent+=price;
    const correct=(r.side==='yes')===r.up;
    pending.push({at:r.settled,i:Math.floor((r.at-start)/WEEK),profit:(correct?Math.floor(UNIT/price):0)-RESERVE});
    pending.sort((a,b)=>a.at-b.at);
  }
  settle(Infinity);
  const trades=profits.length;
  return {...stats(pnl.map(x=>x/UNIT),counts,profits),signals,trades,wins,lossRate:trades?(trades-wins)/trades:null,refused,blocks,
    averagePrice:trades?spent/trades:null,endingCash:cash/UNIT};
}
const score=(v,a,b)=>({base:replay(rows[v.name],a,b),stress:replay(rows[v.name],a,b,{extra:.01}),slow:replay(rows[v.name],a,b,{delay:10})});
const run=variants.filter(v=>which==='all'||v.pair===which);
const design=run.map(v=>({name:v.name,signals:rows[v.name].length,meanEdge:rows[v.name].reduce((a,r)=>a+r.edge,0)/Math.max(1,rows[v.name].length),design:score(v,START,SPLIT)}));
const screen=({base,stress})=>base.trades>=60&&base.mean>0&&stress.mean>0&&base.ex5>0;
const finalists=design.filter(x=>screen(x.design)).sort((a,b)=>b.design.stress.t-a.design.stress.t).slice(0,3);
// Finalists are chosen across all six variants, so later scoring runs only with every pair present.
const later=(which!=='all'?[]:finalists).map(x=>{const test=score(run.find(v=>v.name===x.name),SPLIT,END),{base,stress,slow}=test;
  const pass=base.trades>=60&&stress.mean>0&&slow.mean>0&&stress.t>2.4&&base.ex5>0&&stress.signP!=null&&stress.signP<=.05/3&&
    [base,stress,slow].every(r=>r.blocks.funding===0);
  return {name:x.name,test,pass,family:pass&&stress.signP<=.05/25};});
console.log({hours,quarters,missingFiles});
const f=x=>(x>=0?'+':'')+x.toFixed(2);
for(const x of design){const {base:b,stress:s,slow:w}=x.design;
  console.log(x.name.padEnd(26),'sig',x.signals,'edge',x.meanEdge.toFixed(3),'n',b.trades,'lost',((b.lossRate||0)*100).toFixed(0)+'%','avg',(b.averagePrice??0).toFixed(3),
    'wk',f(b.mean),'+1¢',f(s.mean),'10s',f(w.mean),'ex5',f(b.ex5),'t',s.t.toFixed(2));}
for(const x of later){const {base:b,stress:s,slow:w}=x.test;
  console.log('LATER',x.name,'n',b.trades,'wk',f(b.mean),'+1¢',f(s.mean),'10s',f(w.mean),'ex5',f(b.ex5),'t',s.t.toFixed(2),'p',s.signP,'→',x.pass?'PASS':'fail',x.family?'(family pass)':'');}
if(which==='all')writeFileSync('research/books/shared.json',serialize({tier:'historical_displayed_book',prereg:'research/books/SHARED.md',
  periods:[START,SPLIT,END],coverage:{hours,quarters,missingFiles},design,finalists:finalists.map(x=>x.name),later}));
