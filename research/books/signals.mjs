import {intent, sum, worst} from './ledger.mjs';
const side=d=>d>0?'yes':'no';
export const gaussian=z=>{
  const t=1/(1+.2316419*Math.abs(z));
  const r=.3989422804014327*Math.exp(-z*z/2)*t*(.319381530+t*(-.356563782+t*(1.781477937+t*(-1.821255978+1.330274429*t))));
  return z===0?.5:z>0?1-r:r;
};
export const sd=xs=>{
  if(xs.length<2||!xs.every(Number.isFinite))return NaN;
  const mean=sum(xs)/xs.length;
  return Math.sqrt(sum(xs.map(x=>(x-mean)**2))/(xs.length-1));
};

export function fundingRanks(raw){
  const history=raw.toSorted((a,b)=>a.time-b.time);
  const ranks=new Map();
  for(let i=168;i<history.length;i++){
    const row=history[i], prior=history.slice(i-168,i),premium=+row.premium;
    if(!Number.isFinite(premium)||Math.floor(row.time/3600000)-Math.floor(prior[0].time/3600000)!==168)
      throw Error('Invalid or discontinuous funding sample');
    const rank=sum(prior.map(f=>+f.premium<premium?1:+f.premium===premium?.5:0))/168;
    ranks.set(Math.floor(row.time/3600000),{time:row.time,rank,d:rank<=.1?-1:rank>=.9?1:0});
  }
  return decisionSec=>{
    const available=1000*(decisionSec-60),hour=Math.floor(available/3600000);
    const now=ranks.get(hour), f=now?.time<=available?now:ranks.get(hour-1);
    if(!f||f.time>available||available-f.time>=3600000)return null;
    return f;
  };
}
function fair(px,t,s){
  // Each one-second Binance close stamped u belongs to [u,u+1).
  const opening=sum(Array.from({length:60},(_,j)=>px(t-60+j)))/60;
  const last=t+s;
  const sigma=sd(Array.from({length:30},(_,k)=>Math.log(px(last-k*60)/px(last-(k+1)*60))));
  const recent=Math.sqrt(sum(Array.from({length:120},(_,k)=>Math.log(px(last-k)/px(last-k-1))**2))/2);
  if(!(sigma>0&&recent/sigma>.5&&recent/sigma<2&&opening>0&&px(last)>0))return null;
  return gaussian(Math.log(px(last)/opening)/(sigma*Math.sqrt((900-s-1-40)/60)));
}
export function marketSignals(book,t,px,funding){
  const entries={};
  function put(name,s,d){
    if(!entries[name])entries[name]=d?intent(book,s,side(d)):null;
  }
  for(const s of [120,360]){
    const f=funding(t+s+1);
    for(const first of [true,false])for(const sign of [-1,1]){
      const active=f&&(!first||t%3600===0);
      put('funding-'+(first?'first':'all')+'-'+s+(sign>0?'-follow':'-fade'),s,active?sign*f.d:0);
    }
  }
  for(const s of [120,300,480]){
    const b=book[s],y=b?.yes,n=b?.no;
    const Y=y?.ask*y?.askQty,N=n?.ask*n?.askQty;
    const scarce=Y>0&&N>0?(Y>=2*N?-1:N>=2*Y?1:0):0;
    const p=b&&b.spread<=.02+1e-12?fair(px,t,s):null;
    for(const sign of [1,-1])put('depth-'+s+(sign>0?'-follow':'-fade'),s,sign*scarce);
    for(const edge of [.05,.10]){
      let d=0;
      if(p!=null){
        const a=p-worst(y.ask),c=1-p-worst(n.ask);
        if(Math.max(a,c)>=edge)d=a>=c?1:-1;
      }
      put('outside-'+s+'-'+edge,s,d);
    }
  }
  for(const family of ['recovery','stall']){
    for(const sign of [1,-1]){
      const name=family+(sign>0?'-follow':'-fade');
      entries[name]=null;
      for(let s=60;s<=590;s+=5){
        const b=book[s];if(!b||b.spread>.02+1e-12)continue;
        let d;
        if(family==='recovery'){
          const a=book[s-10];
          if(!a||a.spread<.05-1e-12||Math.abs(b.mid-a.mid)<.03)continue;
          d=Math.sign(b.mid-a.mid);
        }else{
          const a=book[s-15];if(!a)continue;
          const move=Math.log(px(t+s)/px(t+s-15)),prior=Math.log(px(t+s-15)/px(t+s-25));
          d=Math.sign(move);
          if(!(Math.abs(move)>=.0004&&d*prior>0&&d*(b.mid-a.mid)<=.01))continue;
        }
        put(name,s,d*sign);
        if(entries[name])break;
      }
    }
  }
  if(Object.keys(entries).length!==24)throw Error('Signal count changed');
  return entries;
}
