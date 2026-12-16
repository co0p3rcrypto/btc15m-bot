// Design-only scan of favourite-band cells motivated by the slope table. Prints base and +1c mean (cents), trade t, n.
// From repo root: node research/ideas/calib/scan.mjs
import {readFileSync} from 'node:fs';
import {SPLIT} from '../../books/ledger.mjs';
import {trade} from './lib.mjs';
const rows=JSON.parse(readFileSync('research/data/calib/rows-design.json')).filter(r=>r.t<SPLIT);
const weekend=r=>r.dow===0||r.dow===6;
const REG={all:()=>true,weekend,'v1d<3.81e-4':r=>r.v1d!=null&&r.v1d<3.81e-4,'wk|r30<.656':r=>weekend(r)||(r.v30&&r.v1d&&r.v30/r.v1d<.656)};
const summ=xs=>{const n=xs.length,m=xs.reduce((a,b)=>a+b,0)/n,sd=Math.sqrt(xs.reduce((a,b)=>a+(b-m)**2,0)/(n-1));return {n,m,t:m/(sd/Math.sqrt(n))};};
const SECS={WXBTC60M:[2760,2880,3000,3120],WXBTC5M:[60,120,180],WXBTC15M:[240,360,480],WXSOL60M:[2760,2880,3120],WXETH60M:[2760,2880,3120],WXXRP60M:[2760,2880,3000,3120]};
for(const [sr,secs] of Object.entries(SECS))for(const [rk,rf] of Object.entries(REG)){
  const sub=rows.filter(r=>r.series===sr&&rf(r));const out=[];
  for(const [lo,hi] of [[.6,.75],[.7,.85],[.75,.9]])for(const s of secs){
    const b=sub.map(r=>trade(r,s,lo,hi)).filter(x=>x&&!x.refused),st=sub.map(r=>trade(r,s,lo,hi,.01)).filter(x=>x&&!x.refused);
    if(b.length<30){out.push(`${lo}-${hi}@${s}:—`);continue;}
    const z=summ(b.map(x=>x.pnl)),z1=summ(st.map(x=>x.pnl));out.push(`${lo}-${hi}@${s}:${(z.m*100).toFixed(1)}/${(z1.m*100).toFixed(1)} t${z.t.toFixed(1)} n${z.n}`);}
  console.log(sr.padEnd(9),rk.padEnd(12),out.join(' | '));
}
