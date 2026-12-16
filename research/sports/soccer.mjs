// S5 (SOCCER.md): soccer 3-way prices at kickoff. Cached files only.
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
const DIR='research/data/sports/soccer',SPLIT=Date.UTC(2026,10,1)/1000;
const leg=(a,x=0)=>(a+x+.005)/.97+.01;
const bets={draw:[],home:[],away:[],favourite:[],longshot:[]},calib={home:[],draw:[],away:[]},sums=[];let used=0,skipped=0;
const at=(yes,ts)=>{let best=null;for(const p of yes||[])if(p.ts<=ts&&p.ts>ts-90&&(!best||p.ts>best.ts))best=p;return best;};
for(const f of readdirSync(DIR).filter(f=>f.endsWith('.json'))){
  const g=JSON.parse(readFileSync(DIR+'/'+f));
  if(g.books.length!==3||g.books.filter(b=>b.result==='yes').length!==1){skipped++;continue;}
  // Outcome roles from the market titles: "Draw"/"Tie" is the draw; the event title is "Home vs Away".
  const draw=g.books.find(b=>/draw|tie/i.test(b.title));if(!draw){skipped++;continue;}
  const [hn]=g.title.split(/\s+(?:vs\.?|v)\s+/i);const others=g.books.filter(b=>b!==draw);
  const home=others.find(b=>hn&&b.title&&hn.trim().toLowerCase()===b.title.trim().toLowerCase())||null;
  const away=home?others.find(b=>b!==home):null;
  const sig=g.kickoff-300,fill=g.kickoff-240;
  const legs=[['draw',draw],['home',home],['away',away]].filter(([,b])=>b).map(([role,b])=>{
    const s=at(b.yes,sig),fl=at(b.yes,fill);return {role,win:b.result==='yes',ask:s?.ask,ok:s&&s.ask>=.05&&s.ask<=.9&&s.ask*s.askQty>=1,fillAsk:fl?.ask};});
  const priced=legs.filter(l=>l.ask>0);if(priced.length===3)sums.push(priced.reduce((a,l)=>a+l.ask,0));
  used++;
  const add=(k,l)=>{if(!l?.ok||!(l.fillAsk>0))return;bets[k].push({t:g.kickoff,league:g.series,p:Number(l.win)-leg(l.fillAsk),ps:Number(l.win)-leg(l.fillAsk,.01),ask:l.ask});};
  for(const l of legs){if(['draw','home','away'].includes(l.role))add(l.role,l);if(l.ask>0)calib[l.role].push([l.ask,l.win]);}
  if(priced.length===3){add('favourite',[...priced].sort((a,b)=>b.ask-a.ask)[0]);add('longshot',[...priced].sort((a,b)=>a.ask-b.ask)[0]);}
}
const st=a=>{const n=a.length,m=n?a.reduce((x,y)=>x+y,0)/n:0,sd=n>1?Math.sqrt(a.reduce((x,y)=>x+(y-m)**2,0)/(n-1)):0;return {n,mean:m,t:sd?m/(sd/Math.sqrt(n)):0};};
function signP(a,iters=20000){const obs=a.reduce((x,y)=>x+y,0);let c=0;let seed=12345;const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648;
  for(let i=0;i<iters;i++){let s=0;for(const x of a)s+=rnd()<.5?x:-x;if(s>=obs)c++;}return (c+1)/(iters+1);}
const design=Object.entries(bets).map(([k,v])=>{const d=v.filter(b=>b.t<SPLIT);return {name:k,base:st(d.map(b=>b.p)),stress:st(d.map(b=>b.ps))};});
const fin=design.filter(d=>d.base.n>=100&&d.base.mean>0&&d.stress.mean>0).sort((a,b)=>b.stress.t-a.stress.t).slice(0,3);
const later=fin.map(d=>{const l=bets[d.name].filter(b=>b.t>=SPLIT),s=l.map(b=>b.ps),S=st(s);const p=signP(s);
  return {name:d.name,base:st(l.map(b=>b.p)),stress:S,signP:p,pass:S.n>=100&&S.mean>0&&S.t>2.4&&p<=.05/fin.length};});
const cal=Object.fromEntries(Object.entries(calib).map(([k,v])=>[k,{n:v.length,meanAsk:v.reduce((a,x)=>a+x[0],0)/v.length,winRate:v.reduce((a,x)=>a+x[1],0)/v.length}]));
const med=a=>{a=[...a].sort((x,y)=>x-y);return a[a.length>>1];};
const r={used,skipped,yesAskSum:{n:sums.length,median:med(sums),min:Math.min(...sums)},calibration:cal,design,finalists:fin.map(d=>d.name),later};
console.log(JSON.stringify(r,null,1));writeFileSync('research/sports/soccer.json',JSON.stringify(r,null,1));
