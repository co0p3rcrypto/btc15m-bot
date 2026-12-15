// Calibration of World WXBTC15M prices and a pre-registered fair-value test (2026-12-15).
// Fair value P(up) = Φ(ln(S/K) / (σ1m·√minutesLeft)), σ1m = stdev of the last L closed 1m log returns
// (Coinbase BTC-USD), S = last closed 1m close, K = World strike. Checkpoints: every window, minutes
// 2, 3, 4, 6; World chart price 8s later; cost (mid + 1¢ + extra)/0.97; band 15–70¢; first per window;
// $1 stake, $1.25 daily limit. Design N ∈ {3,5,8}¢ and L ∈ {30,60} on 15 Jun–14 Sep only (best +1¢),
// score once on 14 Sep–14 Dec. Grade A combination uses a fixed threshold of 0 (no tuning).
// Pass bar: positive in both periods at +1¢, pooled t > 2, positive without the top 5 wins.
// node research/fairvalue.mjs
import {readFileSync,writeFileSync} from 'node:fs';
import zlib from 'node:zlib';
import {createRequire} from 'node:module';
import {account} from '../p61.mjs';
import {mrRows} from './gradeA-mr.mjs';
const {normCDF}=createRequire(import.meta.url)('../quant-core.cjs');
const LIMIT=1.25,W=604800000,sum=x=>x.reduce((a,b)=>a+b,0);
const gz=f=>JSON.parse(zlib.gunzipSync(readFileSync(f))).rows;
const close=new Map();
for(const f of ['research/data/coinbase-summer.json.gz','../Spotter-T3/research/audit/data/coinbase-btcusd-1m.json.gz'])
  for(const r of gz(f))close.set(r[0],r[4]);
const archive=(await import('../../Spotter-T3/research/audit/rows.mjs')).inputs;
const periods=[
  {key:'oos',label:'15 Jun – 14 Sep 2026',start:Date.UTC(2026,5,15,8,30)/1000,
    strikes:JSON.parse(readFileSync('research/data/strikes-oos.json'))},
  {key:'is',label:'14 Sep – 14 Dec 2026',start:1789374600,
    strikes:Object.fromEntries(archive.contracts.map(c=>[c.t,c.strike]))}];
for(const p of periods){p.world=JSON.parse(readFileSync(`research/data/world-${p.key}.json`));}
const OFF=[2,3,4,6].flatMap(m=>[m*60+7,m*60+7-60]);
function sigma(t0,L){
  const r=[];
  for(let k=L;k>=1;k--){const a=close.get(t0-60*(k+1)),b=close.get(t0-60*k);if(a>0&&b>0)r.push(Math.log(b/a));}
  if(r.length<L*.8)return NaN;
  const m=sum(r)/r.length;return Math.sqrt(sum(r.map(x=>(x-m)**2))/(r.length-1));
}
// One record per checkpoint with World price, outcome and fair values for both lookbacks.
function checkpoints(p){
  const out=[];
  for(let t=p.start;t<p.start+13*604800;t+=900){
    const w=p.world[t],K=p.strikes[t];if(!w)continue;
    for(const m of [2,3,4,6]){
      const yes=w.p[OFF.indexOf(m*60+7)];if(!(yes>0&&yes<1))continue;
      const t0=t+m*60,S=close.get(t0-60),left=15-m-8/60;
      const fv={};
      for(const L of [30,60]){const s=sigma(t0,L);fv[L]=K>0&&S>0&&s>0?normCDF(Math.log(S/K)/(s*Math.sqrt(left))):NaN;}
      out.push({t,m,yes,up:w.up,settled:w.settled,fv});
    }
  }
  return out;
}
for(const p of periods)p.cps=checkpoints(p);
// Calibration by 5¢ band of the YES price; standard errors clustered by window.
function calibration(cps){
  const bands=[];
  for(let lo=0;lo<1;lo+=.05){
    const g=cps.filter(c=>c.yes>=lo&&c.yes<lo+.05);if(!g.length)continue;
    const byWin=Object.values(Object.groupBy(g,c=>c.t)).map(x=>({p:sum(x.map(c=>c.yes))/x.length,y:x[0].up?1:0}));
    const n=byWin.length,pm=sum(byWin.map(x=>x.p))/n,ym=sum(byWin.map(x=>x.y))/n,se=Math.sqrt(ym*(1-ym)/n)||1e-9;
    bands.push({band:`${Math.round(lo*100)}–${Math.round(lo*100)+5}¢`,checkpoints:g.length,windows:n,price:pm,actual:ym,gap:ym-pm,z:(ym-pm)/se});
  }
  const brier=f=>sum(cps.map(c=>(f(c)-(c.up?1:0))**2))/cps.length;
  const ok=cps.filter(c=>Number.isFinite(c.fv[30])&&Number.isFinite(c.fv[60]));
  const brierOn=f=>sum(ok.map(c=>(f(c)-(c.up?1:0))**2))/ok.length;
  return {bands,brier:{world:brier(c=>c.yes),worldOnFv:brierOn(c=>c.yes),fv30:brierOn(c=>c.fv[30]),fv60:brierOn(c=>c.fv[60]),
    blend:brierOn(c=>(c.yes+c.fv[60])/2),n:ok.length}};
}
function fvRows(cps,N,L,extra){
  return cps.flatMap(c=>{
    const f=c.fv[L];if(!Number.isFinite(f))return [];
    const cost=mid=>(mid+.01+extra/100)/.97,up=cost(c.yes),dn=cost(1-c.yes);
    const eu=f-up,ed=(1-f)-dn,side=eu>=ed?'UP':'DOWN',price=side==='UP'?up:dn,edge=Math.max(eu,ed);
    if(edge<N/100||price<.15||price>.70)return [];
    return [{at:(c.t+c.m*60+8)*1000,win:c.t*1000,price,side,edge,reason:'eligible',
      label:{side:c.up?'UP':'DOWN',finalized:true,settledAt:c.settled*1000}}];
  });
}
function score(p,make){
  const start=p.start*1000,end=start+13*W,g=[];
  const {recent,...a}=account(make(0),start,end,Infinity,LIMIT,(r,x)=>g.push(x));
  const mean=a.pnl/13,sd=Math.sqrt(sum(a.weekly.map(v=>(v-mean)**2))/12);
  const top=g.filter(x=>x>0).sort((x,y)=>y-x);
  return {wins:a.wins,losses:a.losses,trades:a.trades,mean,ci:[mean-2.179*sd/Math.sqrt(13),mean+2.179*sd/Math.sqrt(13)],
    c1:account(make(1),start,end,Infinity,LIMIT).pnl/13,c2:account(make(2),start,end,Infinity,LIMIT).pnl/13,
    drawdown:a.drawdown,low:a.low,losing:a.weekly.filter(x=>x<0).length,ex5:(a.pnl-sum(top.slice(0,5)))/13,weekly:a.weekly};
}
function verdict(x,y){
  const w=[...x.weekly,...y.weekly],m=sum(w)/26,sd=Math.sqrt(sum(w.map(v=>(v-m)**2))/25),t=m/(sd/Math.sqrt(26));
  const pass=x.c1>0&&y.c1>0&&t>2&&x.ex5>0&&y.ex5>0;
  return {pooled:m,t,pass};
}
const [A,B]=periods;
const calib=periods.map(p=>({label:p.label,...calibration(p.cps)}));
const grid=[3,5,8].flatMap(N=>[30,60].map(L=>({N,L})));
const design=grid.map(({N,L})=>({N,L,...score(A,x=>fvRows(A.cps,N,L,x))}));
const chosen=design.reduce((b,x)=>x.c1>b.c1?x:b);
const test={N:chosen.N,L:chosen.L,...score(B,x=>fvRows(B.cps,chosen.N,chosen.L,x))};
// Grade A mean reversion (6.1 MR ≥15¢) kept only when the fade side is at or below fair value (L = 60, fixed).
function gradeA(p,filter){
  const d=JSON.parse(readFileSync(`research/data/gradeA-${p.key}.json`));
  const fv=new Map(p.cps.map(c=>[c.t+':'+c.m,c.fv[60]]));
  return extra=>mrRows(d.calls,extra).filter(r=>{
    if(!filter)return true;
    const t=r.win/1000,m=Math.round((r.at/1000-t-8)/60),f=fv.get(t+':'+m);
    return Number.isFinite(f)&&(r.side==='UP'?f:1-f)-r.price>=0;
  });
}
const combo=periods.map(p=>({label:p.label,plain:score(p,gradeA(p,false)),filtered:score(p,gradeA(p,true))}));
const out={tier:'chart_proxy',limit:LIMIT,calibration:calib,fairValue:{design,chosen:{N:chosen.N,L:chosen.L},test,
  verdict:verdict(design.find(d=>d.N===chosen.N&&d.L===chosen.L),test)},
  gradeA:{periods:combo,verdict:verdict(combo[0].filtered,combo[1].filtered)}};
console.log('BRIER (lower is better)');calib.forEach(c=>console.log(' ',c.label,Object.entries(c.brier).map(([k,v])=>k+' '+(+v).toFixed(4)).join(' ')));
console.log('CALIBRATION, bands with |z|>2:');calib.forEach(c=>console.log(' ',c.label,c.bands.filter(b=>Math.abs(b.z)>2).map(b=>`${b.band} price ${(b.price*100).toFixed(1)} actual ${(b.actual*100).toFixed(1)} z ${b.z.toFixed(1)} n ${b.windows}`).join(' | ')||'none'));
const f=a=>`${a.wins}W/${a.losses}L wk ${a.mean.toFixed(2)} +1c ${a.c1.toFixed(2)} dd ${a.drawdown.toFixed(2)} lose ${a.losing} ex5 ${a.ex5.toFixed(2)}`;
console.log('FAIR VALUE design (Jun–Sep)');design.forEach(d=>console.log(`  N${d.N} L${d.L}`,f(d)));
console.log('  test Sep–Dec N'+test.N+' L'+test.L,f(test),'| verdict',JSON.stringify(out.fairValue.verdict));
console.log('GRADE A MR + fair value');combo.forEach(c=>console.log(' ',c.label,'plain',f(c.plain),'|| filtered',f(c.filtered)));
console.log('  verdict',JSON.stringify(out.gradeA.verdict));
writeFileSync('backtestfv.json',JSON.stringify(out,(_,v)=>typeof v==='number'?+v.toFixed(5):v)+'\n');
// Follow-up suggested by the calibration of BOTH periods (favourites 70–85¢ slightly overpriced):
// buy the underdog side priced in a band. Band chosen on Jun–Sep; NOT a clean holdout.
function dogRows(cps,lo,hi,extra){
  return cps.flatMap(c=>{
    const cost=mid=>(mid+.01+extra/100)/.97,up=cost(c.yes),dn=cost(1-c.yes);
    const side=c.yes<.5?'UP':'DOWN',price=side==='UP'?up:dn;
    if(price<lo||price>hi)return [];
    return [{at:(c.t+c.m*60+8)*1000,win:c.t*1000,price,side,reason:'eligible',
      label:{side:c.up?'UP':'DOWN',finalized:true,settledAt:c.settled*1000}}];
  });
}
const bands=[[.15,.25],[.15,.30],[.20,.30],[.25,.35]];
const dogDesign=bands.map(([lo,hi])=>({lo,hi,...score(A,x=>dogRows(A.cps,lo,hi,x))}));
const dogPick=dogDesign.reduce((b,x)=>x.c1>b.c1?x:b);
const dogTest={lo:dogPick.lo,hi:dogPick.hi,...score(B,x=>dogRows(B.cps,dogPick.lo,dogPick.hi,x))};
out.underdog={snooped:true,design:dogDesign,chosen:{lo:dogPick.lo,hi:dogPick.hi},test:dogTest,verdict:verdict(dogPick,dogTest)};
console.log('UNDERDOG (calibration-suggested, not clean)');dogDesign.forEach(d=>console.log(`  ${d.lo}-${d.hi}`,f(d)));
console.log('  test',dogTest.lo+'-'+dogTest.hi,f(dogTest),'| verdict',JSON.stringify(out.underdog.verdict));
writeFileSync('backtestfv.json',JSON.stringify(out,(_,v)=>typeof v==='number'?+v.toFixed(5):v)+'\n');
