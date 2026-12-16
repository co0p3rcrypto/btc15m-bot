// POST-HOC (not pre-registered): Brier comparison World vs DK close vs ESPN wp0 on common college games; "fade ESPN" mirror of V4.
// Reuses analyze.mjs logic by importing results is awkward, so recompute minimal pieces. Run from repo root.
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {matchGame,teamScore} from './match.mjs';
const D='research/data/sports2';const cost=(a,x=0)=>(a+x+.005)/.97+.01;
const imp=ml=>{ml=Number(ml);return !isFinite(ml)||!ml?null:ml<0?-ml/(-ml+100):100/(ml+100);};
const nv=(h,a)=>{const x=imp(h),y=imp(a);return x==null||y==null?null:x/(x+y);};
const snap=(arr,lo,hi)=>{let q=null;for(const x of arr??[])if(x.ts>=lo&&x.ts<=hi)q=x;return q;};
const out={};
for(const S of ['WXNCAAMBB','WXNCAAFB']){
  const E=JSON.parse(readFileSync(D+'/espn-'+S+'.json'));const G=[...new Map(Object.values(E.sb).flat().map(g=>[g.id,g])).values()];
  const rows=[];
  for(const f of readdirSync(D+'/world').filter(f=>f.startsWith(S+'-'))){
    const e=JSON.parse(readFileSync(D+'/world/'+f));if(e.markets.length!==2||e.markets.filter(m=>m.result==='yes').length!==1)continue;
    const g=matchGame({title:e.title,strikeDate:e.start},G);const s=g&&E.sum[g.id];if(!s)continue;
    const d=teamScore(e.markets[0].title,g.home)-teamScore(e.markets[0].title,g.away);const hi=d>0?0:d<0?1:(e.markets[0].side==='home'?0:1);
    const H=e.markets[hi],A=e.markets[1-hi],lo=e.start-420,up=e.start-300;
    const qh=snap(H.yes,lo,up);if(!qh||!(qh.bid>0&&qh.ask>0))continue;
    const dk=s.pc.find(p=>/draft ?kings/i.test(p.provider??''));const fc=nv(dk?.ml?.home?.close?.odds??dk?.mlHome,dk?.ml?.away?.close?.odds??dk?.mlAway);
    const wp=s.wp0?.homeWinPercentage;if(fc==null||wp==null)continue;
    const rt=(X,Y)=>{const c=[snap(X.yes,lo,up),snap(Y.no,lo,up)].filter(q=>q&&q.ask>0&&q.ask*q.askQty>=1);return c.length?Math.min(...c.map(q=>q.ask)):null;};
    rows.push({start:e.start,y:H.result==='yes'?1:0,w:(qh.bid+qh.ask)/2,dk:fc,wp,askH:rt(H,A),askA:rt(A,H)});
  }
  const br=k=>rows.reduce((a,r)=>a+(r[k]-r.y)**2,0)/rows.length;
  // fade ESPN: where ESPN says side X has >=6pt edge over cost, bet the OTHER side instead
  const pr=[];for(const r of rows){if(r.askH==null||r.askA==null)continue;
    const eH=r.wp-cost(r.askH),eA=(1-r.wp)-cost(r.askA);const be=Math.max(eH,eA);if(be<.06)continue;
    const other=eH>=eA?'A':'H',a=other==='H'?r.askH:r.askA,win=other==='H'?r.y:1-r.y;pr.push((win?1/cost(a):0)-1);}
  const m=pr.reduce((a,b)=>a+b,0)/pr.length,sd=Math.sqrt(pr.reduce((a,b)=>a+(b-m)**2,0)/(pr.length-1));
  out[S]={n:rows.length,brierWorld:br('w'),brierDK:br('dk'),brierESPN:br('wp'),fadeESPN:{n:pr.length,mean:m,t:m/(sd/Math.sqrt(pr.length))}};
}
console.log(JSON.stringify(out,null,1));writeFileSync('research/ideas/sports2/posthoc.json',JSON.stringify(out,null,1));
