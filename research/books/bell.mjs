// Pre-registration 19: scheduled volatility on World's recorded books. Offline only.
// node research/books/bell.mjs
import {writeFileSync} from 'node:fs';
import {START,SPLIT,END,worst,intent,score,screen,originalPass,serialize} from './ledger.mjs';
import {loadBook,outcomes,priceSeries,quality} from './archive.mjs';
const Phi=x=>{const t=1/(1+.2316419*Math.abs(x)),d=.3989422804014327*Math.exp(-x*x/2),
  p=d*t*(.31938153+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));return x>0?1-p:p;};

const px=priceSeries(),labels=outcomes(),q=quality();
const HOLIDAYS=new Set(['2026-06-19','2026-07-03','2026-09-07','2026-11-26']);
const ny=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',weekday:'short'});
function nyParts(t){const p=Object.fromEntries(ny.formatToParts(new Date(t*1000)).map(x=>[x.type,x.value]));return p;}
export function usOpen(t){const p=nyParts(t);return p.hour==='09'&&p.minute==='30'&&!['Sat','Sun'].includes(p.weekday)&&!HOLIDAYS.has(`${p.year}-${p.month}-${p.day}`);}
const rv=(a,b)=>{let s=0,n=0;for(let x=a+60;x<=b;x+=60){const r=Math.log(px(x)/px(x-60));s+=r*r;n++;}return Math.sqrt(s/n);};
const mean60=t=>{let s=0;for(let x=t-60;x<t;x++)s+=px(x);return s/60;};
const weekend=t=>[0,6].includes(new Date(t*1000).getUTCDay());
// Rolling slot ratio from windows already closed before t: same UTC slot, same day class, previous 20 such days.
const history=new Map();
function slotRatio(t){
  const k=(t%86400)+(weekend(t)?'w':'d'),past=history.get(k)??[];
  if(past.length<10)return null;
  const a=past.slice(-20).toSorted((x,y)=>x-y);return (a[(a.length-1)>>1]+a[a.length>>1])/2;
}
function record(t){const r=rv(t,t+900)/rv(t-1800,t);if(Number.isFinite(r)){const k=(t%86400)+(weekend(t)?'w':'d');(history.get(k)??history.set(k,[]).get(k)).push(r);}}

const variants=[...[60,120,240].map(s=>({name:`US open · underdog · s${s}`,kind:'open',s})),
  ...[120,300].map(s=>({name:`seasonal fair · r≥1.3 · s${s}`,kind:'season',s}))];
const rows=Object.fromEntries(variants.map(v=>[v.name,[]])),refusedAtSignal=Object.fromEntries(variants.map(v=>[v.name,0]));
let openWindows=0,seasonWindows=0;
const pendingRecord=[];
for(let t=START-21*86400;t<END;t+=900){
  // Release ratios only for windows closed by now (close + 1 s), never the current one.
  while(pendingRecord.length&&pendingRecord[0]+900<=t){record(pendingRecord.shift());}
  pendingRecord.push(t);
  if(t<START)continue;
  const l=labels.get(t),isOpen=usOpen(t),r=slotRatio(t),isSeason=r!=null&&r>=1.3;
  if(!isOpen&&!isSeason)continue;
  const b=loadBook('WXBTC15M',t,0,610,q);
  if(isOpen)openWindows++;if(isSeason)seasonWindows++;
  for(const v of variants){
    let side=null;
    if(v.kind==='open'&&isOpen){
      const x=b[v.s];if(!x)continue;
      side=x.yes.ask<=x.no.ask?'yes':'no';
      if(!(worst(x[side].ask)>=.15&&worst(x[side].ask)<=.45))continue;
    }else if(v.kind==='season'&&isSeason){
      const x=b[v.s];if(!x)continue;
      const sig=rv(t-1800,t),mins=(900-40-(v.s+1))/60,w=sig*r*Math.sqrt(mins);
      if(!(w>0))continue;
      const fy=Phi(Math.log(px(t+v.s)/mean60(t))/w),ey=fy-worst(x.yes.ask)-.01,en=1-fy-worst(x.no.ask)-.01;
      side=ey>=en?'yes':'no';if(Math.max(ey,en)<.05)continue;
    }else continue;
    const it=intent(b,v.s,side);
    if(!it){refusedAtSignal[v.name]++;continue;}
    rows[v.name].push({t,...it,up:l.up,settled:l.settled});
  }
}
const design=variants.map(v=>({name:v.name,signals:rows[v.name].length,refusedAtSignal:refusedAtSignal[v.name],design:score(rows[v.name],START,SPLIT)}));
const finalists=design.filter(x=>screen(x.design)).sort((a,b)=>b.design.stress.t-a.design.stress.t).slice(0,3);
const later=finalists.map(x=>{const test=score(rows[x.name],SPLIT,END);return {name:x.name,test,pass:originalPass(test)&&test.base.ex5>0,family:originalPass(test)&&test.stress.signP<=.05/25};});
const f=x=>(x>=0?'+':'')+x.toFixed(2);
console.log({openWindows,seasonWindows,quality:q});
for(const x of design){const {base:b,stress:s,slow:w}=x.design;
  console.log(x.name.padEnd(28),'sig',x.signals,'n',b.trades,'won',b.wins,'avg',(b.averagePrice??0).toFixed(3),'wk',f(b.mean),'+1¢',f(s.mean),'10s',f(w.mean),'ex5',f(b.ex5),'t',s.t.toFixed(2));}
for(const x of later){const {base:b,stress:s,slow:w}=x.test;
  console.log('LATER',x.name,'n',b.trades,'won',b.wins,'wk',f(b.mean),'+1¢',f(s.mean),'10s',f(w.mean),'ex5',f(b.ex5),'t',s.t.toFixed(2),'p',s.signP,'→',x.pass?'PASS':'fail',x.family?'(family)':'');}
writeFileSync('research/books/bell.json',serialize({tier:'historical_displayed_book',prereg:'research/books/BELL.md',
  note:'Slot ratios need at least 10 prior same-class days (fewer than 20 exist early in the design period).',
  periods:[START,SPLIT,END],openWindows,seasonWindows,design,finalists:finalists.map(x=>x.name),later}));
