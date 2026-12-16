// Paper replay only. Seconds are UTC epoch seconds, book seconds become usable at their END.
export const WEEK=604800, START=1781512200, SPLIT=1789374600, END=1797237000;
const DAY=86400, INITIAL=23500000, RESERVE=1010000, UNIT=1000000;
export const sum=xs=>xs.reduce((a,b)=>a+b,0);
export const worst=(ask,extra=0)=>(ask+.005+extra)/.97;
export const median=xs=>{const a=xs.toSorted((x,y)=>x-y),n=a.length;return n?(a[n>>1]+a[(n-1)>>1])/2:null;};
export const mark=(book,side)=>book?.[side]??null;
export function quoteProblem(q,extra=0){
  if(!q||!Number.isFinite(q.ask)||!Number.isFinite(q.bid)||!(q.bid>0&&q.ask>=q.bid&&q.ask<1))return 'noQuote';
  if(!(q.askQty>0&&Number.isFinite(q.askQty)&&q.ask*q.askQty>=1))return 'depth';
  const price=worst(q.ask,extra);
  if(!(price>=.15&&price<=.70))return 'price';
  return null;
}

// A fixed signal has one future snapshot per lag. Never replace a refused ticket by a later winner.
export function intent(book,s,side){
  if(!['yes','no'].includes(side)||!Number.isInteger(s)||s<0||s>594)return null;
  const q=mark(book[s],side);
  if(quoteProblem(q))return null;
  return {s,side,q,five:mark(book[s+5],side),ten:mark(book[s+10],side)};
}

export function signP(xs) {
  if (!xs.length || xs.length>16) return null;
  const observed=sum(xs);
  let extreme=0;
  function step(i,x){
    if(i===xs.length){extreme+=Number(x>=observed-1e-10);return;}
    step(i+1,x+xs[i]); step(i+1,x-xs[i]);
  }
  step(0,0);
  return extreme/(2**xs.length);
}

export function stats(weekly,counts,profits) {
  const n=weekly.length,mean=sum(weekly)/n;
  const sem=n<2?null:Math.sqrt(sum(weekly.map(x=>(x-mean)**2))/(n*(n-1)));
  const critical=({9:2.306004,11:2.228139,13:2.178813,26:2.059539})[n];
  const top=profits.filter(x=>x>0).sort((a,b)=>b-a).slice(0,5);
  return {weekly,counts,mean,median:median(weekly),worstWeek:Math.min(...weekly),
    t:sem>0?mean/sem:0,signP:signP(weekly),ci95:critical&&sem>0?[mean-critical*sem,mean+critical*sem]:null,
    losing:weekly.filter(x=>x<0).length,zero:counts.filter(x=>!x).length,target:weekly.filter(x=>x>=6).length,
    ex5:(sum(weekly)-sum(top))/n,net:sum(weekly)};
}

export function replay(rows,start,end,{limit=5,delay=5,extra=0,sideGuard=false,log=null,exclude=null,sale=null}={}){
  if(![5,10].includes(delay)||!(limit>0&&limit<=5)||!(extra>=0&&Number.isFinite(extra))||
    !Number.isInteger((end-start)/WEEK)||end<=start)throw Error('Invalid replay settings');
  const weeks=(end-start)/WEEK, pnl=Array(weeks).fill(0), counts=pnl.slice(), profits=[];
  const blocks={daily:0,funding:0,side:0}, refused={noQuote:0,depth:0,price:0,drift:0,late:0,scenario:0};
  const pending=[], losses=new Map(), last=[];
  let cash=INITIAL, peak=cash, low=cash, minFree=cash, maxDD=0;
  let previous=-Infinity,wins=0,signals=0,spent=0,sales=0,missedSales=0;
  const reserve=sale?1020000:RESERVE;
  function settle(until){
    while(pending.length&&pending[0].at<=until){
      const {at,i,r,price,closed}=pending.shift();
      const day=Math.floor(at/DAY),correct=(r.side==='yes')===r.up;
      const profit=closed?.profit??((correct?Math.floor(UNIT/price):0)-RESERVE);
      const win=profit>0;
      if(profit<0)losses.set(day,(losses.get(day)||0)-profit);
      cash+=profit; peak=Math.max(peak,cash); low=Math.min(low,cash); maxDD=Math.max(maxDD,peak-cash);
      profits.push(profit/UNIT);pnl[i]+=profit;counts[i]++;wins+=Number(win);
      if(log)log.push({t:r.t,s:r.s,side:r.side,price,at,profit:profit/UNIT,win,sold:!!closed});
    }
  }
  for(const r of rows){
    const {t,s,side,q}=r;
    if(t<start||t>=end)continue;
    if(!Number.isSafeInteger(t)||t%900||t<=previous||!Number.isInteger(s)||s<0||
        !['yes','no'].includes(side)||quoteProblem(q))throw Error('Bad or duplicate entry intent');
    previous=t;
    if(typeof r.up!=='boolean'||!Number.isSafeInteger(r.settled)||r.settled<t+960)throw Error('Missing finalized outcome or early release');
    signals++;
    const decision=t+s+1, filledAt=decision+delay;
    if(filledAt>t+600){refused.late++;continue;}
    settle(decision);
    if(sideGuard&&last.length===10&&last.filter(x=>x===side).length>=8){blocks.side++;continue;}
    const reserved=(pending.length+1)*reserve;
    if(cash<reserved){blocks.funding++;continue;}
    if((losses.get(Math.floor(decision/DAY))||0)+reserved>limit*UNIT){blocks.daily++;continue;}
    const execution=delay===5?r.five:r.ten;
    const issue=quoteProblem(execution,extra);
    if(issue){refused[issue]++;continue;}
    if(execution.ask>q.ask*1.03+1e-12){refused.drift++;continue;}
    if(exclude?.(r)){refused.scenario++;continue;}
    const price=worst(execution.ask,extra);
    spent+=price;
    const closed=sale?.(r,price,delay,extra);
    if(sale){if(closed)sales++;else missedSales++;}
    pending.push({at:closed?.at??r.settled,i:Math.floor((t-start)/WEEK),r,price,closed});
    pending.sort((a,b)=>a.at-b.at);
    minFree=Math.min(minFree,cash-pending.length*reserve);
    last.push(side);if(last.length>10)last.shift();
  }
  settle(Infinity);
  const trades=profits.length;
  if(trades+sum(Object.values(blocks))+sum(Object.values(refused))!==signals||cash-INITIAL!==sum(pnl)||minFree<0)throw Error('Accounting mismatch');
  return {...stats(pnl.map(x=>x/UNIT),counts,profits),signals,refused,blocks,trades,wins,losses:trades-wins,sales,missedSales,
    drawdown:maxDD/UNIT,low:low/UNIT,availableLow:minFree/UNIT,averagePrice:trades?spent/trades:null,endingCash:cash/UNIT};
}

export function score(rows,start,end,opts={}){
  const base=replay(rows,start,end,opts);
  const stress=replay(rows,start,end,{...opts,extra:.01});
  const slow=replay(rows,start,end,{...opts,delay:10});
  return {base,stress,slow};
}
export function screen({base,stress}){
  return base.trades>=60&&base.mean>0&&stress.mean>0&&base.ex5>0;
}
export function originalPass({base,stress,slow}){
  return base.trades>=60&&base.ex5>0&&stress.mean>0&&slow.mean>0&&stress.t>2.4&&
    stress.signP!=null&&stress.signP<=.05/3&&[base,stress,slow].every(x=>x.blocks.funding===0);
}
// Three slots per systematic search plus the four fixed post/link tests.
export const FAMILY_SLOTS=7*3+4;
export const qualifies=test=>originalPass(test)&&test.stress.signP<=.05/FAMILY_SLOTS;
export const serialize=result=>JSON.stringify(result,(_,v)=>{
  if(typeof v!=='number')return v;
  if(!Number.isFinite(v))throw Error('Nonfinite output');
  return +v.toFixed(8);
},2)+'\n';
