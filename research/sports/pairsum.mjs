// S3 (PAIRSUM.md): two-way game YES+YES sum below $1 after costs. Reads cached in-game books only.
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
const DIR='research/data/sports/ingame',leg=a=>(a+.005)/.97+.01;
const sums=[],games=[];let n=0;
for(const f of readdirSync(DIR).filter(f=>f.endsWith('.json'))){
  const g=JSON.parse(readFileSync(DIR+'/'+f));if(g.books.length!==2||g.books.some(b=>!b.yes?.length))continue;n++;
  const [a,b]=g.books.map(x=>new Map(x.yes.filter(p=>p.ask>0&&p.ask<1).map(p=>[p.slotId,p])));
  const slots=[...a.keys()].filter(k=>b.has(k)).sort((x,y)=>x-y);
  let hit=null;
  for(let i=0;i<slots.length;i++){const p=a.get(slots[i]),q=b.get(slots[i]);sums.push(p.ask+q.ask);
    if(!hit&&leg(p.ask)+leg(q.ask)<1){const nx=slots[i+1];const fp=nx!=null?1-leg(a.get(nx).ask)-leg(b.get(nx).ask):null;
      hit={event:g.event,ts:p.ts,a:p.ask,b:q.ask,cost:leg(p.ask)+leg(q.ask),depth:Math.min(p.askQty,q.askQty),fill:fp};}}
  if(hit)games.push(hit);
}
sums.sort((x,y)=>x-y);const q=p=>sums[Math.floor(p*(sums.length-1))];
const filled=games.filter(g=>g.fill!=null),late=games.filter(g=>g.ts>=Date.UTC(2026,11,8)/1000);
const r={games:n,minutes:sums.length,rawSum:{min:q(0),p01:q(.01),p05:q(.05),median:q(.5)},signals:games.length,fillProfit:filled.reduce((s,g)=>s+g.fill,0),since8Dec:late.length,
  pass:games.length>=10&&filled.reduce((s,g)=>s+g.fill,0)>0&&late.length>=3,events:games};
writeFileSync('research/sports/pairsum.json',JSON.stringify(r,null,1));
console.log({...r,events:games.slice(0,12)});
