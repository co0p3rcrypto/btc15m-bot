// Hourly payout floor, event level (diagnostic for protocol 9, carry item 1). Offline only.
// First second per hour where BTC60M + final BTC15M asks on the paying sides cost under $1 after
// (ask + 0.5¢)/0.97 + 1¢ per leg, with $1 displayed size on both legs and the same slot.
// Also prices the same pair 5 s later (the bot's delay). node research/books/floor-events.mjs
import {writeFileSync} from 'node:fs';
import {loadBook,readData,outcomes} from './archive.mjs';
import {worst,quoteProblem,START,END,serialize} from './ledger.mjs';
const {WXBTC60M:hourly}=readData('world-box.json'),labels=outcomes(),events=[];
let pairs=0,sameClose=0,doubleLoss=0;
for(let t=START;t<END;t+=900){
  if(t%3600!==2700)continue;
  const h=t-2700,m=hourly[h],l=labels.get(t);if(!m)continue;
  pairs++;if(m.close===l.close)sameClose++;
  const lower=m.open<l.open;
  if(m.open!==l.open&&(lower?!m.up&&l.up:m.up&&!l.up))doubleLoss++;
  if(m.open===l.open)continue;
  const outer=loadBook('WXBTC60M',h,2700,600),inner=loadBook('WXBTC15M',t);
  const s1=lower?'yes':'no',s2=lower?'no':'yes';
  const snap=s=>{const a=outer[s],b=inner[s];if(!a||!b||a.slot!==b.slot)return null;const q1=a[s1],q2=b[s2];
    if(!(q1.ask*q1.askQty>=1&&q2.ask*q2.askQty>=1)||quoteProblem(q1)||quoteProblem(q2))return null;
    return {a1:q1.ask,a2:q2.ask,size1:q1.ask*q1.askQty,size2:q2.ask*q2.askQty,total:worst(q1.ask)+worst(q2.ask)+.02};};
  for(let s=30;s<=594;s++){
    const p=snap(s);if(!p||p.total>=1)continue;
    const later=s+5<=599?snap(s+5):null;
    const pay=(lower?Number(m.up)+Number(!l.up):Number(!m.up)+Number(l.up));
    events.push({hour:h,s,...p,total5:later?.total??null,pay,profit:pay-p.total,profit5:later&&later.total<1?pay-later.total:null});
    break;
  }
}
const at5=events.filter(e=>e.profit5!=null);
const report={tier:'historical_displayed_book',period:[START,END],pairs,sameClose,doubleLoss,events,
  summary:{hours:events.length,at5:at5.length,profit:events.reduce((a,e)=>a+e.profit,0),profit5:at5.reduce((a,e)=>a+e.profit5,0),
    lastEvent:events.at(-1)?.hour??null,lastAt5:at5.at(-1)?.hour??null}};
writeFileSync('research/books/floor-events.json',serialize(report));
console.log(report.summary,{pairs,sameClose,doubleLoss});
