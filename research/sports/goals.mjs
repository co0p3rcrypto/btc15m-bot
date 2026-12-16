// S6 (GOALS.md): buy the scoring team's YES 60 or 120 s after a goal. Cached files only.
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
const DIR='research/data/sports/goals',SPLIT=Date.UTC(2026,10,1)/1000;
const leg=(a,x=0)=>(a+x+.005)/.97+.01;
const norm=s=>(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z ]/g,' ').split(/\s+/).filter(w=>w.length>2&&!['fc','cf','afc','club','de','the'].includes(w));
const like=(a,b)=>{const x=norm(a),y=new Set(norm(b));return x.some(w=>y.has(w));};
const bets={60:[],120:[]},jump=[];const audit={files:0,matched:0,withGoals:0,consistent:0,goals:0};
const askAt=(yes,ts)=>{const p=yes.find(x=>x.ts>=ts&&x.ts<ts+120);return p||null;};
const before=(yes,ts)=>{let b=null;for(const x of yes)if(x.ts<=ts&&x.ts>ts-120)b=x;return b;};
for(const f of readdirSync(DIR).filter(f=>f.endsWith('.json'))){
  const g=JSON.parse(readFileSync(DIR+'/'+f));audit.files++;if(!g.espn)continue;audit.matched++;
  if(!g.goals?.length||g.books.length!==3)continue;audit.withGoals++;
  const total=g.score.reduce((a,c)=>a+c.score,0);if(total!==g.goals.length)continue;
  const draw=g.books.find(b=>/draw|tie/i.test(b.title));const teams=g.books.filter(b=>b!==draw);
  const map=c=>teams.find(b=>like(b.title,c.team)&&!teams.some(o=>o!==b&&like(o.title,c.team)));
  const H=g.score.find(c=>c.side==='home'),A=g.score.find(c=>c.side==='away');const mh=map(H),ma=map(A);
  if(!mh||!ma||mh===ma||!draw)continue;
  const want=H.score>A.score?mh:A.score>H.score?ma:draw;if(want.result!=='yes')continue;audit.consistent++;
  const mk=team=>like(H.team,team)&&!like(A.team,team)?mh:like(A.team,team)&&!like(H.team,team)?ma:null;
  const open={60:new Map(),120:new Map()};
  for(const goal of g.goals){const m=mk(goal.team);if(!m?.yes?.length||!Number.isFinite(goal.wall))continue;audit.goals++;
    const pre=before(m.yes,goal.wall-60),p60=askAt(m.yes,goal.wall+60),p300=askAt(m.yes,goal.wall+300);
    if(pre&&p60&&p300&&Math.abs(p300.ask-pre.ask)>=.05)jump.push((p60.ask-pre.ask)/(p300.ask-pre.ask));
    for(const D of [60,120]){if((open[D].get(m.ticker)||0)>goal.wall)continue;
      const s=askAt(m.yes,goal.wall+D);if(!s||!(s.ask>=.05&&s.ask<=.9&&s.ask*s.askQty>=1))continue;
      const fl=m.yes.find(x=>x.ts>s.ts&&x.ts<=s.ts+120);if(!fl||!(fl.ask>0&&fl.ask<1))continue;
      bets[D].push({t:g.kickoff,event:g.event,ask:s.ask,fillAsk:fl.ask,p:Number(m.result==='yes')-leg(fl.ask),ps:Number(m.result==='yes')-leg(fl.ask,.01)});
      open[D].set(m.ticker,g.kickoff+150*60);}}
}
const st=a=>{const n=a.length,m=n?a.reduce((x,y)=>x+y,0)/n:0,sd=n>1?Math.sqrt(a.reduce((x,y)=>x+(y-m)**2,0)/(n-1)):0;return {n,mean:m,t:sd?m/(sd/Math.sqrt(n)):0};};
function signP(a,it=20000){const obs=a.reduce((x,y)=>x+y,0);let c=0,seed=7;const r=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648;for(let i=0;i<it;i++){let s=0;for(const x of a)s+=r()<.5?x:-x;if(s>=obs)c++;}return (c+1)/(it+1);}
const design=Object.entries(bets).map(([D,v])=>{const d=v.filter(b=>b.t<SPLIT);return {D,base:st(d.map(b=>b.p)),stress:st(d.map(b=>b.ps))};});
const fin=design.filter(d=>d.base.n>=100&&d.base.mean>0&&d.stress.mean>0);
const later=fin.map(d=>{const l=bets[d.D].filter(b=>b.t>=SPLIT),s=l.map(b=>b.ps),S=st(s),p=signP(s);return {D:d.D,base:st(l.map(b=>b.p)),stress:S,signP:p,pass:S.n>=100&&S.mean>0&&S.t>2.4&&p<=.05/fin.length};});
const med=a=>{a=[...a].sort((x,y)=>x-y);return a[a.length>>1];};
const r={audit,jumpDoneBy60s:{n:jump.length,median:med(jump)},design,later};
console.log(JSON.stringify(r,null,1));writeFileSync('research/sports/goals.json',JSON.stringify(r,null,1));
