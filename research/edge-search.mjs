// Pre-registered edge search (research/PREREG-EDGE.md). 43 variants, design 15 Jun–14 Sep,
// top 3 by weekly t at +1¢ tested once on 14 Sep–14 Dec. node research/edge-search.mjs
import {readFileSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {account} from '../p61.mjs';
import {mrRows} from './gradeA-mr.mjs';
const q=createRequire(import.meta.url)('../quant-core.cjs');
const LIMIT=1.25,W=604800000,T0=1780272000,sum=x=>x.reduce((a,b)=>a+b,0);
const f32=f=>{const b=readFileSync(f);return new Float32Array(b.buffer,b.byteOffset,b.length/4);};
const C=f32('research/data/btc1s-close.f32'),F=f32('research/data/btc1s-flow.f32');
const px=t=>C[t-T0],fl=t=>F[t-T0];
const invPhi=p=>{ // Acklam approximation
  const a=[-39.6968302866538,220.946098424521,-275.928510446969,138.357751867269,-30.6647980661472,2.50662827745924],
  b=[-54.4760987982241,161.585836858041,-155.698979859887,66.8013118877197,-13.2806815528857],
  c=[-0.00778489400243029,-0.322396458041136,-2.40075827716184,-2.54973253934373,4.37466414146497,2.93816398269878],
  d=[0.00778469570904146,0.32246712907004,2.445134137143,3.75440866190742],pl=.02425;
  if(p<pl){const x=Math.sqrt(-2*Math.log(p));return (((((c[0]*x+c[1])*x+c[2])*x+c[3])*x+c[4])*x+c[5])/((((d[0]*x+d[1])*x+d[2])*x+d[3])*x+1);}
  if(p>1-pl){const x=Math.sqrt(-2*Math.log(1-p));return -(((((c[0]*x+c[1])*x+c[2])*x+c[3])*x+c[4])*x+c[5])/((((d[0]*x+d[1])*x+d[2])*x+d[3])*x+1);}
  const x=p-.5,r=x*x;return (((((a[0]*r+a[1])*r+a[2])*r+a[3])*r+a[4])*r+a[5])*x/(((((b[0]*r+b[1])*r+b[2])*r+b[3])*r+b[4])*r+1);
};
const phi=z=>Math.exp(-z*z/2)/Math.sqrt(2*Math.PI);
const sigma30=t=>{const r=[];for(let j=30;j>=1;j--){const a=px(t-60*(j+1)-(t%60)),b=px(t-60*j-(t%60));if(a>0&&b>0)r.push(Math.log(b/a));}
  const m=sum(r)/r.length;return Math.sqrt(sum(r.map(x=>(x-m)**2))/(r.length-1));};
const periods=[{key:'oos',label:'15 Jun – 14 Sep 2026 (design)',start:Date.UTC(2026,5,15,8,30)/1000},
               {key:'is',label:'14 Sep – 14 Dec 2026 (test)',start:1789374600}];
for(const p of periods){
  p.out=JSON.parse(readFileSync(`research/data/world-${p.key}.json`));
  const raw=JSON.parse(readFileSync(`research/data/world1s-${p.key}.json`));
  p.w1={};
  for(const [t,b64] of Object.entries(raw)){
    const b=Buffer.from(b64,'base64'),a=new Int16Array(b.buffer,b.byteOffset,601),v=new Float64Array(601).fill(NaN);
    let last=NaN,age=99;
    for(let i=0;i<=600;i++){if(a[i]>0){last=a[i]/1e4;age=0;}else age++;v[i]=age<=3?last:NaN;}
    p.w1[t]=v;
  }
}
// ---------- families 1–4: second-resolution signals ----------
const fam=[];
for(const k of [5,10,20,30])for(const x of [3,5,8])fam.push({family:'Lead-lag',name:`Lead-lag k${k}s ≥${x}bp`,k,x,type:1});
for(const k of [5,10,30])for(const g of [2,4,6])fam.push({family:'Delta gap',name:`Delta gap k${k}s ≥${g}pt`,k,g,type:2});
for(const k of [10,30])for(const y of [5,8,12])fam.push({family:'Overshoot',name:`World overshoot k${k}s ≥${y}pt`,k,y,type:3});
for(const k of [10,30])for(const qq of [.99,.95])fam.push({family:'Taker flow',name:`Taker flow k${k}s top ${Math.round((1-qq)*100)}%`,k,qq,type:4});
// Flow thresholds from the design period only.
{
  const D=periods[0];
  for(const v of fam.filter(v=>v.type===4)){
    const xs=[];
    for(let t=D.start;t<D.start+13*604800;t+=900)for(let s=60;s<=600;s+=7){let a=0;for(let i=0;i<v.k;i++)a+=fl(t+s-i);xs.push(Math.abs(a));}
    xs.sort((a,b)=>a-b);v.th=xs[Math.floor(xs.length*v.qq)];
  }
}
function signal(v,t,w,s,sig){
  const p0=w[s],pk=w[s-v.k];if(!(p0>0)||!(pk>0))return null;
  const dW=p0-pk,bp=1e4*Math.log(px(t+s)/px(t+s-v.k));
  if(v.type===1){const d=Math.sign(bp);if(Math.abs(bp)<v.x||d*dW>0)return null;return d>0?'UP':'DOWN';}
  if(v.type===2){const tau=(900-s)/60,pred=phi(invPhi(Math.min(.999,Math.max(.001,pk))))*(bp/1e4)/(sig*Math.sqrt(tau)),gap=pred-dW;
    if(Math.abs(gap)<v.g/100)return null;return gap>0?'UP':'DOWN';}
  if(v.type===3){const d=Math.sign(dW);if(Math.abs(dW)<v.y/100||d*bp>=1)return null;return d>0?'DOWN':'UP';}
  let a=0;for(let i=0;i<v.k;i++)a+=fl(t+s-i);
  if(Math.abs(a)<v.th)return null;const d=Math.sign(a);if(d*dW>0)return null;return d>0?'UP':'DOWN';
}
function secRows(p,v,L,extra){
  const rows=[];
  for(let t=p.start;t<p.start+13*604800;t+=900){
    const w=p.w1[t],o=p.out[t];if(!w||!o)continue;
    const sig=v.type===2?sigma30(t+60):0;
    for(let s=Math.max(60,v.k);s+L<=600;s++){
      const side=signal(v,t,w,s,sig);if(!side)continue;
      const fill=w[s+L];if(!(fill>0))continue;
      const price=((side==='UP'?fill:1-fill)+.01+extra/100)/.97;
      if(price<.15||price>.70)continue;
      rows.push({at:(t+s+L)*1000,win:t*1000,price,side,reason:'eligible',label:{side:o.up?'UP':'DOWN',finalized:true,settledAt:o.settled*1000}});
      break; // first eligible signal per window (account also enforces one per window)
    }
  }
  return rows;
}
// ---------- families 5–7: Grade A control variants ----------
const OFFS=s=>s; // World second index
function gaCalls(p){
  const d=JSON.parse(readFileSync(`research/data/gradeA-${p.key}-all.json`));
  return d.calls.map(c=>{const w=p.w1[c.t];return {...c,yes:w?.[c.minute*60+7],prev:w?.[c.minute*60+7-60]};}).filter(c=>c.yes>0&&c.prev>0);
}
const hour=c=>new Date((c.t+c.minute*60)*1000).getUTCHours(),dow=c=>new Date(c.t*1000).getUTCDay();
const gaVariants=[
  ['Grade A minutes 1–3',c=>c.minute<=3],['Grade A minutes 4–6',c=>c.minute>=4&&c.minute<=6],
  ['Grade A minutes 7–10',c=>c.minute>=7],['Grade A minutes 1–10',()=>true],
  ['Grade A 00–08 UTC',c=>c.minute in{2:1,3:1,4:1,6:1}&&hour(c)<8],['Grade A 08–13 UTC',c=>c.minute in{2:1,3:1,4:1,6:1}&&hour(c)>=8&&hour(c)<13],
  ['Grade A 13–21 UTC',c=>c.minute in{2:1,3:1,4:1,6:1}&&hour(c)>=13&&hour(c)<21],['Grade A 21–24 UTC',c=>c.minute in{2:1,3:1,4:1,6:1}&&hour(c)>=21],
  ['Grade A weekdays',c=>c.minute in{2:1,3:1,4:1,6:1}&&dow(c)%6!==0],['Grade A weekends',c=>c.minute in{2:1,3:1,4:1,6:1}&&dow(c)%6===0],
  ['Grade A low volatility',(c,med)=>c.minute in{2:1,3:1,4:1,6:1}&&c.vol<=med],['Grade A high volatility',(c,med)=>c.minute in{2:1,3:1,4:1,6:1}&&c.vol>med]];
for(const p of periods){p.ga=gaCalls(p);for(const c of p.ga)c.vol=sigma30(c.t+c.minute*60);}
const volMedian=(()=>{const v=periods[0].ga.map(c=>c.vol).filter(Number.isFinite).sort((a,b)=>a-b);return v[v.length>>1];})();
// ---------- scoring ----------
function score(p,make){
  const start=p.start*1000,end=start+13*W,g=[];
  const {recent,...a}=account(make(0),start,end,Infinity,LIMIT,(r,x)=>g.push(x));
  const c1=account(make(1),start,end,Infinity,LIMIT);
  const m=c1.pnl/13,sd=Math.sqrt(sum(c1.weekly.map(v=>(v-m)**2))/12)||1e-9;
  const top=g.filter(x=>x>0).sort((x,y)=>y-x);
  return {wins:a.wins,losses:a.losses,trades:a.trades,mean:a.pnl/13,c1:m,t1:m/(sd/Math.sqrt(13)),drawdown:a.drawdown,low:a.low,
    losing:a.weekly.filter(x=>x<0).length,ex5:(a.pnl-sum(top.slice(0,5)))/13,weekly:a.weekly,weekly1:c1.weekly};
}
const variants=[
  ...fam.map(v=>({...v,make:(p,L=5)=>x=>secRows(p,v,L,x)})),
  ...gaVariants.map(([name,fn])=>({family:'Grade A',name,make:p=>x=>mrRows(p.ga.filter(c=>fn(c,volMedian)),x)}))];
console.log('variants',variants.length);
const [D,T]=periods;
const design=variants.map(v=>{
  const r={family:v.family,name:v.name,...score(D,v.make(D))};
  if(v.type)r.L2=score(D,v.make(D,2)).c1;
  console.log(`${r.name.padEnd(30)} ${String(r.wins+'W/'+r.losses+'L').padEnd(10)} +1c ${r.c1.toFixed(2).padStart(6)}/wk t ${r.t1.toFixed(2).padStart(5)} dd ${r.drawdown.toFixed(1)}${r.L2!=null?' | L2s '+r.L2.toFixed(2):''}`);
  return r;
});
const finalists=design.filter(r=>r.c1>0).sort((a,b)=>b.t1-a.t1).slice(0,3);
const tests=finalists.map(f=>{
  const v=variants.find(x=>x.name===f.name),r={name:f.name,family:f.family,...score(T,v.make(T))};
  r.pass=r.t1>2.4&&r.c1>0&&r.ex5>0;
  return r;
});
console.log('\nFINALISTS (design t at +1¢):',finalists.map(f=>f.name+' t '+f.t1.toFixed(2)).join(' | ')||'none');
for(const r of tests)console.log('TEST',r.name,`${r.wins}W/${r.losses}L +1c ${r.c1.toFixed(2)}/wk t ${r.t1.toFixed(2)} ex5 ${r.ex5.toFixed(2)} →`,r.pass?'PASS':'fail');
// Diagnostic: how fast World absorbs BTC moves. Regression slope of World change (s→s+5) on BTC bp change over earlier 5s blocks.
const lag=[];
for(const j of [0,5,10,15,20,30,45,60]){
  let sxy=0,sxx=0,n=0;
  for(let t=D.start;t<D.start+13*604800;t+=900){const w=D.w1[t];if(!w)continue;
    for(let s=90;s+5<=600;s+=5){const dw=w[s+5]-w[s];const b=1e4*Math.log(px(t+s-j)/px(t+s-j-5));if(!Number.isFinite(dw)||!Number.isFinite(b))continue;sxy+=dw*b;sxx+=b*b;n++;}}
  lag.push({lagSeconds:j,slope:sxy/sxx*100,n});
}
console.log('World response (points per bp) to a BTC move j seconds earlier:',lag.map(l=>`${l.lagSeconds}s ${l.slope.toFixed(3)}`).join(' | '));
writeFileSync('backtestedge.json',JSON.stringify({tier:'chart_proxy',prereg:'research/PREREG-EDGE.md',limit:LIMIT,latency:5,
  periods:periods.map(p=>p.label),design,finalists:finalists.map(f=>f.name),tests,lag},(_,v)=>typeof v==='number'?+v.toFixed(5):v)+'\n');
