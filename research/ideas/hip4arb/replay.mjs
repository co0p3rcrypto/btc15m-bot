// Bankroll-constrained replay + persistence: for each expiry take the FIRST qualifying moment (one trade per window, capital locked),
// q = min(top sizes, floor(BANK/cost)), each leg >= $10. Persistence: is the same or better cost still available 1s/3s later?
import fs from 'node:fs';
const BANK=+process.env.BANK||23.5, M=+process.env.M||0, FEE=0.0014;
const spec=new Map(),settle=new Map(),ev=[];
for(const f of ['data/ws1.jsonl','data/ws2.jsonl','data/ws3.jsonl'])for(const l of fs.readFileSync(f,'utf8').split('\n')){if(!l)continue;const r=JSON.parse(l);
 if(r.spec)spec.set(r.spec.id,r.spec);else if(r.settle)settle.set(r.settle.id,r.settle.frac);else if(r.c&&r.c[0]==='#')ev.push(r)}
const byT=new Map();for(const s of spec.values())if(s.kind==='digital'&&s.asset==='BTC'&&(s.src.startsWith('Chainlink 60s')||s.src.startsWith('BTC-USDC perp mark'))){const g=byT.get(s.t)||[];g.push(s);byT.set(s.t,g)}
const P=[];for(const [t,g] of byT)for(const f of g.filter(x=>x.venue==='fox'))for(const o of g.filter(x=>x.venue==='out')){const lo=f.K<o.K?f:o,hi=lo===f?o:f;P.push({key:lo.id+'_'+hi.id,t,lo,hi})}
const coinOf=new Map();for(const p of P)for(const c of ['#'+10*p.lo.id,'#'+(10*p.hi.id+1)])(coinOf.get(c)||coinOf.set(c,[]).get(c)).push(p);
const book=new Map(),done=new Map(),out=[];
const check=(p,now)=>{const {lo,hi}=p;
 const A=book.get('#'+10*lo.id),B=book.get('#'+(10*hi.id+1));if(!A||!B||!A.a||!B.a)return null;
 return {cost:A.a+B.a,pa:A.a,pb:B.a,qa:A.as,qb:B.as,lo,hi,ageA:now-A.t,ageB:now-B.t}};
let pend=[],dirty=new Set(),lastT=0;
for(const r of [...ev,{t:9e15,c:'#end'}]){if(r.t!==lastT){for(const p of dirty)evalP(p,lastT);dirty.clear();lastT=r.t}const t=coinOf.get(r.c);
 // resolve pending persistence checks
 pend=pend.filter(x=>{if(r.t>=x.at){const c=check(x.p,x.at);x.rec[x.k]=c?c.cost:null;return false}return true});
 if(t==null)continue;book.set(r.c,r);for(const p of t)dirty.add(p);}
function evalP(p,now){const r={t:now};{const T=p.t;if(r.t>T||done.has(T))return;
 const c=check(p,r.t);if(!c||c.cost>=1-2*FEE-M)return;
 const q=Math.min(c.qa,c.qb,Math.floor(BANK/c.cost));if(q*Math.min(c.pa,c.pb)<10)return;
 const rec={exp:new Date(T).toISOString(),at:new Date(r.t).toISOString(),secsLeft:(t-r.t)/1e3,cost:+c.cost.toFixed(4),q,lo:c.lo.venue,gap:+(c.hi.K-c.lo.K).toFixed(2),ageA:c.ageA,ageB:c.ageB};
 const sa=settle.get(c.lo.id),sb=settle.get(c.hi.id);rec.pay=sa==null||sb==null?null:sa+1-sb;
 rec.pnl=rec.pay==null?null:+((rec.pay-c.cost-2*FEE)*q).toFixed(2);
 done.set(T,1);out.push(rec);for(const k of [1000,3000])pend.push({p,at:r.t+k,k:'c'+k/1000+'s',rec});
}}
const s=out.filter(o=>o.pnl!=null);
console.table(out);
const hours=(ev.at(-1).t-ev[0].t)/3.6e6;
console.log({BANK,M,pairs:P.length,trades:out.length,settled:s.length,pnl:s.reduce((a,o)=>a+o.pnl,0).toFixed(2),
 stillThere1s:out.filter(o=>o.c1s!=null&&o.c1s<=o.cost).length,stillThere3s:out.filter(o=>o.c3s!=null&&o.c3s<=o.cost).length,spanHours:hours.toFixed(1)});
