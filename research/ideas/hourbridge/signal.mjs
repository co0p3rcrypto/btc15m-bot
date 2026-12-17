// Hourly orders only. The caller exposes the quarter strike but not the hour's outcome.
import {limitOrder} from '../printstudy/benchmark.mjs';
import {worst} from '../../books/ledger.mjs';
const cutoff=.04;
function fairBook(b){
 return !!b&&b.spread<=cutoff&&b.yes.askQty*b.yes.ask>=1&&b.no.askQty*b.no.ask>=1;
}
function related(b){return fairBook(b)&&b.mid>=.05&&b.mid<=.95;}
export function normal(z){
 // Standard normal CDF, absolute error under 8e-8 on real inputs.
 if(z===0)return .5;
 const x=Math.abs(z),u=1/(1+.2316419*x);
 const tail=Math.exp(-x*x/2)/Math.sqrt(2*Math.PI)*u*(.319381530+u*(-.356563782+u*(1.781477937+u*(-1.821255978+u*1.330274429))));
 return z>0?1-tail:tail;
}
export function score(p){
 if(!(p>0&&p<1))return NaN;
 let lo=-8,hi=8;
 for(let i=0;i<38;i++){
  const x=(lo+hi)/2;
  if(normal(x)>p)hi=x;else lo=x;
 }
 return (lo+hi)/2;
}
export function implied(p,local,offset,quarterStrike,hourStrike,sigma){
 const q=900-local-1-40,h=3600-offset-local-1-40;
 if(!(h>0&&q>0&&hourStrike>0&&quarterStrike>0&&sigma>0))return NaN;
 return normal(score(p)*Math.sqrt(q/h)+(offset?Math.log(quarterStrike/hourStrike)/(sigma*Math.sqrt(h/60)):0));
}
function volatility(px,now){
 let v=0;
 for(let j=0;j<30;j++)v+=Math.log(px(now-j*60)/px(now-j*60-60))**2;
 return Math.max(.0001,Math.sqrt(v/30));
}
export function variants(){
 const groups={};
 for(const [name,choices] of Object.entries({opening:[6,10],moving:[6,10],surprise:['jump','slow'],boundary:['same','flip']}))
  for(const choice of choices)for(const sign of [1,-1])for(const c of [0,2])groups[[name,choice,sign,c]]=[];
 return groups;
}
export function signal({t,hour,quarter,strike,open,settled,px}){
 const orders=new Map();
 function trigger(name,choice,s,d){
  if(!d||!fairBook(hour[s]))return;
  for(const sign of [1,-1])for(const c of [0,2]){
   const key=[name,choice,sign,c].join(',');
   if(orders.has(key))continue;
   const side=d*sign>0?'yes':'no';
   const o=limitOrder(t,s,name,side,hour[s],hour[s+5],c/100);
   if(o)orders.set(key,{...o,seconds:3600,series:'WXBTC60M'});
  }
 }
 for(const offset of [0,900,1800]){
  const qt=t+offset,qStrike=open(qt);
  for(const j of [120,300,480,570]){
   const s=offset+j,b=hour[s],q=quarter(qt,j-3);
   if(!fairBook(b)||!related(q)||(!offset&&Math.abs(strike-qStrike)>.01))continue;
   const sigma=offset?volatility(px,t+s-3):1;
   const f=implied(q.mid,j-3,offset,qStrike,strike,sigma);
   for(const threshold of [6,10]){
    const d=f-worst(b.yes.ask)*1.01>=threshold/100?1:1-f-worst(b.no.ask)*1.01>=threshold/100?-1:0;
    trigger(offset?'moving':'opening',threshold,s,d);
   }
  }
  if(!offset)continue;
  const prev=qt-900,prior=quarter(prev,540),ref=hour[offset-360];
  if(related(prior)&&fairBook(ref)){
   for(const elapsed of [120,240]){
    const s=offset+elapsed;
    if(!fairBook(hour[s]))continue;
    const outcome=settled(prev,t+s+1);
    if(outcome==null)continue;
    const surprise=Number(outcome)-prior.mid;
    if(Math.abs(surprise)<.30)continue;
    const d=Math.sign(surprise),shift=d*(hour[s].mid-ref.mid);
    if(shift>=.08)trigger('surprise','jump',s,d);
    if(shift<=.02)trigger('surprise','slow',s,d);
   }
  }
  const x=hour[offset-31],y=hour[offset-1],z=hour[offset+30];
  if([x,y,z].every(fairBook)){
   const before=y.mid-x.mid,after=z.mid-y.mid;
   if(Math.abs(before)>=.04&&Math.abs(after)>=.02)
    trigger('boundary',before*after>0?'same':'flip',offset+30,Math.sign(after));
  }
 }
 return orders;
}
