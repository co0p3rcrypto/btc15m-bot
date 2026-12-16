import {loadBook,quality,readData} from './archive.mjs';
import {worst,quoteProblem,START,END} from './ledger.mjs';

const group=()=>({windows:0,compared:0,sameSecond:0,tooSmall:0,grossSeconds:0,grossWindows:0,
  grossRetained:0,afterCosts:0,costWindows:0,costRetained:0,minSum:null,minTotal:null});
export function evaluatePairs(a,b,firstSide,secondSide,counters) {
  counters.windows++;
  let firstGross=-1, firstNet=-1;
  function snapshot(s){
    const left=a[s],right=b[s];
    if(!left||!right||left.slot!==right.slot)return null;
    const q1=left[firstSide],q2=right[secondSide];
    if(!(q1.ask*q1.askQty>=1&&q2.ask*q2.askQty>=1))return null;
    const gross=q1.ask+q2.ask;
    const total=quoteProblem(q1)||quoteProblem(q2)?null:worst(q1.ask)+worst(q2.ask)+.02;
    return {gross,total};
  }
  for(let s=30;s<=594;s++){
    if(!a[s]||!b[s])continue;
    counters.sameSecond++;
    if(a[s].slot!==b[s].slot)continue;
    const p=snapshot(s);
    if(!p){counters.tooSmall++;continue;}
    counters.compared++;
    counters.minSum=Math.min(counters.minSum??Infinity,p.gross);
    if(p.gross<1-1e-10){
      counters.grossSeconds++;
      if(firstGross<0)firstGross=s;
    }
    if(p.total==null)continue;
    counters.minTotal=Math.min(counters.minTotal??Infinity,p.total);
    if(p.total<1-1e-10){
      counters.afterCosts++;
      if(firstNet<0)firstNet=s;
    }
  }
  if(firstGross>=0){
    counters.grossWindows++;
    if(snapshot(firstGross+5)?.gross<1-1e-10)counters.grossRetained++;
  }
  if(firstNet>=0){
    counters.costWindows++;
    const total=snapshot(firstNet+5)?.total;
    if(total!=null&&total<1-1e-10)counters.costRetained++;
  }
}

export function pairStudy(){
  const {WXBTC60M:hourly,WXBTC5M:five}=readData('world-box.json');
  const q=quality(),single=group(),hour=group();
  const diag=()=>({pairs:0,differentClose:0,doubleLoss:0,equalStrike:0});
  const settlement={five:diag(),hour:diag()};
  function check(x,l,c){
    if(!x||!l)return;
    c.pairs++;
    if(x.close!==l.close)c.differentClose++;
    if(x.open===l.open)c.equalStrike++;
    if(x.open<l.open&&!x.up&&l.up||x.open>l.open&&x.up&&!l.up)c.doubleLoss++;
  }
  const observe=(t,book,label)=>{
    if(t<START||t>=END)throw Error('Unexpected window');
    evaluatePairs(book,book,'yes','no',single);
    check(five[t+600],label,settlement.five);
    const h=t-2700,m=hourly[h];
    if(!m)return;
    check(m,label,settlement.hour);
    if(m.open===label.open)return;
    const outer=loadBook('WXBTC60M',h,2700,600,q);
    const lower=m.open<label.open;
    evaluatePairs(outer,book,lower?'yes':'no',lower?'no':'yes',hour);
  };
  return {observe,report:{single,hour,settlement,hourQuality:q}};
}
