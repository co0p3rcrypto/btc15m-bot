// Match a World event ("A vs B", strikeDate) to an ESPN game by kickoff time and team names.
const ALIAS={st:'state',univ:'',u:'',the:'',saint:'st',mt:'mount',ft:'fort',n:'north',s:'south',e:'east',w:'west',so:'southern',no:'northern'};
export const norm=s=>(s??'').toLowerCase().replace(/&/g,' and ').replace(/\(([^)]*)\)/g,' $1 ').replace(/[^a-z0-9 ]/g,' ').split(/\s+/).filter(Boolean).map(w=>w==='st'?'state':w);
const sim=(a,b)=>{const A=new Set(norm(a)),B=new Set(norm(b));if(!A.size||!B.size)return 0;let i=0;for(const x of A)if(B.has(x))i++;return i/Math.max(A.size,B.size);};
export const teamScore=(w,t)=>Math.max(sim(w,t.loc),sim(w,t.name),sim(w,t.short),norm(w).join('')===(t.abbr??'').toLowerCase()?1:0);
export function splitTitle(title){const p=title.split(/\s+(?:vs\.?|@|at)\s+/i);return p.length===2?p:null;}
export function matchGame(e,games,tol=3*3600){
  const p=splitTitle(e.title);if(!p)return null;
  let best=null,bs=0;
  for(const g of games){
    if(Math.abs(g.start-e.strikeDate)>tol)continue;
    const s1=Math.min(teamScore(p[0],g.away),teamScore(p[1],g.home)),s2=Math.min(teamScore(p[0],g.home),teamScore(p[1],g.away));
    const s=Math.max(s1,s2)-Math.abs(g.start-e.strikeDate)/1e6;
    if(s>bs){bs=s;best=g;}
  }
  return bs>=0.5?best:null;
}
