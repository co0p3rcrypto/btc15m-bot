// Pre-registration 8: invented structural strategies. node research/invented.mjs
// Family 1 nested-window box, family 2 volatility shock, family 3 round-number barrier.
import {readFileSync,writeFileSync} from 'node:fs';
const T0=1780272000,sum=x=>x.reduce((a,b)=>a+b,0);
const f32=f=>{const b=readFileSync(f);return new Float32Array(b.buffer,b.byteOffset,b.length/4);};
const C=f32('research/data/btc1s-close.f32'),px=t=>C[t-T0];
const J=f=>JSON.parse(readFileSync('research/data/'+f));
const HS={WXBTC15M:.005,WXBTC5M:.004,WXBTC60M:.0017};
const entry=(q,hs,extra=0)=>(q+hs+.01+extra)/.97;
const decode=(b64,n)=>{const b=Buffer.from(b64,'base64'),a=new Int16Array(b.buffer,b.byteOffset,n),v=new Float64Array(n).fill(NaN);
  let last=NaN,age=99;for(let i=0;i<n;i++){if(a[i]>0){last=a[i]/1e4;age=0;}else age++;v[i]=age<=3?last:NaN;}return v;};
const stats=x=>{const n=x.length,m=n?sum(x)/n:0,sd=n>1?Math.sqrt(sum(x.map(v=>(v-m)**2))/(n-1)):1;return {n,net:m,t:n>1&&sd>0?m/(sd/Math.sqrt(n)):0};};
const yes=r=>r===true||r==='yes';

// ---------- data ----------
const late={...J('world-late-oos.json'),...J('world-late-is.json')};
const out={...J('world-oos.json'),...J('world-is.json')};
const w1={};for(const f of ['world1s-oos.json','world1s-is.json'])for(const [t,b] of Object.entries(J(f)))w1[t]=b;
const box=J('world-box.json');
const lateP={};const lp=t=>lateP[t]??=late[t]?.p?decode(late[t].p,301):null;
const w1P={};const wp=t=>w1P[t]??=w1[t]?decode(w1[t],601):null;

// ---------- family 1: nested box ----------
const B_START=Date.UTC(2026,6,8)/1000,B_SPLIT=Date.UTC(2026,9,22)/1000,B_END=Date.UTC(2026,11,14)/1000;
// Do not score a partially downloaded archive, including missing keys in otherwise valid JSON.
for (const [series,step,offset] of [['WXBTC5M',900,600],['WXBTC60M',3600,0]]) {
  for(let t=B_START+offset;t<B_END;t+=step){
    if(!Object.hasOwn(box[series],t))throw Error('Incomplete history '+series+' '+t);
    const m=box[series][t];
    if(m&&(!(m.open>0&&m.close>0)||m.up!==(m.close>=m.open)))throw Error('Invalid outcome '+series+' '+t);
  }
}
const boxVariants=[...[30,60,120,180].map(c=>({family:'Nested box',name:`15m / 5m box · 5m second ${c}`,pair:'A',c})),
  ...[60,180,300,480].map(c=>({family:'Nested box',name:`60m / 15m box · 15m second ${c}`,pair:'B',c}))];
const diag={A:{n:0,mis:[],inconsistent:0},B:{n:0,mis:[],inconsistent:0}};
function boxTrades(v,from,to,extra=0,record=false){
  const xs=[];
  if(v.pair==='A'){
    for(let t=Math.ceil(from/900)*900;t<to;t+=900){
      const L=late[t],I=box.WXBTC5M?.[t+600],P=lp(t);if(!L||!I||!P||!(L.open>0)||!(I.open>0)||L.open===I.open)continue;
      const p15=P[v.c],p5=I.p[[30,60,120,180].indexOf(v.c)];if(!(p15>0&&p15<1&&p5>0&&p5<1))continue;
      const outerUp=yes(L.result),innerUp=I.up;
      const [q1,w1_,q2,w2]=I.open>L.open?[p15,outerUp,1-p5,!innerUp]:[1-p15,!outerUp,p5,innerUp];
      xs.push(w1_+w2-entry(q1,HS.WXBTC15M,extra)-entry(q2,HS.WXBTC5M,extra));
      if(record){diag.A.n++;diag.A.mis.push(w1_+w2-q1-q2);if(!w1_&&!w2)diag.A.inconsistent++;}
    }
  }else{
    for(let h=Math.ceil(from/3600)*3600;h<to;h+=3600){
      const O=box.WXBTC60M?.[h],t=h+2700,L=late[t],P=wp(t);if(!O||!L||!P||!(O.open>0)||!(L.open>0)||O.open===L.open)continue;
      const p60=O.p[[60,180,300,480].indexOf(v.c)],p15=P[v.c];if(!(p60>0&&p60<1&&p15>0&&p15<1))continue;
      const outerUp=O.up,innerUp=yes(L.result);
      const [q1,w1_,q2,w2]=L.open>O.open?[p60,outerUp,1-p15,!innerUp]:[1-p60,!outerUp,p15,innerUp];
      xs.push(w1_+w2-entry(q1,HS.WXBTC60M,extra)-entry(q2,HS.WXBTC15M,extra));
      if(record){diag.B.n++;diag.B.mis.push(w1_+w2-q1-q2);if(!w1_&&!w2)diag.B.inconsistent++;}
    }
  }
  return xs;
}

// ---------- families 2 and 3: single-window rules on WXBTC15M ----------
const D_START=Date.UTC(2026,5,15,8,30)/1000,D_SPLIT=1789374600,D_END=D_SPLIT+13*604800;
for(let t=D_START;t<D_END;t+=900){
  const l=late[t],o=out[t];
  if(!l||!o||!w1[t]||!['yes','no'].includes(l.result)||yes(l.result)!==o.up||
      !(l.open>0&&l.close>0)||o.up!==(l.close>=l.open))throw Error('BTC15 coverage or label error '+t);
}
const single=[];
for(const R of ['≥2','≥3','≤0.5'])for(const m of [3,5,7])for(const side of ['favourite','underdog'])
  single.push({family:'Volatility shock',name:`σ ratio ${R} · minute ${m} · ${side}`,type:'vol',R,m,side});
for(const L of [250,500,1000])for(const m of [3,5,7])
  single.push({family:'Round-number barrier',name:`$${L} level between spot and strike · minute ${m}`,type:'round',L,m});
const sd=(a,b)=>{const r=[];for(let t=a+1;t<=b;t++){const x=px(t-1),y=px(t);if(x>0&&y>0)r.push(Math.log(y/x));}
  if(r.length<20)return NaN;const m=sum(r)/r.length;return Math.sqrt(sum(r.map(v=>(v-m)**2))/(r.length-1));};
const meanPx=(a,b)=>{let s=0,n=0;for(let t=a;t<=b;t++){const v=px(t);if(v>0){s+=v;n++;}}return n?s/n:NaN;};
const cache={};
function features(t,m){
  const k=t+':'+m;if(k in cache)return cache[k];
  const L=late[t],P=wp(t),o=out[t];if(!L||!P||!o||!(L.open>0))return cache[k]=null;
  const s=t+60*m,ratio=sd(s-120,s)/sd(s-1920,s-120),basis=L.open/meanPx(t-59,t),spot=basis*px(s);
  return cache[k]={p0:P[60*m],fill:P[60*m+5],up:o.up,K:L.open,ratio,spot};
}
function singleTrades(v,from,to,extra=0){
  const xs=[];
  for(let t=Math.ceil((from-D_START)/900)*900+D_START;t<to;t+=900){
    const f=features(t,v.m);if(!f||!(f.p0>0&&f.p0<1)||!(f.fill>0&&f.fill<1))continue;
    let side;
    if(v.type==='vol'){
      if(!(f.ratio>0))continue;
      const ok=v.R==='≥2'?f.ratio>=2:v.R==='≥3'?f.ratio>=3:f.ratio<=.5;if(!ok)continue;
      const fav=f.p0>=.5?'UP':'DOWN';side=v.side==='favourite'?fav:fav==='UP'?'DOWN':'UP';
    }else{
      if(!(f.spot>0))continue;
      const lo=Math.min(f.spot,f.K),hi=Math.max(f.spot,f.K),lvl=Math.ceil((lo+5)/v.L)*v.L;
      if(!(lvl<=hi-5)||f.spot===f.K)continue;
      side=f.spot>f.K?'UP':'DOWN';
    }
    const q=side==='UP'?f.fill:1-f.fill;if(q<.15||q>.70)continue;
    const won=side==='UP'?f.up:!f.up;
    xs.push((won?1:0)-entry(q,HS.WXBTC15M,extra));
  }
  return xs;
}

// ---------- selection and the one-shot test ----------
const families=[
  {name:'Nested box',variants:boxVariants,run:boxTrades,design:[B_START,B_SPLIT],test:[B_SPLIT,B_END],label:{design:'8 Jul – 22 Oct 2026',test:'22 Oct – 14 Dec 2026'}},
  {name:'Volatility shock',variants:single.filter(v=>v.type==='vol'),run:singleTrades,design:[D_START,D_SPLIT],test:[D_SPLIT,D_END],label:{design:'15 Jun – 14 Sep 2026',test:'14 Sep – 14 Dec 2026'}},
  {name:'Round-number barrier',variants:single.filter(v=>v.type==='round'),run:singleTrades,design:[D_START,D_SPLIT],test:[D_SPLIT,D_END],label:{design:'15 Jun – 14 Sep 2026',test:'14 Sep – 14 Dec 2026'}}];
const result=families.map(F=>{
  const design=F.variants.map(v=>({...v,design:stats(F.run(v,...F.design,0,F.name==='Nested box'&&v.c===(v.pair==='A'?60:180)))}));
  const candidates=design.filter(v=>v.design.net>0&&v.design.t>2).sort((a,b)=>b.design.t-a.design.t);
  const tested=candidates.slice(0,3).map(v=>{const test=stats(F.run(v,...F.test)),c1=stats(F.run(v,...F.test,.01));
    const statisticalPass=test.t>2.4&&test.net>0&&c1.net>0;
    // Pair B cannot pass until a separate, prospective three-day spread check exists.
    return {...v,test,c1,statisticalPass,spreadCheckPending:v.pair==='B',pass:statisticalPass&&v.pair!=='B'};});
  return {family:F.name,dates:F.label,variants:design.length,design,candidates:candidates.map(v=>v.name),tested};
});
const d=k=>{const x=diag[k],s=stats(x.mis);return {boxes:x.n,mispricing:s.net,t:s.t,inconsistent:x.inconsistent};};
const diagnostics={pairA:d('A'),pairB:d('B')};
for(const r of result){
  console.log(`\n${r.family} · ${r.variants} variants · candidates ${r.candidates.length}`);
  for(const v of r.design)console.log(`  ${v.name.padEnd(48)} n ${String(v.design.n).padStart(5)} net ${(v.design.net*100).toFixed(2).padStart(6)}¢ t ${v.design.t.toFixed(2)}`);
  for(const v of r.tested)console.log(`  TEST ${v.name} n ${v.test.n} net ${(v.test.net*100).toFixed(2)}¢ t ${v.test.t.toFixed(2)} +1¢ ${(v.c1.net*100).toFixed(2)}¢ → ${v.pass?'PASS':'fail'}`);
}
console.log('\nbox diagnostics (design, middle checkpoint):',JSON.stringify(diagnostics));
const strip=({type,pair,c,R,m,side,L,...v})=>v;
writeFileSync('research/backtestinvented.json',JSON.stringify({tier:'chart_proxy',prereg:'research/PREREG-EDGE.md#pre-registration-8',
  units:'CASH per unit payout on each leg, before account limits. Not a one-dollar stake simulation.',
  restriction:'Pair A violates five minutes remaining. Both pairs assume simultaneous legs. Chart data cannot verify either offer.',
  excluded:'In a prior sample of 108 live snapshots the two asks never summed below $1. This is not a structural guarantee.',
  families:result.map(r=>({...r,design:r.design.map(strip),tested:r.tested.map(strip)})),diagnostics},
  (_,v)=>typeof v==='number'?+v.toFixed(5):v)+'\n');
