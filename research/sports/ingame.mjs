// Pre-registration S2: NBA in-game World books against ESPN win probability. Offline only.
// node research/sports/ingame.mjs
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
const DIR='research/data/sports/ingame';
const cost=(ask,extra=0)=>(ask+.005+extra)/.97+.01;
const games=readdirSync(DIR).filter(f=>f.endsWith('.json')).map(f=>JSON.parse(readFileSync(DIR+'/'+f)))
  .filter(g=>g.wp.length>20&&g.books.length===2&&g.books.every(b=>b.yes?.length)&&g.books.filter(b=>b.result==='yes').length===1);
const at=(b,ts)=>b.yes.find(q=>q.ts>=ts&&q.ts<ts+60)??null;
function run(E,{extra=0,lag=60}={}){
  const trades=[];
  for(const g of games){
    const wp=g.wp.toSorted((a,b)=>a.ts-b.ts),end=wp.at(-1).ts,home=g.books.find(b=>b.side==='home'),away=g.books.find(b=>b.side==='away');
    let j=-1,done=false;
    for(let tau=Math.ceil((g.start+300)/60)*60;tau<end&&!done;tau+=60){
      while(j+1<wp.length&&wp[j+1].ts<=tau-30)j++;
      if(j<0)continue;
      const fh=wp[j].home,c=[];
      for(const [b,fair] of [[home,fh],[away,1-fh]]){const q=at(b,tau);if(!q||!(q.ask>0)||!(q.ask*q.askQty>=1))continue;
        const k=cost(q.ask);if(k<.15||k>.85)continue;c.push({b,fair,q,edge:fair-k});}
      const best=c.sort((x,y)=>y.edge-x.edge)[0];if(!best||best.edge<E)continue;
      done=true;
      const f=at(best.b,tau+lag);
      if(!f||!(f.ask>0)||f.ask>best.q.ask*1.03+1e-12||!(f.ask*f.askQty>=1))break;
      const price=cost(f.ask,extra)-.01,win=best.b.result==='yes';
      trades.push({event:g.event,start:g.start,tau,fair:best.fair,ask:f.ask,edge:best.edge,win,profit:(win?1/price:0)-1-.01});
    }
  }
  const st=xs=>{const n=xs.length,m=n?xs.reduce((a,b)=>a+b,0)/n:0,sd=n>1?Math.sqrt(xs.reduce((a,b)=>a+(b-m)**2,0)/(n-1)):0;return {n,mean:m,t:sd?m/(sd/Math.sqrt(n)):0};};
  const med=games.map(g=>g.start).sort((a,b)=>a-b)[games.length>>1];
  return {all:st(trades.map(t=>t.profit)),first:st(trades.filter(t=>t.start<med).map(t=>t.profit)),second:st(trades.filter(t=>t.start>=med).map(t=>t.profit)),
    winRate:trades.length?trades.filter(t=>t.win).length/trades.length:null,meanFair:trades.length?trades.reduce((a,t)=>a+t.fair,0)/trades.length:null,
    meanAsk:trades.length?trades.reduce((a,t)=>a+t.ask,0)/trades.length:null,trades};
}
const out={prereg:'research/sports/INGAME.md',games:games.length,variants:{}};
const f=r=>`n ${r.n} mean ${(r.mean*100).toFixed(1)}¢ t ${r.t.toFixed(2)}`;
console.log('games',games.length);
for(const E of [.05,.10]){
  const base=run(E),stress=run(E,{extra:.01}),slow=run(E,{lag:120});
  const pass=base.all.n>=60&&stress.all.mean>0&&slow.all.mean>0&&stress.all.t>2.4&&stress.first.mean>0&&stress.second.mean>0;
  out.variants['E'+E*100]={base,stress,slow,pass};
  console.log(`E ${E*100}¢ base ${f(base.all)} win ${(base.winRate*100).toFixed(0)}% fair ${base.meanFair?.toFixed(3)} ask ${base.meanAsk?.toFixed(3)} | +1¢ ${f(stress.all)} | +1min ${f(slow.all)} | halves ${f(stress.first)} / ${f(stress.second)} → ${pass?'PASS':'fail'}`);
}
writeFileSync('research/sports/ingame.json',JSON.stringify(out,null,1));
