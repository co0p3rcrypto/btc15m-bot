// Pre-registration 6: opening minute vs the TWAP strike. 8 variants, design 15 Jun–14 Sep, top 3 tested
// once on 14 Sep–14 Dec. node research/open-twap.mjs
import {readFileSync,writeFileSync} from 'node:fs';
import {account} from '../p61.mjs';
const LIMIT=1.25,W=604800000,T0=1780272000,sum=x=>x.reduce((a,b)=>a+b,0);
const f32=f=>{const b=readFileSync(f);return new Float32Array(b.buffer,b.byteOffset,b.length/4);};
const C=f32('research/data/btc1s-close.f32'),px=t=>C[t-T0];
const Phi=z=>{if(z>8)return 1;if(z<-8)return 0;const t=1/(1+.2316419*Math.abs(z)),y=t*(.319381530+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));
  const v=1-Math.exp(-z*z/2)/Math.sqrt(2*Math.PI)*y;return z>=0?v:1-v;};
const sigma30=t=>{const r=[];for(let j=30;j>=1;j--){const a=px(t-60*(j+1)-(t%60)),b=px(t-60*j-(t%60));if(a>0&&b>0)r.push(Math.log(b/a));}
  const m=sum(r)/r.length;return Math.sqrt(sum(r.map(x=>(x-m)**2))/(r.length-1));};
const mean=(a,b)=>{let s=0,n=0;for(let t=a;t<=b;t++){const v=px(t);if(v>0){s+=v;n++;}}return n?s/n:NaN;};
const periods=[{key:'oos',label:'15 Jun – 14 Sep 2026 (design)',start:Date.UTC(2026,5,15,8,30)/1000},
               {key:'is',label:'14 Sep – 14 Dec 2026 (test)',start:1789374600}];
for(const p of periods){
  const out=JSON.parse(readFileSync(`research/data/world-${p.key}.json`)),late=JSON.parse(readFileSync(`research/data/world-late-${p.key}.json`));
  const raw=JSON.parse(readFileSync(`research/data/world1s-${p.key}.json`));
  p.win=[];
  for(let t=p.start;t<p.start+13*604800;t+=900){
    const L=late[t],o=out[t],b64=raw[t];if(!L||!o||!b64||!(L.open>0))continue;
    const b=Buffer.from(b64,'base64'),a=new Int16Array(b.buffer,b.byteOffset,601),w=new Float64Array(601).fill(NaN);
    let last=NaN,age=99;for(let i=0;i<=600;i++){if(a[i]>0){last=a[i]/1e4;age=0;}else age++;w[i]=age<=3?last:NaN;}
    const basis=L.open/mean(t-59,t),sig=sigma30(t)/Math.sqrt(60),K=L.open;if(!(basis>0)||!(sig>0))continue;
    const fair=new Float64Array(61).fill(NaN);
    for(let s=0;s<=60;s++){const St=basis*px(t+s);if(St>0)fair[s]=Phi(Math.log(St/K)/(sig*Math.sqrt(900-s-40)));}
    p.win.push({t,w,fair,up:o.up,settled:o.settled});
  }
  console.log(p.key,'windows',p.win.length);
}
const variants=[];
for(const [lab,lo,hi] of [['5–30 s',5,30],['31–59 s',31,59]])for(const g of [3,5,8,12])variants.push({name:`Open gap ≥${g}pt ${lab}`,g,lo,hi});
function rows(p,v,extra,L=5){
  const res=[];
  for(const x of p.win)for(let s=v.lo;s<=v.hi;s++){
    const f=x.fair[s],wp=x.w[s];if(!Number.isFinite(f)||!(wp>0))continue;
    const gap=f-wp;if(Math.abs(gap)<v.g/100)continue;
    const side=gap>0?'UP':'DOWN',fill=x.w[s+L];if(!(fill>0))continue;
    const price=((side==='UP'?fill:1-fill)+.01+extra/100)/.97;if(price<.15||price>.70)continue;
    res.push({at:(x.t+s+L)*1000,win:x.t*1000,price,side,reason:'eligible',label:{side:x.up?'UP':'DOWN',finalized:true,settledAt:x.settled*1000}});
    break;
  }
  return res;
}
function score(p,make){
  const start=p.start*1000,end=start+13*W,g=[];
  const {recent,...a}=account(make(0),start,end,Infinity,LIMIT,(r,x)=>g.push(x));
  const c1=account(make(1),start,end,Infinity,LIMIT);
  const m=c1.pnl/13,sd=Math.sqrt(sum(c1.weekly.map(v=>(v-m)**2))/12)||1e-9;
  const top=g.filter(x=>x>0).sort((x,y)=>y-x);
  return {wins:a.wins,losses:a.losses,trades:a.trades,mean:a.pnl/13,c1:m,t1:m/(sd/Math.sqrt(13)),drawdown:a.drawdown,low:a.low,
    losing:a.weekly.filter(x=>x<0).length,ex5:(a.pnl-sum(top.slice(0,5)))/13,weekly:a.weekly,weekly1:c1.weekly};
}
const [D,T]=periods;
const design=variants.map(v=>{const r={name:v.name,...score(D,x=>rows(D,v,x)),L10:score(D,x=>rows(D,v,x,10)).c1};
  console.log(`${r.name.padEnd(24)} ${String(r.wins+'W/'+r.losses+'L').padEnd(10)} +1c ${r.c1.toFixed(2).padStart(6)}/wk t ${r.t1.toFixed(2).padStart(5)} ex5 ${r.ex5.toFixed(2)} | L10 ${r.L10.toFixed(2)}`);return r;});
const finalists=design.filter(r=>r.c1>0).sort((a,b)=>b.t1-a.t1).slice(0,3);
const tests=finalists.map(f=>{const v=variants.find(x=>x.name===f.name),r={name:f.name,...score(T,x=>rows(T,v,x)),L10:score(T,x=>rows(T,v,x,10)).c1};
  r.pass=r.t1>2.4&&r.c1>0&&r.ex5>0;return r;});
console.log('\nFINALISTS:',finalists.map(f=>f.name+' t '+f.t1.toFixed(2)).join(' | ')||'none');
for(const r of tests)console.log('TEST',r.name,`${r.wins}W/${r.losses}L +1c ${r.c1.toFixed(2)}/wk t ${r.t1.toFixed(2)} ex5 ${r.ex5.toFixed(2)} L10 ${r.L10.toFixed(2)} →`,r.pass?'PASS':'fail');
// Diagnostic: how far World sits from the TWAP fair value at seconds 5, 15, 30, 59 (median absolute gap, points).
const gaps=periods.map(p=>({period:p.label,...Object.fromEntries([5,15,30,59].map(s=>{const g=p.win.map(x=>Math.abs(x.fair[s]-x.w[s])).filter(Number.isFinite).sort((a,b)=>a-b);return [s,g[g.length>>1]*100];}))}));
console.log(gaps);
writeFileSync('backtestopen.json',JSON.stringify({tier:'chart_proxy',prereg:'research/PREREG-EDGE.md#pre-registration-6',limit:LIMIT,latency:5,
  periods:periods.map(p=>p.label),design,finalists:finalists.map(f=>f.name),tests,gaps},(_,v)=>typeof v==='number'?+v.toFixed(5):v)+'\n');
