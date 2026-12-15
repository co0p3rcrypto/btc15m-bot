// Pre-registration 2, section B: calibration and band rules on thinner World series.
// node research/thin-markets.mjs <spreads.json>
import {readFileSync,writeFileSync} from 'node:fs';
const data=JSON.parse(readFileSync('research/data/world-thin.json'));
const snaps=JSON.parse(readFileSync(process.argv[2]));
const FRACS=[.2,.4,.6],SPLIT=Date.UTC(2026,9,22)/1000,END=Date.UTC(2026,11,14)/1000;
const sum=x=>x.reduce((a,b)=>a+b,0),med=x=>{const s=[...x].sort((a,b)=>a-b);return s[s.length>>1];};
const BANDS=[[.15,.25],[.25,.35],[.35,.45],[.45,.55],[.55,.65],[.65,.70]];
const series={};
for(const [s,wins] of Object.entries(data)){
  const live=(snaps[s]||[]).filter(x=>x.bid>0&&x.ask<1&&x.ask>=x.bid&&x.frac<.7);
  const hs=live.length?med(live.map(x=>(x.ask-x.bid)/2)):.05; // fallback 5¢ if no snapshot (flagged below)
  const rows=Object.entries(wins).filter(([,v])=>v).map(([t,v])=>({t:+t,...v}));
  series[s]={halfSpread:hs,snapshots:live.length,windows:rows.length,medianVolume:med(rows.map(r=>r.vol)),rows};
}
// Cells: series × checkpoint × band of the price of the side bought × favourite/underdog.
function cellStats(rows,hs,fi,lo,hi,fav,from,to){
  const x=[];
  for(const r of rows){if(r.t<from||r.t>=to)continue;const p=r.p[fi];if(!(p>0&&p<1))continue;
    for(const [q,won] of [[p,r.up],[1-p,!r.up]]){
      if(q<lo||q>=hi&&hi<.7||q>hi)continue;if((q>=.5)!==fav)continue;
      const entry=(q+hs+.01)/.97;if(entry>=1)continue;x.push(won?1/entry-1:-1);}}
  const n=x.length,m=n?sum(x)/n:0,sd=n>1?Math.sqrt(sum(x.map(v=>(v-m)**2))/(n-1)):1;
  return {n,net:m,t:n>1?m/(sd/Math.sqrt(n)):0};
}
const cells=[];
for(const [s,S] of Object.entries(series))for(let fi=0;fi<3;fi++)for(const [lo,hi] of BANDS)for(const fav of [false,true]){
  if(hi<=.5&&fav||lo>=.5&&!fav)continue;
  const d=cellStats(S.rows,S.halfSpread,fi,lo,hi,fav,0,SPLIT);
  if(d.n<30)continue;
  cells.push({series:s,checkpoint:FRACS[fi],band:`${Math.round(lo*100)}–${Math.round(hi*100)}¢`,side:fav?'favourite':'underdog',lo,hi,fav,fi,design:d});
}
const strongest=[...cells].sort((a,b)=>b.design.t-a.design.t).slice(0,5); // information only
const candidates=cells.filter(c=>c.design.net>0&&c.design.t>2).sort((a,b)=>b.design.t-a.design.t);
const tested=candidates.slice(0,3).map(c=>{const S=series[c.series],r=cellStats(S.rows,S.halfSpread,c.fi,c.lo,c.hi,c.fav,SPLIT,END);
  return {...c,test:r,pass:r.t>2.4&&r.net>0};});
// Calibration diagnostic: YES price at 40% of the window vs outcome, 10-point bins; Brier vs coin flip.
const calibration=Object.entries(series).map(([s,S])=>{
  const bins=Array.from({length:10},()=>({n:0,p:0,y:0}));let br=0,n=0;
  for(const r of S.rows){const p=r.p[1];if(!(p>0&&p<1))continue;const b=bins[Math.min(9,Math.floor(p*10))];b.n++;b.p+=p;b.y+=r.up;br+=(p-r.up)**2;n++;}
  return {series:s,halfSpread:S.halfSpread,snapshots:S.snapshots,windows:S.windows,medianVolume:S.medianVolume,brier:br/n,n,
    bins:bins.map((b,i)=>({bin:`${i*10}–${i*10+10}`,n:b.n,price:b.n?b.p/b.n:null,rate:b.n?b.y/b.n:null}))};
});
for(const c of calibration){console.log(`${c.series.padEnd(10)} n ${c.n} half-spread ${(c.halfSpread*100).toFixed(1)}¢ (${c.snapshots} snaps) Brier ${c.brier.toFixed(3)} vol ${c.medianVolume}`);
  console.log('   ',c.bins.filter(b=>b.n>=20).map(b=>`${b.bin}:${(b.price*100).toFixed(0)}→${(b.rate*100).toFixed(0)}`).join(' '));}
console.log('cells',cells.length,'design candidates',candidates.length);
for(const c of strongest)console.log('  strongest',c.series,c.checkpoint,c.band,c.side,`n ${c.design.n} net ${(c.design.net*100).toFixed(1)}% t ${c.design.t.toFixed(2)}`);
for(const c of candidates.slice(0,8))console.log(' ',c.series,c.checkpoint,c.band,c.side,`n ${c.design.n} net ${(c.design.net*100).toFixed(1)}% t ${c.design.t.toFixed(2)}`);
for(const c of tested)console.log('TEST',c.series,c.checkpoint,c.band,c.side,`n ${c.test.n} net ${(c.test.net*100).toFixed(1)}% t ${c.test.t.toFixed(2)} →`,c.pass?'PASS':'fail');
writeFileSync('backtestthin.json',JSON.stringify({tier:'chart_proxy',prereg:'research/PREREG-EDGE.md#pre-registration-2',
  design:'1 Aug – 22 Oct 2026',test:'22 Oct – 14 Dec 2026',calibration,cells:cells.length,strongest:strongest.map(({lo,hi,fav,fi,...c})=>c),
  candidates:candidates.map(({lo,hi,fav,fi,...c})=>c),tested:tested.map(({lo,hi,fav,fi,...c})=>c)},(_,v)=>typeof v==='number'?+v.toFixed(5):v)+'\n');
