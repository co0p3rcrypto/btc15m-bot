// Score the pre-registered variants (PREREG.md) on one period. From repo root:
// node research/ideas/calib/score.mjs design|later
import {readFileSync,writeFileSync} from 'node:fs';
import {START,SPLIT,END,WEEK,signP} from '../../books/ledger.mjs';
import {trade} from './lib.mjs';
const period=process.argv[2];
const [LO,HI]=period==='design'?[START,SPLIT]:period==='later'?[SPLIT,END]:(()=>{throw Error('period')})();
const rows=JSON.parse(readFileSync(`research/data/calib/rows-${period}.json`)).filter(r=>r.t>=LO&&r.t<HI);
const weekend=r=>r.dow===0||r.dow===6;
const quiet=r=>weekend(r)||(r.v30!=null&&r.v1d>0&&r.v30/r.v1d<0.656);
const VARIANTS=[
  {id:'V1',series:'WXBTC60M',s:3000,lo:.70,hi:.85,regime:quiet},
  {id:'V2',series:'WXBTC60M',s:2880,lo:.70,hi:.85,regime:quiet},
  {id:'V3',series:'WXSOL60M',s:2760,lo:.70,hi:.85,regime:r=>r.v1d!=null&&r.v1d<3.81e-4},
  {id:'V4',series:'WXBTC15M',s:360,lo:.60,hi:.75,regime:weekend},
];
const K=VARIANTS.length;
function run(v,extra,lag){
  const sub=rows.filter(r=>r.series===v.series&&v.regime(r)).sort((a,b)=>a.t-b.t);
  const xs=sub.map(r=>({t:r.t,x:trade(r,v.s,v.lo,v.hi,extra,lag)})).filter(o=>o.x);
  const fills=xs.filter(o=>!o.x.refused),refused=xs.length-fills.length;
  const first=sub.length?sub[0].t:LO, w0=LO+Math.floor((first-LO)/WEEK)*WEEK; // no weeks before the series exists
  const nw=Math.ceil((HI-w0)/WEEK),weekly=Array(nw).fill(0);
  for(const o of fills)weekly[Math.floor((o.t-w0)/WEEK)]+=o.x.pnl;
  const pnl=fills.map(o=>o.x.pnl),n=pnl.length,mean=n?pnl.reduce((a,b)=>a+b,0)/n:0;
  const wm=weekly.reduce((a,b)=>a+b,0)/nw,sem=Math.sqrt(weekly.reduce((a,b)=>a+(b-wm)**2,0)/(nw*(nw-1)));
  const top5=pnl.filter(x=>x>0).sort((a,b)=>b-a).slice(0,5).reduce((a,b)=>a+b,0);
  return {n,refused,hit:n?fills.filter(o=>o.x.win).length/n:null,avgCost:n?fills.reduce((a,o)=>a+o.x.cost,0)/n:null,
    mean,ex5:n>5?(pnl.reduce((a,b)=>a+b,0)-top5)/(n-5):null,weeks:nw,weeklyT:sem>0?wm/sem:0,signP:signP(weekly),weekly};
}
const out={period,from:LO,to:HI,results:[]};
for(const v of VARIANTS){
  const base=run(v,0,5),stress=run(v,.01,5),slow=run(v,0,10);
  const pass=period==='design'
    ?base.n>=60&&base.mean>0&&stress.mean>0
    :base.n>=60&&base.mean>0&&stress.mean>0&&stress.weeklyT>2.4&&stress.signP!=null&&stress.signP<=.05/K;
  out.results.push({id:v.id,series:v.series,s:v.s,band:[v.lo,v.hi],base,stress,slow,pass});
  const c=x=>(x*100).toFixed(2);
  console.log(`${v.id} ${v.series} s=${v.s} [${v.lo},${v.hi}) n=${base.n} refused=${base.refused} hit=${(base.hit*100).toFixed(1)}% cost=${base.avgCost?.toFixed(3)} `+
    `base ${c(base.mean)}c +1c ${c(stress.mean)}c 10s ${c(slow.mean)}c (n${slow.n}) ex5 ${c(base.ex5??0)}c | weeks ${stress.weeks} +1c weekly t ${stress.weeklyT.toFixed(2)} signP ${stress.signP} -> ${pass?'PASS':'fail'}`);
}
writeFileSync(`research/ideas/calib/score-${period}.json`,JSON.stringify(out,null,1));
