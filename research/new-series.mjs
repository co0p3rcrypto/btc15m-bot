// Pre-registration 7: untested World up-or-down series.
// A: established series, method of Pre-registration 2 B (design → one test). B: new series, diagnostic only.
// node research/new-series.mjs
import {readFileSync,writeFileSync} from 'node:fs';
const A=JSON.parse(readFileSync('research/data/world-new-a.json'));
const Bd=JSON.parse(readFileSync('research/data/world-new-b.json'));
const snaps=JSON.parse(readFileSync('research/data/spreads-new.json'));
const FRACS=[.2,.4,.6],SPLIT=Date.UTC(2026,9,22)/1000,END=Date.UTC(2026,11,14)/1000,B_END=Date.UTC(2026,11,16)/1000;
const sum=x=>x.reduce((a,b)=>a+b,0),med=x=>{const s=[...x].sort((a,b)=>a-b);return s[s.length>>1];};
const BANDS=[[.15,.25],[.25,.35],[.35,.45],[.45,.55],[.55,.65],[.65,.70]];
function load(data){
  const out={};
  for(const [s,wins] of Object.entries(data)){
    const live=(snaps[s]||[]).filter(x=>x.bid>0&&x.ask<1&&x.ask>=x.bid&&x.frac<.7);
    const hs=live.length?med(live.map(x=>(x.ask-x.bid)/2)):.05;
    const rows=Object.entries(wins).filter(([,v])=>v).map(([t,v])=>({t:+t,...v}));
    out[s]={halfSpread:hs,snapshots:live.length,fallback:!live.length,windows:rows.length,
      first:rows.length?Math.min(...rows.map(r=>r.t)):null,rows};
  }
  return out;
}
// Identical to thin-markets.mjs cellStats.
function cellStats(rows,hs,fi,lo,hi,fav,from,to){
  const x=[];
  for(const r of rows){if(r.t<from||r.t>=to)continue;const p=r.p[fi];if(!(p>0&&p<1))continue;
    for(const [q,won] of [[p,r.up],[1-p,!r.up]]){
      if(q<lo||q>=hi&&hi<.7||q>hi)continue;if((q>=.5)!==fav)continue;
      const entry=(q+hs+.01)/.97;if(entry>=1)continue;x.push(won?1/entry-1:-1);}}
  const n=x.length,m=n?sum(x)/n:0,sd=n>1?Math.sqrt(sum(x.map(v=>(v-m)**2))/(n-1)):1;
  return {n,net:m,t:n>1?m/(sd/Math.sqrt(n)):0};
}
function cellsOf(series,from,to){
  const cells=[];
  for(const [s,S] of Object.entries(series))for(let fi=0;fi<3;fi++)for(const [lo,hi] of BANDS)for(const fav of [false,true]){
    if(hi<=.5&&fav||lo>=.5&&!fav)continue;
    const d=cellStats(S.rows,S.halfSpread,fi,lo,hi,fav,from,to);
    if(d.n<30)continue;
    cells.push({series:s,checkpoint:FRACS[fi],band:`${Math.round(lo*100)}–${Math.round(hi*100)}¢`,side:fav?'favourite':'underdog',lo,hi,fav,fi,design:d});
  }
  return cells;
}
function calibrate(s,S,filter=()=>true){
  const bins=Array.from({length:10},()=>({n:0,p:0,y:0}));let br=0,n=0,up=0;
  for(const r of S.rows){if(!filter(r))continue;const p=r.p[1];if(!(p>0&&p<1))continue;const b=bins[Math.min(9,Math.floor(p*10))];
    b.n++;b.p+=p;b.y+=r.up;br+=(p-r.up)**2;n++;up+=r.up;}
  return {series:s,halfSpread:S.halfSpread,snapshots:S.snapshots,fallback:S.fallback,windows:S.windows,first:S.first,brier:n?br/n:null,n,upRate:n?up/n:null,
    bins:bins.map((b,i)=>({bin:`${i*10}–${i*10+10}`,n:b.n,price:b.n?b.p/b.n:null,rate:b.n?b.y/b.n:null}))};
}
const strip=({lo,hi,fav,fi,...c})=>c;

// A
const sa=load(A),cellsA=cellsOf(sa,0,SPLIT);
const candA=cellsA.filter(c=>c.design.net>0&&c.design.t>2).sort((a,b)=>b.design.t-a.design.t);
const testedA=candA.slice(0,3).map(c=>{const S=sa[c.series],r=cellStats(S.rows,S.halfSpread,c.fi,c.lo,c.hi,c.fav,SPLIT,END);
  return {...c,test:r,pass:r.t>2.4&&r.net>0};});
const calA=Object.entries(sa).map(([s,S])=>calibrate(s,S));
const strongestA=[...cellsA].sort((a,b)=>b.design.t-a.design.t).slice(0,5);

// B
for(const s of Object.keys(Bd))for(const t of Object.keys(Bd[s]))if(+t>=B_END)delete Bd[s][t];
const sb=load(Bd),cellsB=cellsOf(sb,0,B_END);
const watch=cellsB.filter(c=>c.design.net>0&&c.design.t>2).sort((a,b)=>b.design.t-a.design.t);
const regular=r=>{const d=new Date(r.t*1000),m=d.getUTCHours()*60+d.getUTCMinutes(),w=d.getUTCDay();return w>=1&&w<=5&&m>=870&&m<1260;};
const calB=Object.entries(sb).map(([s,S])=>({...calibrate(s,S),
  sessions:/ANT|NVDA/.test(s)?{regular:calibrate(s,S,regular),other:calibrate(s,S,r=>!regular(r))}:null}));

const fmt=c=>`${c.series} ${c.checkpoint} ${c.band} ${c.side} n ${c.design.n} net ${(c.design.net*100).toFixed(1)}% t ${c.design.t.toFixed(2)}`;
for(const c of [...calA,...calB]){console.log(`${c.series.padEnd(10)} n ${c.n} half-spread ${(c.halfSpread*100).toFixed(1)}¢${c.fallback?' (fallback)':''} Brier ${c.brier?.toFixed(3)} up ${(c.upRate*100).toFixed(1)}%`);
  console.log('   ',c.bins.filter(b=>b.n>=20).map(b=>`${b.bin}:${(b.price*100).toFixed(0)}→${(b.rate*100).toFixed(0)}`).join(' '));
  if(c.sessions)for(const [k,v] of Object.entries(c.sessions))console.log('    ',k,'n',v.n,'Brier',v.brier?.toFixed(3),'up',(v.upRate*100).toFixed(1)+'%');}
console.log('A cells',cellsA.length,'candidates',candA.length);
for(const c of strongestA)console.log('  strongest',fmt(c));
for(const c of testedA)console.log('TEST',c.series,c.checkpoint,c.band,c.side,`n ${c.test.n} net ${(c.test.net*100).toFixed(1)}% t ${c.test.t.toFixed(2)} →`,c.pass?'PASS':'fail');
console.log('B cells',cellsB.length,'watch list',watch.length);for(const c of watch)console.log('  watch',fmt(c));

const round=(_,v)=>typeof v==='number'?+v.toFixed(5):v;
writeFileSync('backtestnew.json',JSON.stringify({tier:'chart_proxy',prereg:'research/PREREG-EDGE.md#pre-registration-7',
  a:{design:'8 Jul – 22 Oct 2026',test:'22 Oct – 14 Dec 2026',calibration:calA,cells:cellsA.length,
    strongest:strongestA.map(strip),candidates:candA.map(strip),tested:testedA.map(strip)},
  b:{period:'launch – 16 Dec 2026',calibration:calB,cells:cellsB.length,watch:watch.map(strip),
    forward:'Same cell, recorded World ask, first 2,000 windows after 17 Dec 2026; pass t > 2.4 and net > 0'}},round)+'\n');
