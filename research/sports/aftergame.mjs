// S4 (AFTERGAME.md): winner's YES still quoted below $1 after the final play. Cached files only.
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
const DIR='research/data/sports/ingame',leg=a=>(a+.005)/.97+.01,D8=Date.UTC(2026,11,8)/1000;
const ev=[],diag={games:0,withEnd:0,postQuotes:0,firstAsk:[],lastQuoteMin:[]};
for(const f of readdirSync(DIR).filter(f=>f.endsWith('.json'))){
  const g=JSON.parse(readFileSync(DIR+'/'+f));diag.games++;
  if(!g.wp?.length)continue;const end=Math.max(...g.wp.map(w=>w.ts));diag.withEnd++;
  const win=g.books.find(b=>b.result==='yes');if(!win?.yes?.length)continue;
  const post=win.yes.filter(p=>p.ts>=end+60&&p.ask>0&&p.ask<1).sort((a,b)=>a.ts-b.ts);
  const all=win.yes.filter(p=>p.ts>=end);if(all.length){diag.postQuotes++;diag.lastQuoteMin.push((all.at(-1).ts-end)/60);}
  if(post.length)diag.firstAsk.push(post[0].ask);
  for(let i=0;i<post.length;i++){const p=post[i];if(!(leg(p.ask)<1&&p.ask*p.askQty>=1))continue;
    const nx=win.yes.find(x=>x.ts>p.ts&&x.ts<=p.ts+120);const fill=nx&&nx.ask>0&&nx.ask<1?leg(nx.ask):null;
    ev.push({event:g.event,start:g.start,end,ts:p.ts,minAfter:(p.ts-end)/60,ask:p.ask,depth:p.ask*p.askQty,fillAsk:nx?.ask??null,profit:fill!=null&&fill<1?1-fill:null});break;}
}
const med=a=>{a=[...a].sort((x,y)=>x-y);return a.length?a[a.length>>1]:null;};
const filled=ev.filter(e=>e.profit!=null);
const r={...diag,firstAsk:{n:diag.firstAsk.length,median:med(diag.firstAsk),min:Math.min(...diag.firstAsk)},lastQuoteMin:{median:med(diag.lastQuoteMin),max:Math.max(...diag.lastQuoteMin)},
  signals:ev.length,filled:filled.length,profit:filled.reduce((s,e)=>s+e.profit,0),since8Dec:filled.filter(e=>e.start>=D8).length,
  medianDepth:med(filled.map(e=>e.depth))};
r.pass=r.filled>=20&&r.profit>0&&r.since8Dec>=5;
console.log(r);console.log(ev.slice(0,10));
writeFileSync('research/sports/aftergame.json',JSON.stringify({...r,events:ev},null,1));
