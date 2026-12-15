// Pre-registration 4: last 5 minutes vs the Chainlink 60 s TWAP settlement. 8 variants, design
// 15 Jun–14 Sep, top 3 tested once on 14 Sep–14 Dec. node research/late-twap.mjs
import {readFileSync,writeFileSync} from 'node:fs';
import {account} from './account-late.mjs';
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
  p.win=[];
  let agree=0,n=0;const openErr=[],closeErr=[];
  for(let t=p.start;t<p.start+13*604800;t+=900){
    const L=late[t],o=out[t];if(!L||!o||!(L.open>0))continue;
    const b=Buffer.from(L.p,'base64'),a=new Int16Array(b.buffer,b.byteOffset,301),w=new Float64Array(301).fill(NaN);
    let last=NaN,age=99;for(let i=0;i<=300;i++){if(a[i]>0){last=a[i]/1e4;age=0;}else age++;w[i]=age<=3?last:NaN;}
    const rawOpen=mean(t-59,t),basis=L.open/rawOpen,sig=sigma30(t+600)/Math.sqrt(60),K=L.open;
    if(!(basis>0)||!(sig>0))continue;
    const S=s=>basis*px(t+s);
    // TWAP fair value at second s (Pre-registration 4).
    const fair=new Float64Array(301).fill(NaN);let acc=0;
    for(let s=600;s<=895;s++){
      const St=S(s);if(!(St>0))continue;
      if(s>840)acc+=St;
      if(s<840)fair[s-600]=Phi(Math.log(St/K)/(sig*Math.sqrt(900-s-40)));
      else{const k=s-840,r=900-s,M=(acc+r*St)/60;fair[s-600]=r===0?(M>=K?1:0):Phi(Math.log(M/K)/((r/60)*sig*Math.sqrt(r/3)));}
    }
    const twapClose=basis*mean(t+841,t+900);
    if(twapClose>0&&L.close>0){n++;agree+=((twapClose>=K)===o.up);closeErr.push(Math.abs(twapClose-L.close));openErr.push(Math.abs(rawOpen-L.open));}
    p.win.push({t,w,fair,up:o.up,settled:o.settled});
  }
  const md=x=>{const s=[...x].sort((a,b)=>a-b);return s[s.length>>1];};
  p.proxy={windows:n,outcomeAgreement:agree/n,medianCloseErrorUSD:md(closeErr),medianRawOpenGapUSD:md(openErr)};
  console.log(p.key,p.proxy);
}
const variants=[];
for(const [lab,lo,hi] of [['600–834 s',600,834],['840–890 s',840,890]])for(const g of [3,5,8,12])
  variants.push({name:`TWAP gap ≥${g}pt ${lab}`,g,lo,hi});
function rows(p,v,extra,L=5){
  const res=[];
  for(const x of p.win){
    for(let s=v.lo;s<=v.hi&&s+L<=895;s++){
      const f=x.fair[s-600],wp=x.w[s-600];if(!Number.isFinite(f)||!(wp>0))continue;
      const gap=f-wp;if(Math.abs(gap)<v.g/100)continue;
      const side=gap>0?'UP':'DOWN',fill=x.w[s+L-600];if(!(fill>0))continue;
      const price=((side==='UP'?fill:1-fill)+.01+extra/100)/.97;if(price<.15||price>.95)continue;
      res.push({at:(x.t+s+L)*1000,win:x.t*1000,price,side,reason:'eligible',label:{side:x.up?'UP':'DOWN',finalized:true,settledAt:x.settled*1000}});
      break;
    }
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
const design=variants.map(v=>{
  const r={name:v.name,...score(D,x=>rows(D,v,x)),L10:score(D,x=>rows(D,v,x,10)).c1};
  console.log(`${r.name.padEnd(26)} ${String(r.wins+'W/'+r.losses+'L').padEnd(10)} +1c ${r.c1.toFixed(2).padStart(6)}/wk t ${r.t1.toFixed(2).padStart(5)} ex5 ${r.ex5.toFixed(2)} dd ${r.drawdown.toFixed(1)} | L10 ${r.L10.toFixed(2)}`);
  return r;
});
const finalists=design.filter(r=>r.c1>0).sort((a,b)=>b.t1-a.t1).slice(0,3);
const tests=finalists.map(f=>{const v=variants.find(x=>x.name===f.name),r={name:f.name,...score(T,x=>rows(T,v,x)),L10:score(T,x=>rows(T,v,x,10)).c1};
  r.pass=r.t1>2.4&&r.c1>0&&r.ex5>0;return r;});
console.log('\nFINALISTS:',finalists.map(f=>f.name+' t '+f.t1.toFixed(2)).join(' | ')||'none');
for(const r of tests)console.log('TEST',r.name,`${r.wins}W/${r.losses}L +1c ${r.c1.toFixed(2)}/wk t ${r.t1.toFixed(2)} ex5 ${r.ex5.toFixed(2)} L10 ${r.L10.toFixed(2)} →`,r.pass?'PASS':'fail');
// Diagnostics: Brier World vs TWAP fair value; World calibration at second 870.
const brier=periods.map(p=>({period:p.label,...Object.fromEntries([660,780,860,880].map(s=>{let bw=0,bf=0,n=0;
  for(const x of p.win){const wp=x.w[s-600],f=x.fair[s-600];if(!(wp>0)||!Number.isFinite(f))continue;bw+=(wp-x.up)**2;bf+=(f-x.up)**2;n++;}
  return [s,{world:bw/n,fair:bf/n,n}];}))}));
const calib=periods.map(p=>{const bins=Array.from({length:10},()=>({n:0,p:0,y:0}));
  for(const x of p.win){const wp=x.w[270];if(!(wp>0))continue;const b=bins[Math.min(9,Math.floor(wp*10))];b.n++;b.p+=wp;b.y+=x.up;}
  return {period:p.label,bins:bins.map((b,i)=>({bin:`${i*10}–${i*10+10}`,n:b.n,price:b.n?b.p/b.n:null,rate:b.n?b.y/b.n:null}))};});
for(const b of brier)console.log('Brier',b.period,[660,780,860,880].map(s=>`${s}s W ${b[s].world.toFixed(4)} F ${b[s].fair.toFixed(4)}`).join(' | '));
for(const c of calib)console.log('Calib 870s',c.period,c.bins.filter(b=>b.n>=20).map(b=>`${(b.price*100).toFixed(0)}→${(b.rate*100).toFixed(0)} (${b.n})`).join(' '));
writeFileSync('backtestlate.json',JSON.stringify({tier:'chart_proxy',prereg:'research/PREREG-EDGE.md#pre-registration-4',limit:LIMIT,latency:5,band:[.15,.95],
  periods:periods.map(p=>p.label),proxy:periods.map(p=>({period:p.label,...p.proxy})),design,finalists:finalists.map(f=>f.name),tests,brier,calib},
  (_,v)=>typeof v==='number'?+v.toFixed(5):v)+'\n');
