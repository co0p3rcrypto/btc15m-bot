// Offline analysis per PREREG.md. node research/ideas/sports2/analyze.mjs  (run from repo root)
import {readdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {matchGame} from './match.mjs';
const D='research/data/sports2',OUT='research/ideas/sports2/results.json';
const cost=(a,x=0)=>(a+x+.005)/.97+.01;
const implied=ml=>{ml=Number(ml);return !isFinite(ml)||ml===0?null:ml<0?-ml/(-ml+100):100/(ml+100);};
const noVig=(h,a)=>{const qh=implied(h),qa=implied(a);return qh==null||qa==null?null:qh/(qh+qa);};
const GROUP={WXNCAAMBB:'CBB',WXNCAAFB:'CFB',WXATPMATCH:'TEN',WXWTAMATCH:'TEN',WXUFCFIGHT:'MMA',WXBOXING:'MMA'};
const idx=JSON.parse(readFileSync(D+'/events-index.json'));
const espn={};for(const s of ['WXNCAAMBB','WXNCAAFB'])espn[s]=existsSync(D+'/espn-'+s+'.json')?JSON.parse(readFileSync(D+'/espn-'+s+'.json')):{sb:{},sum:{}};
const espnGames={};for(const s in espn){const m=new Map();for(const g of Object.values(espn[s].sb).flat())m.set(g.id,g);espnGames[s]=[...m.values()];}
const snap=(arr,lo,hi)=>{let q=null;for(const x of arr??[])if(x.ts>=lo&&x.ts<=hi)q=x;return q;};
const mid=q=>q&&q.ask>0&&q.bid>0?(q.ask+q.bid)/2:null;
const games=[],skip={markets:0,unsettled:0,noQuote:0};
for(const f of readdirSync(D+'/world').filter(f=>f.endsWith('.json'))){
  const e=JSON.parse(readFileSync(D+'/world/'+f));
  if(e.markets.length!==2){skip.markets++;continue;}
  if(e.markets.filter(m=>m.result==='yes').length!==1||e.markets.some(m=>m.status!=='finalized')){skip.unsettled++;continue;}
  const lo=e.start-420,hi=e.start-300;
  const [A,B]=e.markets;
  const route=(X,Y)=>{ // back X: YES X or NO Y
    const c=[snap(X.yes,lo,hi),snap(Y.no,lo,hi)].filter(q=>q&&q.ask>0&&q.ask*q.askQty>=1);
    return c.length?Math.min(...c.map(q=>q.ask)):null;};
  const sides=[{m:A,o:B},{m:B,o:A}].map(({m,o})=>({title:m.title,ha:m.side,win:m.result==='yes',ask:route(m,o),
    mid:mid(snap(m.yes,lo,hi)),mid6h:mid(snap(m.yes,e.start-6*3600,e.start-6*3600+300))}));
  if(sides.some(s=>s.ask==null)){skip.noQuote++;continue;}
  const g={event:e.event,series:e.series,group:GROUP[e.series],start:e.start,sides};
  if(espn[e.series]){
    const ie=idx[e.series].find(x=>x.ticker===e.event)??{title:e.title,strikeDate:e.start};
    const eg=matchGame({title:ie.title,strikeDate:e.start},espnGames[e.series]);
    const sum=eg&&espn[e.series].sum[eg.id];
    if(sum){
      const dk=sum.pc.find(p=>/draft ?kings/i.test(p.provider??''));
      const ml=dk?.ml,o=k=>ml?.[k]?.open?.odds,c=k=>ml?.[k]?.close?.odds;
      const fair={close:noVig(c('home')??dk?.mlHome,c('away')??dk?.mlAway),open:noVig(o('home'),o('away')),wp:sum.wp0?.homeWinPercentage??null};
      // map World sides to ESPN home/away by names
      const {teamScore}=await import('./match.mjs');
      const sA=teamScore(sides[0].title,eg.home)-teamScore(sides[0].title,eg.away);
      const homeIdx=sA>0?0:sA<0?1:(sides[0].ha==='home'?0:1);
      g.espn={id:eg.id,homeIdx,fair,spread:dk?.spread??null,espnHomeWin:eg.home.winner};
    }
  }
  games.push(g);
}
// per-series median split among games with a valid quote
const med={};for(const s of new Set(games.map(g=>g.series))){const t=games.filter(g=>g.series===s).map(g=>g.start).sort((a,b)=>a-b);med[s]=t[t.length>>1];}
for(const g of games)g.half=g.start<med[g.series]?'design':'later';
const st=xs=>{const n=xs.length,m=n?xs.reduce((a,b)=>a+b,0)/n:0,sd=n>1?Math.sqrt(xs.reduce((a,b)=>a+(b-m)**2,0)/(n-1)):0;return {n,mean:m,t:sd?m/(sd/Math.sqrt(n)):0};};
let seed=12345;const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648;
const signflip=xs=>{if(!xs.length)return 1;const obs=xs.reduce((a,b)=>a+b,0);let k=0;for(let i=0;i<20000;i++){let s=0;for(const x of xs)s+=rnd()<.5?x:-x;if(s>=obs)k++;}return (k+1)/20001;};
const fairOf=(g,key,i)=>{const p=g.espn?.fair?.[key];if(p==null)return null;return i===g.espn.homeIdx?p:1-p;};
const rules={
  V1:g=>refPick(g,'close',.03),V2:g=>refPick(g,'close',.06),V3:g=>refPick(g,'open',.06),V4:g=>refPick(g,'wp',.06),
  V5:g=>{const i=g.sides[0].ask>=g.sides[1].ask?0:1,c=cost(g.sides[i].ask);return c>=.8&&c<=.97?i:null;},
  V6:g=>{const i=g.sides[0].ask<g.sides[1].ask?0:1,c=cost(g.sides[i].ask);return c<=.2?i:null;},
};
function refPick(g,key,E){
  if(!(g.group==='CBB'||g.group==='CFB'))return null;
  let best=null,be=-1;
  for(const i of [0,1]){const f=fairOf(g,key,i);if(f==null)continue;const c=cost(g.sides[i].ask);if(c<.05||c>.95)continue;const ed=f-c;if(ed>be){be=ed;best=i;}}
  return be>=E?best:null;
}
const ALPHA=.05/6,res={skip,games:games.length,matchedEspn:games.filter(g=>g.espn).length,variants:{}};
const fmt=r=>`n ${r.n} mean ${(r.mean*100).toFixed(1)}¢ t ${r.t.toFixed(2)}`;
for(const [v,rule] of Object.entries(rules)){
  const bets=[];
  for(const g of games){const i=rule(g);if(i==null)continue;const s=g.sides[i];
    for(const x of [0,.01])bets.push({x,half:g.half,group:g.group,event:g.event,ask:s.ask,p:(s.win?1/cost(s.ask,x):0)-1});}
  const sel=(x,h)=>bets.filter(b=>b.x===x&&(!h||b.half===h)).map(b=>b.p);
  const r={design:st(sel(0,'design')),designStress:st(sel(.01,'design')),later:st(sel(0,'later')),laterStress:st(sel(.01,'later')),all:st(sel(0)),allStress:st(sel(.01))};
  r.laterP=signflip(sel(.01,'later'));
  r.byGroup=Object.fromEntries(['CBB','CFB','TEN','MMA'].map(k=>[k,st(bets.filter(b=>b.x===0&&b.group===k).map(b=>b.p))]));
  r.pass=r.design.n>=100&&r.design.mean>0&&r.designStress.mean>0&&r.laterStress.mean>0&&r.laterStress.t>2.4&&r.laterP<=ALPHA;
  res.variants[v]=r;
  console.log(v,'| design',fmt(r.design),'| design+1¢',fmt(r.designStress),'| later+1¢',fmt(r.laterStress),'p',r.laterP.toFixed(4),'|',r.pass?'PASS':'fail');
  console.log('    by group',Object.entries(r.byGroup).filter(([,s])=>s.n).map(([k,s])=>k+': '+fmt(s)).join(' | '));
}
// Calibration: World T-5 YES mid per side
const cal={};
for(const grp of ['CBB','CFB','TEN','MMA','ALL']){
  const rows=Array.from({length:10},(_,i)=>({lo:i/10,n:0,sumP:0,wins:0,dkN:0,dkP:0,dkW:0}));
  for(const g of games){if(grp!=='ALL'&&g.group!==grp)continue;
    g.sides.forEach((s,i)=>{if(s.mid!=null){const r=rows[Math.min(9,Math.floor(s.mid*10))];r.n++;r.sumP+=s.mid;r.wins+=s.win;}
      const f=fairOf(g,'close',i);if(f!=null){const r=rows[Math.min(9,Math.floor(f*10))];r.dkN++;r.dkP+=f;r.dkW+=s.win;}});}
  cal[grp]=rows.map(r=>({bucket:`${r.lo.toFixed(1)}-${(r.lo+.1).toFixed(1)}`,n:r.n,worldMeanP:r.n?+(r.sumP/r.n).toFixed(3):null,winRate:r.n?+(r.wins/r.n).toFixed(3):null,dkN:r.dkN,dkMeanP:r.dkN?+(r.dkP/r.dkN).toFixed(3):null,dkWin:r.dkN?+(r.dkW/r.dkN).toFixed(3):null}));
  const bs=[];for(const g of games){if(grp!=='ALL'&&g.group!==grp)continue;const s=g.sides[0];if(s.mid!=null)bs.push((s.mid-s.win)**2);}
  cal[grp+'_brier']=bs.length?bs.reduce((a,b)=>a+b,0)/bs.length:null;
}
res.calibration=cal;
for(const grp of ['CBB','CFB','TEN','MMA']){console.log('\nCalibration',grp,'Brier(World mid)',cal[grp+'_brier']?.toFixed(4));console.table(cal[grp].filter(r=>r.n||r.dkN));}
// Gap and drift (college)
const gaps=[],drift=[];
for(const g of games){if(!g.espn)continue;const i=g.espn.homeIdx,s=g.sides[i];
  const fc=g.espn.fair.close,fo=g.espn.fair.open;
  if(fc!=null&&s.mid!=null)gaps.push(Math.abs(s.mid-fc));
  if(fc!=null&&fo!=null&&s.mid!=null&&s.mid6h!=null)drift.push({dk:fc-fo,world:s.mid-s.mid6h,gap6h:s.mid6h-fc});}
gaps.sort((a,b)=>a-b);
const corr=(x,y)=>{const n=x.length,mx=x.reduce((a,b)=>a+b,0)/n,my=y.reduce((a,b)=>a+b,0)/n;let sxy=0,sx=0,sy=0;for(let i=0;i<n;i++){sxy+=(x[i]-mx)*(y[i]-my);sx+=(x[i]-mx)**2;sy+=(y[i]-my)**2;}return sxy/Math.sqrt(sx*sy);};
res.gap={n:gaps.length,mean:gaps.reduce((a,b)=>a+b,0)/gaps.length,median:gaps[gaps.length>>1],p90:gaps[Math.floor(gaps.length*.9)]};
res.drift={n:drift.length,corrDkMoveVsWorldMove:corr(drift.map(d=>d.dk),drift.map(d=>d.world)),meanAbsGapAt6h:drift.reduce((a,d)=>a+Math.abs(d.gap6h),0)/drift.length,
  meanAbsWorldMove:drift.reduce((a,d)=>a+Math.abs(d.world),0)/drift.length,meanAbsDkMove:drift.reduce((a,d)=>a+Math.abs(d.dk),0)/drift.length};
console.log('\ncoverage',res.games,'games with T-5 quote; ESPN matched',res.matchedEspn,'skip',skip);
console.log('by group',Object.fromEntries(['CBB','CFB','TEN','MMA'].map(k=>[k,games.filter(g=>g.group===k).length])));
console.log('DK close available',games.filter(g=>g.espn?.fair?.close!=null).length,'open',games.filter(g=>g.espn?.fair?.open!=null).length,'wp0',games.filter(g=>g.espn?.fair?.wp!=null).length);
console.log('|World mid - DK close fair| at T-5',res.gap);
console.log('drift',res.drift);
writeFileSync(OUT,JSON.stringify(res,null,1));
