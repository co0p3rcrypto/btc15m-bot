// The input tape has no addresses, signatures, redemption results, or wallet balances.
// Swaps wait ten seconds past the end of their block timestamp before use.
import {intent} from './ledger.mjs';
const side=d=>d>0?'yes':'no';
const grid=s=>Math.ceil((s+10)/5)*5;
const recipe=(kind,bound,sign)=>kind+'-'+bound+(sign>0?'-follow':'-fade');
const direction=k=>k==='buy_yes'||k==='sell_no'?1:-1;
export function flowState(){
  const stats=new Map(),awaiting=[];
  function release(now){
    while(awaiting.length&&awaiting[0].at<=now){
      const {orders,up}=awaiting.shift();
      for(const {key,p,d} of orders){
        const v=stats.get(key)??{n:0,sum:0,variance:0};
        v.n++;
        v.sum+=Number((d===1)===up)-p;
        v.variance+=p*(1-p);
        stats.set(key,v);
      }
    }
  }
  function decide(book,t,swaps){
    const entries={},flow=new Float64Array(600),buys=new Float64Array(600),buyN=new Int32Array(600);
    const first=new Map();
    for(const [s,k,paid,qty,key] of swaps){
      if(s>=600)break;
      const d=direction(k);
      flow[s]+=d*paid;
      if(!k.startsWith('buy_'))continue;
      buyN[s]++;buys[s]+=d*paid;
      const p=paid/qty;
      if(!key||s>575||paid<1e6||p<.15||p>.70)continue;
      if(!first.has(key))first.set(key,{s,d,p,key});
      else if(first.get(key).s===s&&first.get(key).d!==d)first.get(key).ambiguous=true;
    }
    const orders=[...first.values()].filter(x=>!x.ambiguous);
    for(const threshold of [10,50,100]){
      const s=flow.findIndex(x=>Math.abs(x)>=threshold*1e6);
      for(const sign of [1,-1])
        entries[recipe('large',threshold,sign)]=s<0?null:intent(book,grid(s),side(sign*flow[s]));
    }
    for(const s of [180,360,540]){
      let dollars=0,net=0,n=0;
      for(let i=0;i<=s-10;i++){net+=buys[i];n+=buyN[i];}
      // Sum absolute cash per buy. Opposite buys in one block are not erased.
      for(const [at,k,paid] of swaps){if(at>s-10)break;if(k.startsWith('buy_'))dollars+=paid;}
      const active=n>=3&&dollars>0&&Math.abs(net)>=.75*dollars&&net*(book[s]?.mid-.5)<0;
      for(const sign of [1,-1])entries[recipe('crowd',s,sign)]=active?intent(book,s,side(sign*net)):null;
    }
    for(const minimum of [10,50])for(const sign of [1,-1]){
      const name=recipe('absorbed',minimum,sign);
      entries[name]=null;
      for(let s=75;s<=590;s+=5){
        let net=0;for(let i=s-69;i<=s-10;i++)net+=flow[i];
        const move=book[s-10]?.mid-book[s-70]?.mid;
        if(!(Math.abs(net)>=minimum*1e6&&net*move<=0))continue;
        entries[name]=intent(book,s,side(net*sign));
        if(entries[name])break;
      }
    }
    const repeated={};
    for(const minimum of [30,100])for(const sign of [1,-1])repeated[recipe('prior',minimum,sign)]=new Map();
    for(const order of orders){
      const {s,d,key}=order;
      release(t+grid(s)+1);
      const group=stats.get(key);
      if(!group)continue;
      const z=group.sum/Math.sqrt(group.variance);
      for(const minimum of [30,100])for(const sign of [1,-1]){
        if(group.n<minimum||sign*z<2)continue;
        const m=repeated[recipe('prior',minimum,sign)];
        // Opposite qualified signals observed together cancel regardless of how many signers.
        m.set(grid(s),(m.get(grid(s))??0)|(d*sign>0?1:2));
      }
    }
    for(const [name,m] of Object.entries(repeated)){
      entries[name]=null;
      for(const [s,flags] of m){
        if(flags===3)continue;
        entries[name]=intent(book,s,flags===1?'yes':'no');
        if(entries[name])break;
      }
    }
    if(Object.keys(entries).length!==20)throw Error('Flow variant count');
    return {orders,entries};
  }
  function schedule(orders,up,settled){
    if(!Number.isSafeInteger(settled)||typeof up!=='boolean')throw Error('A final label is required');
    if(!orders.length)return;
    awaiting.push({at:settled,orders,up});
    awaiting.sort((a,b)=>a.at-b.at);
  }
  return {decide,schedule};
}
