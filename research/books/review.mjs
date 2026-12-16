// Compare witnessed public swaps with displayed offers. Never substitute someone else's fill for our own.
import {median,sum} from './ledger.mjs';
const summarize=xs=>{
  if(!xs.length)return {n:0};
  const a=xs.toSorted((x,y)=>x-y);
  return {n:a.length,median:median(a),mean:sum(a)/a.length,p10:a[Math.floor(a.length*.1)],p90:a[Math.floor(a.length*.9)],
    withinCent:a.filter(x=>Math.abs(x)<=.01).length,aboveCent:a.filter(x=>x>.01).length};
};
export function witness(){
  const differences={0:[],1:[],3:[],5:[]}, fees=[], sizes=[],asks=[];
  const obs={windows:0,missing:0,noSwaps:0,swaps:0,skipped:0,small:0,smallWindows:0,feesObserved:0,
    frozenTickets:0,nearby:0,atEntry:0,sameSecondBooks:0};
  function observe(tape,book,ref){
    obs.windows++;
    if(tape.missing)obs.missing++;
    if(!tape.missing&&!tape.rows.length)obs.noSwaps++;
    obs.swaps+=tape.rows.length;
    obs.skipped+=tape.skipped;
    let small=false,near=false,exact=false;
    if(ref)obs.frozenTickets++;
    for(const [s,k,paid,qty,,fee] of tape.rows){
      if(s>599||!k.startsWith('buy_')||paid<750000||paid>1250000)continue;
      const side=k==='buy_yes'?'yes':'no',p=paid/qty;
      if(!(p>0&&p<=1))continue;
      small=true;obs.small++;
      if(fee!=null){obs.feesObserved++;fees.push(fee/1e6);}
      sizes.push(paid/1e6);
      if(ref&&ref.side===side){
        if(Math.abs(s-ref.s)<=5)near=true;
        if(s===ref.s)exact=true;
      }
      for(const key of Object.keys(differences)){
        const q=book[s-Number(key)]?.[side];
        if(!q||!(q.askQty*q.ask>=paid/1e6))continue;
        differences[key].push(p-q.ask);
        if(key==='0'){obs.sameSecondBooks++;asks.push(q.ask);}
      }
    }
    obs.smallWindows+=Number(small);obs.nearby+=Number(near);obs.atEntry+=Number(exact);
  }
  return {observe,report:()=>({...obs,tradeMinusOffer:Object.fromEntries(Object.entries(differences).map(([s,v])=>[s,summarize(v)])),
    fees:summarize(fees),medianAsk:median(asks),medianSize:median(sizes)})};
}

// Lock the original chart tickets. Attribute changes to exclusions and prices separately.
// No matched-sample hindsight selection is used to propose additional positions.
export function controlAudit(){
  const slips=[],books=[],all=[],eligible=[],prices=[],marked=[],entry=[];
  const failures={missing:0,depth:0,price:0,drift:0};
  function observe(ref,book,up){
    if(!ref)return;
    const q=book[ref.s]?.[ref.side],later=book[ref.s+5]?.[ref.side];
    all.push(ref.gain);
    const win=(ref.side==='yes')===up;
    const pnl=price=>((win?Math.floor(1e6/price):0)-1010000)/1e6;
    if(Math.abs(pnl(ref.price)-ref.gain)>1e-8)throw Error('Frozen reference mismatch');
    if(!q||!later){failures.missing++;return;}
    if(!(q.ask*q.askQty>=1&&later.ask*later.askQty>=1)){failures.depth++;return;}
    const price=ask=>(ask+.005)/.97;
    if([q.ask,later.ask].some(a=>price(a)<.15||price(a)>.70)){failures.price++;return;}
    if(later.ask>q.ask*1.03+1e-12){failures.drift++;return;}
    eligible.push(ref.gain);
    const chart=ref.price*.97-.01;
    slips.push(later.ask-q.ask);
    books.push(q.ask-chart);
    entry.push(pnl(price(q.ask)));
    prices.push(pnl(price(later.ask)));
    marked.push(pnl(later.ask));
  }
  function report(){
    if(all.length!==sum(Object.values(failures))+eligible.length)throw Error('Misclassified reference');
    return {tickets:all.length,matched:eligible.length,failures,chartAll:sum(all)/13,
      chartMatched:sum(eligible)/13,bookInstantMatched:sum(entry)/13,
      bookFiveSecondsMatched:sum(prices)/13,rawAskFiveSecondsMatched:sum(marked)/13,
      offerMinusChart:summarize(books),fiveSecondMove:summarize(slips)};
  }
  return {observe,report};
}
