// Pre-registration 23: Chainlink-Binance basis shift on World's recorded books. Offline only.
// node research/books/basis.mjs
import {writeFileSync} from 'node:fs';
import {START,SPLIT,END,intent,score,screen,originalPass,serialize} from './ledger.mjs';
import {loadBook,outcomes,priceSeries,quality} from './archive.mjs';
const px=priceSeries(),labels=outcomes(),q=quality(),S=120;
const mean60=t=>{let s=0;for(let x=t-60;x<t;x++)s+=px(x);return s/60;};
const rv=t=>{let s=0,n=0;for(let x=t-1800+60;x<=t;x+=60){const r=Math.log(px(x)/px(x-60));s+=r*r;n++;}return Math.sqrt(s/n);};
const basis=new Map();for(const [t,l] of labels)basis.set(t,Math.log(l.open)-Math.log(mean60(t)));
const variants=[.10,.20].map(c=>({name:`basis shift · |z|≥${c}`,c}));
const rows=Object.fromEntries(variants.map(v=>[v.name,[]]));let refused=0,windows=0;
for(let t=START;t<END;t+=900){
  const prev=[];for(let k=1;k<=8;k++){const b=basis.get(t-900*k);if(b!=null)prev.push(b);}
  if(prev.length<8)continue;
  prev.sort((a,b)=>a-b);const bar=(prev[3]+prev[4])/2,z=(basis.get(t)-bar)/(rv(t)*Math.sqrt(13));
  if(!Number.isFinite(z))continue;windows++;
  const hit=variants.filter(v=>Math.abs(z)>=v.c);if(!hit.length)continue;
  const l=labels.get(t),b=loadBook('WXBTC15M',t,0,140,q),side=z>0?'yes':'no',it=intent(b,S,side);
  if(!it){refused++;continue;}
  for(const v of hit)rows[v.name].push({t,...it,up:l.up,settled:l.settled});
}
const design=variants.map(v=>({name:v.name,design:score(rows[v.name],START,SPLIT)}));
const finalists=design.filter(x=>screen(x.design)).sort((a,b)=>b.design.stress.t-a.design.stress.t).slice(0,3);
const later=finalists.map(x=>{const test=score(rows[x.name],SPLIT,END);return {name:x.name,test,pass:originalPass(test)&&test.base.ex5>0,family:originalPass(test)&&test.stress.signP<=.05/25};});
const f=x=>(x>=0?'+':'')+x.toFixed(2);
console.log({windows,refused});
for(const x of design){const {base:b,stress:s,slow:w}=x.design;console.log(x.name.padEnd(22),'n',b.trades,'won',b.wins,'avg',(b.averagePrice??0).toFixed(3),'wk',f(b.mean),'+1¢',f(s.mean),'10s',f(w.mean),'ex5',f(b.ex5),'t',s.t.toFixed(2));}
for(const x of later){const {base:b,stress:s,slow:w}=x.test;console.log('LATER',x.name,'n',b.trades,'wk',f(b.mean),'+1¢',f(s.mean),'10s',f(w.mean),'ex5',f(b.ex5),'t',s.t.toFixed(2),'p',s.signP,'→',x.pass?'PASS':'fail',x.family?'(family)':'');}
writeFileSync('research/books/basis.json',serialize({tier:'historical_displayed_book',prereg:'research/books/BASIS.md',periods:[START,SPLIT,END],windows,design,finalists:finalists.map(x=>x.name),later}));
