// Pre-registration S1: World game winners against DraftKings closing lines at tip-off. Offline only.
// node research/sports/sports.mjs
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
const DIR='research/data/sports';
const implied=ml=>ml==null?null:ml<0?-ml/(-ml+100):100/(ml+100);
const cost=(ask,extra=0)=>(ask+.005+extra)/.97+.01;
const espn={};for(const s of ['WXNBA','WXNHL','WXNFL'])try{espn[s]=Object.values(JSON.parse(readFileSync(DIR+'/espn-'+s+'.json'))).flat();}catch{espn[s]=[];}
const nick=t=>t.trim().split(/\s+/).pop().toLowerCase();
const games=[],skip={markets:0,unsettled:0,unmatched:0,noLine:0,noBook:0};
for(const f of readdirSync(DIR).filter(f=>/^WX(NBA|NHL|NFL)-.*\.json$/.test(f))){
  const e=JSON.parse(readFileSync(DIR+'/'+f));
  const home=e.markets.find(m=>m.side==='home'),away=e.markets.find(m=>m.side==='away');
  if(e.markets.length!==2||!home||!away){skip.markets++;continue;}
  if(e.markets.filter(m=>m.result==='yes').length!==1||e.markets.some(m=>m.status!=='finalized')){skip.unsettled++;continue;}
  const g=espn[e.series].find(x=>Math.abs(x.start-e.start)<=1800&&
    [x.home.short,x.home.name].some(n=>nick(n)===nick(home.title)));
  if(!g){skip.unmatched++;continue;}
  const qh=implied(g.ml?.home),qa=implied(g.ml?.away);
  if(qh==null||qa==null){skip.noLine++;continue;}
  const fairHome=qh/(qh+qa);
  games.push({event:e.event,series:e.series,start:e.start,fair:{home:fairHome,away:1-fairHome},home,away});
}
const at=(m,ts)=>(m.yes??[]).find(q=>q.ts>=ts&&q.ts<ts+60)??null;
function run(E,{extra=0,lag=60}={}){
  const trades=[];let gaps=[];
  for(const g of games){
    const t0=Math.ceil(g.start/60)*60;
    const cands=[];
    for(const side of ['home','away']){
      const q=at(g[side],t0);if(!q||!(q.ask>0))continue;
      if(q.bid>0)gaps.push(Math.abs((q.bid+q.ask)/2-g.fair[side]));
      const c=cost(q.ask);if(!(q.ask*q.askQty>=1)||c<.15||c>.85)continue;
      cands.push({side,q,edge:g.fair[side]-c});
    }
    const best=cands.sort((a,b)=>b.edge-a.edge)[0];if(!best||best.edge<E)continue;
    const f=at(g[best.side],t0+lag);
    if(!f||!(f.ask>0)||f.ask>best.q.ask*1.03+1e-12||!(f.ask*f.askQty>=1))continue;
    const price=cost(f.ask,extra)-.01,win=g[best.side].result==='yes';
    trades.push({event:g.event,series:g.series,start:g.start,side:best.side,fair:g.fair[best.side],ask:f.ask,edge:best.edge,win,profit:(win?1/price:0)-1-.01});
  }
  const st=xs=>{const n=xs.length,m=n?xs.reduce((a,b)=>a+b,0)/n:0,sd=n>1?Math.sqrt(xs.reduce((a,b)=>a+(b-m)**2,0)/(n-1)):0;return {n,mean:m,t:sd?m/(sd/Math.sqrt(n)):0,total:m*n};};
  const byLeague=Object.fromEntries(['WXNBA','WXNHL','WXNFL'].map(s=>[s,st(trades.filter(t=>t.series===s).map(t=>t.profit))]));
  const med=games.map(g=>g.start).sort((a,b)=>a-b)[games.length>>1];
  gaps=gaps.sort((a,b)=>a-b);
  return {pooled:st(trades.map(t=>t.profit)),byLeague,first:st(trades.filter(t=>t.start<med).map(t=>t.profit)),second:st(trades.filter(t=>t.start>=med).map(t=>t.profit)),
    meanAbsGap:gaps.reduce((a,b)=>a+b,0)/Math.max(1,gaps.length),medianAbsGap:gaps[gaps.length>>1],trades};
}
const out={prereg:'research/sports/SPORTS.md',games:games.length,skip,variants:{}};
console.log('matched games',games.length,skip);
for(const E of [.03,.06]){
  const base=run(E),stress=run(E,{extra:.01}),slow=run(E,{lag:180});
  const pass=base.pooled.n>=60&&stress.pooled.mean>0&&slow.pooled.mean>0&&stress.pooled.t>2.4&&stress.first.mean>0&&stress.second.mean>0;
  out.variants['E'+E*100]={base,stress,slow,pass};
  const f=r=>`n ${r.n} mean ${(r.mean*100).toFixed(1)}¢ t ${r.t.toFixed(2)}`;
  console.log(`E ${E*100}¢ base: ${f(base.pooled)} | +1¢: ${f(stress.pooled)} | +2min: ${f(slow.pooled)} | halves ${f(stress.first)} / ${f(stress.second)} → ${pass?'PASS':'fail'}`);
  for(const [k,v] of Object.entries(base.byLeague))console.log('   ',k,f(v));
  console.log('   World mid vs fair at tip: mean |gap|',(base.meanAbsGap*100).toFixed(2),'pts, median',(base.medianAbsGap*100).toFixed(2));
}
writeFileSync('research/sports/sports.json',JSON.stringify(out,null,1));
