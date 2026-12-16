// ESFADE.md Test 1b (amended: Yahoo 5m, to 17 Nov 23:59, >=100 fills): fade the S&P 15-minute move on WXBTC15M at s=300. Frozen rule, Protocol 9 replay.
// node research/ideas/extdata/esfade_score.mjs
import {readFileSync,writeFileSync} from 'node:fs';
import {intent,score} from '../../books/ledger.mjs';
import {loadBook,outcomes,quality} from '../../books/archive.mjs';
const X=JSON.parse(readFileSync('research/data/duka/esfade-x.json')),labels=outcomes(),q=quality();
const A=1781512200,B=1795478400,rows=[],diag=[];let refused=0;
for(let t=A;t<B;t+=900){const x=X[t];if(x==null)continue;const l=labels.get(t);if(!l)continue;
  const bk=loadBook('WXBTC15M',t,0,320,q);const m=bk[300]?.mid;if(m!=null)diag.push([x,Number(l.up)-m]);
  const side=x>=0.8?'no':x<=-0.8?'yes':null;if(!side)continue;
  const it=intent(bk,300,side);if(!it){refused++;continue;}rows.push({t,...it,up:l.up,settled:l.settled});}
const n=diag.length,mx=diag.reduce((a,d)=>a+d[0],0)/n,my=diag.reduce((a,d)=>a+d[1],0)/n;
let sxy=0,sx=0,sy=0;for(const [x,y] of diag){sxy+=(x-mx)*(y-my);sx+=(x-mx)**2;sy+=(y-my)**2;}const r=sxy/Math.sqrt(sx*sy);
const WEEK=604800,first=Math.min(...Object.keys(X).map(Number)),A2=A+Math.floor((first-A)/WEEK)*WEEK,E2=A2+Math.ceil((B-A2)/WEEK)*WEEK;
const res=score(rows,A2,E2),{base:b,stress:s,slow:w}=res;
const pass=b.trades>=100&&s.mean>0&&s.t>2.4&&s.signP!=null&&s.signP<=.05&&w.mean>0;
const out={replay:[new Date(A2*1000).toISOString().slice(0,10),new Date(E2*1000).toISOString().slice(0,10)],windowsWithX:n,r,tR:r*Math.sqrt((n-2)/(1-r*r)),signals:rows.length+refused,refused,fills:b.trades,wins:b.wins,
  weekly:{base:b.mean,stress:s.mean,slow:w.mean},tStress:s.t,signP:s.signP,ex5:b.ex5,pass};
console.log(out);writeFileSync('research/ideas/extdata/esfade-result.json',JSON.stringify({...out,detail:res},null,1));
