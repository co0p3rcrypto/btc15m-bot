// Design-period-only feature screen on cached WXBTC15M books (no later-period data is read).
// Residual = outcome(up) - YES mid at decision second k. Features measured from World's own book only.
import {existsSync} from 'node:fs';
import {loadBook,outcomes} from '../books/archive.mjs';
import {fileFor} from '../books/fetch.mjs';
import {START,SPLIT} from '../books/ledger.mjs';
const labels=outcomes(),K=[120,300,600];const rows={};for(const k of K)rows[k]=[];
for(let t=START;t<SPLIT;t+=900){const l=labels.get(t);if(!l||!existsSync(fileFor('WXBTC15M',t)))continue;const b=loadBook('WXBTC15M',t,0,900);
  for(const k of K){const q=b[k],p=b[k-60],p10=b[k-10];if(!q?.yes||!q?.no||!p?.yes||!p10?.yes)continue;
    const mid=(q.yes.ask+q.yes.bid)/2;if(!(mid>.15&&mid<.85))continue;
    const midP=(p.yes.ask+p.yes.bid)/2,mid10=(p10.yes.ask+p10.yes.bid)/2;
    rows[k].push({t,res:Number(l.up)-mid,mid,
      qty:Math.log((q.yes.askQty+1e-9)/(q.no.askQty+1e-9)),          // MM shows more YES to sell -> ?
      bidq:Math.log((q.yes.bidQty+1e-9)/(q.no.bidQty+1e-9)),
      drift60:mid-midP, drift10:mid-mid10,
      spr:(q.yes.ask-q.yes.bid)-(q.no.ask-q.no.bid),
      over:q.yes.ask+q.no.ask-1});}}
const corr=(x,y)=>{const n=x.length,mx=x.reduce((a,b)=>a+b,0)/n,my=y.reduce((a,b)=>a+b,0)/n;let sxy=0,sx=0,sy=0;for(let i=0;i<n;i++){sxy+=(x[i]-mx)*(y[i]-my);sx+=(x[i]-mx)**2;sy+=(y[i]-my)**2;}return sxy/Math.sqrt(sx*sy);};
for(const k of K){const r=rows[k].filter(x=>Object.values(x).every(Number.isFinite));console.log('k',k,'n',r.length);
  for(const f of ['qty','bidq','drift60','drift10','spr','over']){const c=corr(r.map(x=>x[f]),r.map(x=>x.res));
    // top/bottom quintile residual gap in points
    const s=[...r].sort((a,b)=>a[f]-b[f]),q=Math.floor(s.length/5),lo=s.slice(0,q),hi=s.slice(-q);const m=a=>a.reduce((x,y)=>x+y.res,0)/a.length;
    console.log('  ',f.padEnd(8),'corr',c.toFixed(4),'t',(c*Math.sqrt(r.length)).toFixed(2),'Q5-Q1 resid pts',((m(hi)-m(lo))*100).toFixed(2),'Q1',(m(lo)*100).toFixed(2),'Q5',(m(hi)*100).toFixed(2));}}
