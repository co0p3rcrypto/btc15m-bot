// Design-period exploration only: calibration slopes by series, second and regime; favourite-band PnL.
// From repo root: node research/ideas/calib/explore.mjs > research/ideas/calib/explore-design.txt
import {readFileSync} from 'node:fs';
import {SPLIT} from '../../books/ledger.mjs';
import {trade} from './lib.mjs';
const rows=JSON.parse(readFileSync('research/data/calib/rows-design.json')).filter(r=>r.t<SPLIT);
const lg=p=>Math.log(p/(1-p));
// 2-parameter logistic regression y ~ a + b x, Newton; returns b and its SE.
export function logit(xs,ys){
  let a=0,b=1;
  for(let it=0;it<50;it++){
    let g0=0,g1=0,h00=0,h01=0,h11=0;
    for(let i=0;i<xs.length;i++){const p=1/(1+Math.exp(-(a+b*xs[i]))),w=p*(1-p),e=ys[i]-p;
      g0+=e;g1+=e*xs[i];h00+=w;h01+=w*xs[i];h11+=w*xs[i]*xs[i];}
    const det=h00*h11-h01*h01;if(!(det>0))break;
    const da=(h11*g0-h01*g1)/det,db=(h00*g1-h01*g0)/det;a+=da;b+=db;
    if(Math.abs(da)+Math.abs(db)<1e-9){return {a,b,se:Math.sqrt(h00/det),n:xs.length};}
  }
  return {a,b,se:NaN,n:xs.length};
}
const fit=(set,s)=>{const xs=[],ys=[];
  for(const r of set){const p=r.pts[s];if(!p||!(p.mid>=.05&&p.mid<=.95))continue;xs.push(lg(p.mid));ys.push(+r.up);}
  return xs.length>=40?logit(xs,ys):null;};
const fmt=f=>f?`${f.b.toFixed(2)}±${f.se.toFixed(2)} (${f.n})`:'—';
const median=xs=>{const a=xs.toSorted((x,y)=>x-y);return a[a.length>>1];};
const ratio=r=>r.v30&&r.v1d?r.v30/r.v1d:null, ratio7=r=>r.v1d&&r.v7d?r.v1d/r.v7d:null;
// Tercile cut points from the design period (BTC15M windows, one per quarter-hour).
const b15=rows.filter(r=>r.series==='WXBTC15M');
const cut=(f)=>{const a=b15.map(f).filter(x=>x!=null).sort((x,y)=>x-y);return [a[Math.floor(a.length/3)],a[Math.floor(2*a.length/3)]];};
const C30=cut(ratio),C7=cut(ratio7),CV=cut(r=>r.v1d);
console.log('tercile cuts v30/v1d',C30.map(x=>x.toFixed(3)),'v1d/v7d',C7.map(x=>x.toFixed(3)),'v1d',CV.map(x=>x.toExponential(2)));
const weekend=r=>r.dow===0||r.dow===6;
const REG={
  all:()=>true, weekday:r=>!weekend(r), weekend,
  'h00-04':r=>r.hour<4,'h04-08':r=>r.hour>=4&&r.hour<8,'h08-12':r=>r.hour>=8&&r.hour<12,'h12-16':r=>r.hour>=12&&r.hour<16,'h16-20':r=>r.hour>=16&&r.hour<20,'h20-24':r=>r.hour>=20,
  'r30 low':r=>ratio(r)!=null&&ratio(r)<C30[0],'r30 mid':r=>ratio(r)>=C30[0]&&ratio(r)<C30[1],'r30 high':r=>ratio(r)>=C30[1],
  'r1d7 low':r=>ratio7(r)!=null&&ratio7(r)<C7[0],'r1d7 high':r=>ratio7(r)>=C7[1],
  'v1d low':r=>r.v1d!=null&&r.v1d<CV[0],'v1d high':r=>r.v1d>=CV[1],
  'wkend|r30low':r=>weekend(r)||(ratio(r)!=null&&ratio(r)<C30[0]),
};
const series=[...new Set(rows.map(r=>r.series))];
for(const sr of series){
  const set=rows.filter(r=>r.series===sr),secs=Object.keys(set.find(r=>Object.keys(r.pts).length>3)?.pts||{}).map(Number).sort((a,b)=>a-b);
  const sp=set.flatMap(r=>secs.map(s=>r.pts[s]?.spr).filter(x=>x!=null));
  console.log(`\n=== ${sr} windows ${set.length} median spread (ask sum-1) ${(median(sp)*100).toFixed(2)}c`);
  console.log('regime'.padEnd(14)+secs.map(s=>String(s).padStart(17)).join(''));
  for(const [k,f] of Object.entries(REG)){const sub=set.filter(f);console.log(k.padEnd(14)+secs.map(s=>fmt(fit(sub,s)).padStart(17)).join(''));}
}
// Pooled slope over mid-window seconds by regime (window-clustered: one second per window, chosen by index).
const summ=xs=>{const n=xs.length,m=xs.reduce((a,b)=>a+b,0)/n,sd=Math.sqrt(xs.reduce((a,b)=>a+(b-m)**2,0)/(n-1));return {n,m,t:m/(sd/Math.sqrt(n))};};
console.log('\n=== favourite band PnL (base cost), design. cells: series s band regime -> n mean(c) t');
const bands=[[.55,.65],[.6,.7],[.65,.75],[.7,.8],[.75,.85],[.6,.8]];
for(const sr of series){const set=rows.filter(r=>r.series===sr);
  const secs=Object.keys(set.find(r=>Object.keys(r.pts).length>3)?.pts||{}).map(Number).sort((a,b)=>a-b);
  for(const reg of ['all','weekend','r30 low','wkend|r30low']){const sub=set.filter(REG[reg]);
    const line=[];
    for(const s of secs)for(const [lo,hi] of [[.6,.8]]){const tr=sub.map(r=>trade(r,s,lo,hi)).filter(x=>x&&!x.refused).map(x=>x.pnl);
      if(tr.length<20){line.push(`${s}:—`);continue;}const z=summ(tr);line.push(`${s}:${(z.m*100).toFixed(1)}/${z.t.toFixed(1)}(${z.n})`);}
    console.log(`${sr.padEnd(10)} ${reg.padEnd(13)} 60-80c  `+line.join('  '));
  }
}
