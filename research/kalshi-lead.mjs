// Pre-registration 2, section A: Kalshi KXBTC15M (read-only public data) as a lead signal for
// trades on World WXBTC15M. 12 variants, design 15 Jun–14 Sep, top 3 tested once on 14 Sep–14 Dec.
// node research/kalshi-lead.mjs
import {readFileSync,writeFileSync} from 'node:fs';
import {account} from '../p61.mjs';
const LIMIT=1.25,W=604800000,T0=1780272000,L=5,sum=x=>x.reduce((a,b)=>a+b,0);
const f32=f=>{const b=readFileSync(f);return new Float32Array(b.buffer,b.byteOffset,b.length/4);};
const C=f32('research/data/btc1s-close.f32'),px=t=>C[t-T0];
const invPhi=p=>{ // Acklam approximation
  const a=[-39.6968302866538,220.946098424521,-275.928510446969,138.357751867269,-30.6647980661472,2.50662827745924],
  b=[-54.4760987982241,161.585836858041,-155.698979859887,66.8013118877197,-13.2806815528857],
  c=[-0.00778489400243029,-0.322396458041136,-2.40075827716184,-2.54973253934373,4.37466414146497,2.93816398269878],
  d=[0.00778469570904146,0.32246712907004,2.445134137143,3.75440866190742],pl=.02425;
  if(p<pl){const x=Math.sqrt(-2*Math.log(p));return (((((c[0]*x+c[1])*x+c[2])*x+c[3])*x+c[4])*x+c[5])/((((d[0]*x+d[1])*x+d[2])*x+d[3])*x+1);}
  if(p>1-pl){const x=Math.sqrt(-2*Math.log(1-p));return -(((((c[0]*x+c[1])*x+c[2])*x+c[3])*x+c[4])*x+c[5])/((((d[0]*x+d[1])*x+d[2])*x+d[3])*x+1);}
  const x=p-.5,r=x*x;return (((((a[0]*r+a[1])*r+a[2])*r+a[3])*r+a[4])*r+a[5])*x/(((((b[0]*r+b[1])*r+b[2])*r+b[3])*r+b[4])*r+1);
};
const Phi=z=>{const t=1/(1+.2316419*Math.abs(z)),y=t*(.319381530+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));
  const v=1-Math.exp(-z*z/2)/Math.sqrt(2*Math.PI)*y;return z>=0?v:1-v;};
const sigma30=t=>{const r=[];for(let j=30;j>=1;j--){const a=px(t-60*(j+1)-(t%60)),b=px(t-60*j-(t%60));if(a>0&&b>0)r.push(Math.log(b/a));}
  const m=sum(r)/r.length;return Math.sqrt(sum(r.map(x=>(x-m)**2))/(r.length-1));};
const archive=(await import('../../Spotter-T3/research/audit/rows.mjs')).inputs;
const periods=[{key:'oos',label:'15 Jun – 14 Sep 2026 (design)',start:Date.UTC(2026,5,15,8,30)/1000,
                 strikes:JSON.parse(readFileSync('research/data/strikes-oos.json'))},
               {key:'is',label:'14 Sep – 14 Dec 2026 (test)',start:1789374600,
                 strikes:Object.fromEntries(archive.contracts.map(c=>[c.t,c.strike]))}];
const cover={};
for(const p of periods){
  p.out=JSON.parse(readFileSync(`research/data/world-${p.key}.json`));
  p.k=JSON.parse(readFileSync(`research/data/kalshi-${p.key}.json`));
  const raw=JSON.parse(readFileSync(`research/data/world1s-${p.key}.json`));
  p.w1={};
  for(const [t,b64] of Object.entries(raw)){
    const b=Buffer.from(b64,'base64'),a=new Int16Array(b.buffer,b.byteOffset,601),v=new Float64Array(601).fill(NaN);
    let last=NaN,age=99;
    for(let i=0;i<=600;i++){if(a[i]>0){last=a[i]/1e4;age=0;}else age++;v[i]=age<=3?last:NaN;}
    p.w1[t]=v;
  }
  // Strike-adjusted Kalshi probability at each minute end (index = minute), NaN when unusable.
  p.adj={};let n=0,agree=0,both=0,diffs=[];
  for(let t=p.start;t<p.start+13*604800;t+=900){
    const k=p.k[t],Kw=p.strikes[t],o=p.out[t];if(!k||!(Kw>0)||!(k.strike>0))continue;
    const sig=sigma30(t+60),arr=new Float64Array(11).fill(NaN);
    for(const [sec,bid,ask] of k.bars){const m=Math.round(sec/60);if(sec!==m*60||m<1||m>10)continue;
      if(!(bid>0)||!(ask>0)||ask<bid||ask-bid>.05)continue;
      const mid=Math.min(.99,Math.max(.01,(bid+ask)/2)),tau=(900-sec)/60;
      arr[m]=Phi(invPhi(mid)+Math.log(k.strike/Kw)/(sig*Math.sqrt(tau)));}
    p.adj[t]=arr;n++;diffs.push(Math.abs(k.strike-Kw));
    if(o&&(k.result==='yes'||k.result==='no')){both++;if((k.result==='yes')===o.up)agree++;}
  }
  diffs.sort((a,b)=>a-b);
  cover[p.key]={windows:n,outcomeAgreement:agree/both,medianStrikeGap:diffs[diffs.length>>1],p90StrikeGap:diffs[Math.floor(diffs.length*.9)]};
  console.log(p.key,cover[p.key]);
}
const variants=[];
for(const g of [3,5,8])for(const [lab,lo,hi] of [['1–4',1,4],['5–9',5,9],['1–9',1,9]])
  variants.push({family:'Gap',name:`Kalshi gap ≥${g}pt min ${lab}`,g,lo,hi,type:1});
for(const g of [3,5,8])variants.push({family:'Lead-lag',name:`Kalshi lead-lag ≥${g}pt`,g,lo:2,hi:9,type:2});
function rows(p,v,extra){
  const out=[];
  for(let t=p.start;t<p.start+13*604800;t+=900){
    const w=p.w1[t],o=p.out[t],a=p.adj[t];if(!w||!o||!a)continue;
    for(let m=v.lo;m<=v.hi;m++){
      const s=60*m;if(s+L>600)break;
      let x;
      if(v.type===1)x=a[m]-w[s];
      else x=(a[m]-a[m-1])-(w[s]-w[s-60]);
      if(!Number.isFinite(x)||Math.abs(x)<v.g/100)continue;
      const side=x>0?'UP':'DOWN',fill=w[s+L];if(!(fill>0))continue;
      const price=((side==='UP'?fill:1-fill)+.01+extra/100)/.97;
      if(price<.15||price>.70)continue;
      out.push({at:(t+s+L)*1000,win:t*1000,price,side,reason:'eligible',label:{side:o.up?'UP':'DOWN',finalized:true,settledAt:o.settled*1000}});
      break;
    }
  }
  return out;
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
  const r={family:v.family,name:v.name,...score(D,x=>rows(D,v,x))};
  console.log(`${r.name.padEnd(28)} ${String(r.wins+'W/'+r.losses+'L').padEnd(10)} +1c ${r.c1.toFixed(2).padStart(6)}/wk t ${r.t1.toFixed(2).padStart(5)} dd ${r.drawdown.toFixed(1)}`);
  return r;
});
const finalists=design.filter(r=>r.c1>0).sort((a,b)=>b.t1-a.t1).slice(0,3);
const tests=finalists.map(f=>{
  const v=variants.find(x=>x.name===f.name),r={name:f.name,family:f.family,...score(T,x=>rows(T,v,x))};
  r.pass=r.t1>2.4&&r.c1>0&&r.ex5>0;return r;
});
console.log('\nFINALISTS:',finalists.map(f=>f.name+' t '+f.t1.toFixed(2)).join(' | ')||'none');
for(const r of tests)console.log('TEST',r.name,`${r.wins}W/${r.losses}L +1c ${r.c1.toFixed(2)}/wk t ${r.t1.toFixed(2)} ex5 ${r.ex5.toFixed(2)} →`,r.pass?'PASS':'fail');
// Diagnostic: does World move toward Kalshi over the next minute? Slope of World change (s+5 → s+60)
// on the gap at s, and on the gap after the fill (to show what is left once latency is paid).
const diag=periods.map(p=>{
  let sxy=0,sxx=0,syy=0,n=0;
  for(let t=p.start;t<p.start+13*604800;t+=900){const w=p.w1[t],a=p.adj[t];if(!w||!a)continue;
    for(let m=1;m<=9;m++){const s=60*m,x=a[m]-w[s+L],y=w[Math.min(600,s+60)]-w[s+L];
      if(!Number.isFinite(x)||!Number.isFinite(y))continue;sxy+=x*y;sxx+=x*x;syy+=y*y;n++;}}
  const b=sxy/sxx,se=Math.sqrt((syy-b*sxy)/(n-1)/sxx);
  return {period:p.label,slope:b,t:b/se,n};
});
console.log('Next-minute World change per point of Kalshi gap:',diag.map(d=>`${d.period}: ${d.slope.toFixed(3)} (t ${d.t.toFixed(1)}, n ${d.n})`).join(' | '));
// Diagnostic: when raw Kalshi and World disagree by ≥5 points (minutes 2, 3, 4, 6), whose price matches World's outcome?
const disagree=periods.map(p=>{
  const b={kalshiHigher:{n:0,world:0,kalshi:0,up:0},kalshiLower:{n:0,world:0,kalshi:0,up:0}};
  for(let t=p.start;t<p.start+13*604800;t+=900){const k=p.k[t],w=p.w1[t],o=p.out[t];if(!k||!w||!o)continue;
    for(const m of [2,3,4,6]){const bar=k.bars.find(x=>x[0]===60*m);if(!bar||!(bar[1]>0)||!(bar[2]>0)||bar[2]-bar[1]>.05)continue;
      const wp=w[60*m+L];if(!(wp>0))continue;const kp=(bar[1]+bar[2])/2,g=kp-wp;
      const x=g>=.05?b.kalshiHigher:g<=-.05?b.kalshiLower:null;if(!x)continue;x.n++;x.world+=wp;x.kalshi+=kp;x.up+=o.up;}}
  for(const x of Object.values(b)){x.world/=x.n;x.kalshi/=x.n;x.up/=x.n;}
  return {period:p.label,...b};
});
for(const d of disagree)console.log(d.period,JSON.stringify(d));
writeFileSync('backtestkalshi.json',JSON.stringify({tier:'chart_proxy',prereg:'research/PREREG-EDGE.md#pre-registration-2',limit:LIMIT,latency:L,
  periods:periods.map(p=>p.label),coverage:cover,design,finalists:finalists.map(f=>f.name),tests,diag,disagree},(_,v)=>typeof v==='number'?+v.toFixed(5):v)+'\n');
