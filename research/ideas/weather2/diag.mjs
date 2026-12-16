// Diagnostics (not part of the pass/fail): is World's market maker sharper or staler than the forecasts?
// node research/ideas/weather2/diag.mjs → research/ideas/weather2/diag.json
import {readFileSync,writeFileSync} from 'node:fs';
import {cities,bucket,bucketProb,localTs,addDays,omMax,nbsMax,cvt,dayMax,loadEvents} from './lib.mjs';
const calib=JSON.parse(readFileSync('research/ideas/weather2/calib.json')),NU=5;
const events=loadEvents().filter(e=>e.settled);
const code=e=>e.event.split('-')[1];
const row=(arr,t)=>(arr??[]).find(r=>r.ts>=t&&r.ts<t+300);
// Market-implied bucket probabilities at t: YES mid (needs bid & ask), else 1 − NO mid, else YES ask/2; normalized.
function implied(e,t){
  const ps=[];let quoted=0;
  for(const m of e.markets){const k=bucket(m.ticker,m.title),y=row(m.yes,t),n=row(m.no,t);let p=null;
    if(y&&y.bid>0&&y.ask>0)p=(y.bid+y.ask)/2;else if(n&&n.bid>0&&n.ask>0)p=1-(n.bid+n.ask)/2;else if(y&&y.ask>0)p=Math.min(y.ask,1)/2;else if(n&&n.ask>0)p=Math.max(0,1-n.ask);
    if(y||n)quoted++;ps.push({k,p:p??0,win:m.result==='yes'});}
  const s=ps.reduce((a,b)=>a+b.p,0);if(quoted<3||s<=0)return null;
  for(const x of ps)x.p/=s;
  const w=(e.markets[0].title.includes('°C'))?1:2;
  const mean=ps.reduce((a,x)=>a+x.p*(Number.isFinite(x.k.lo)&&Number.isFinite(x.k.hi)?(x.k.lo+x.k.hi)/2:Number.isFinite(x.k.lo)?x.k.lo+w/2:x.k.hi-w/2),0);
  return {ps,mean};
}
function fc(e,src,t){const c=cities[code(e)],d=e.metadata.date;let f,cal;
  if(src==='om1'){f=omMax(code(e),d,'temperature_2m_previous_day1');cal=calib.cities.om1[code(e)];}
  if(src==='om0'){f=omMax(code(e),d,'temperature_2m');cal=calib.cities.om0[code(e)];}
  if(src==='nbs06'){f=nbsMax(c.icao,d,d,6)?.txn;cal=calib.cities.nbs06[code(e)];}
  if(src==='nbs18p'){f=nbsMax(c.icao,d,addDays(d,-1),18)?.txn;cal=calib.cities.nbs18p[code(e)];}
  if(f==null||!cal)return null;return {mu:cvt(f,c.unit)+cal.bias,scale:Math.max(.5,cal.sd*Math.sqrt(.6))};}
const out={byHour:{},headToHead:{},revision:null};
// 1) Market skill by hour before close vs forecasts, on the same event set (US °F events with all forecasts).
for(const h of [36,30,26,22,18,14,10]){
  const acc={n:0,mkt:{ae:0,ll:0}};const srcs=['om1','nbs06','om0'];for(const s of srcs)acc[s]={ae:0,ll:0};
  for(const e of events){const c=cities[code(e)];if(c.unit!=='F')continue;const t=e.close-h*3600;const im=implied(e,t);if(!im)continue;
    const truth=dayMax(c.icao,e.metadata.date,c.tz,c.unit);const F=Object.fromEntries(srcs.map(s=>[s,fc(e,s,t)]));if(truth==null||srcs.some(s=>!F[s]))continue;
    acc.n++;acc.mkt.ae+=Math.abs(im.mean-truth);acc.mkt.ll+=Math.log(Math.max(1e-4,im.ps.find(x=>x.win)?.p??1e-4));
    for(const s of srcs){acc[s].ae+=Math.abs(F[s].mu-truth);const w=e.markets.find(m=>m.result==='yes');const k=bucket(w.ticker,w.title);acc[s].ll+=Math.log(Math.max(1e-4,bucketProb(k.lo,k.hi,F[s].mu,F[s].scale,NU)));}
  }
  out.byHour[h]=Object.fromEntries(Object.entries(acc).map(([k,v])=>[k,k==='n'?v:{mae:+(v.ae/acc.n).toFixed(2),logScoreWin:+(v.ll/acc.n).toFixed(3)}]));
  const localNote=h===18?' (≈06:00 local)':'';
  console.log('h-before-close',h+localNote,'n',acc.n,'MAE °F  market',out.byHour[h].mkt.mae,'om1',out.byHour[h].om1.mae,'nbs06',out.byHour[h].nbs06.mae,'om0(lookahead)',out.byHour[h].om0.mae,
    '| logscore win-bucket market',out.byHour[h].mkt.logScoreWin,'om1',out.byHour[h].om1.logScoreWin,'nbs06',out.byHour[h].nbs06.logScoreWin,'om0',out.byHour[h].om0.logScoreWin);
}
// 2) Does the market mean move 22:00 D-1 → 06:00 D with the NBM 18Z(D-1) → 06Z(D) revision? Slope of Δmarket on Δforecast.
const pts=[];
for(const e of events){const c=cities[code(e)];if(c.unit!=='F')continue;const d=e.metadata.date;
  const a=implied(e,localTs(addDays(d,-1),c.tz,22)),b=implied(e,localTs(d,c.tz,6));const f0=nbsMax(c.icao,d,addDays(d,-1),18),f1=nbsMax(c.icao,d,d,6);
  if(a&&b&&f0&&f1)pts.push({dm:b.mean-a.mean,df:f1.txn-f0.txn,m06:b.mean,f06:f1.txn+(calib.cities.nbs06[code(e)]?.bias??0),truth:dayMax(c.icao,d,c.tz,c.unit)});}
const reg=(xs,ys)=>{const n=xs.length,mx=xs.reduce((a,b)=>a+b,0)/n,my=ys.reduce((a,b)=>a+b,0)/n;let sxy=0,sxx=0,syy=0;xs.forEach((x,i)=>{sxy+=(x-mx)*(ys[i]-my);sxx+=(x-mx)**2;syy+=(ys[i]-my)**2;});return {n,slope:sxy/sxx,corr:sxy/Math.sqrt(sxx*syy)};};
out.revision={...reg(pts.map(p=>p.df),pts.map(p=>p.dm)),meanAbsDf:pts.reduce((a,p)=>a+Math.abs(p.df),0)/pts.length,meanAbsDm:pts.reduce((a,p)=>a+Math.abs(p.dm),0)/pts.length};
// Residual information: does the market's 06:00 error correlate with the NBM 06Z deviation from market? (if market stale, truth−m06 ~ +(f06−m06))
const q=pts.filter(p=>p.truth!=null);out.residual=reg(q.map(p=>p.f06-p.m06),q.map(p=>p.truth-p.m06));
console.log('22:00→06:00 market move vs NBM revision',JSON.stringify(out.revision));
console.log('truth−market(06) on NBM06−market(06)',JSON.stringify(out.residual));
writeFileSync('research/ideas/weather2/diag.json',JSON.stringify(out,null,1));
