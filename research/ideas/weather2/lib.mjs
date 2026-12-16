// Shared helpers for the weather2 forecast study. Offline only.
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {readMetar,toF,bucket} from '../../weather/metar.mjs';
export {bucket,toF};
export const cities=JSON.parse(readFileSync('research/ideas/weather2/cities.json'));
export const byIcao=Object.fromEntries(Object.entries(cities).map(([k,c])=>[c.icao,{code:k,...c}]));
// UTC offset (s) of tz at epoch t.
function offset(tz,t){
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:tz,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}).formatToParts(new Date(t*1000)).map(x=>[x.type,x.value]));
  return (Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second)/1000)-t;
}
// Epoch of local time `hh:00` on date `d` (YYYY-MM-DD) in tz.
export function localTs(d,tz,hh=0){
  const guess=Date.parse(d+'T00:00:00Z')/1000+hh*3600;let t=guess-offset(tz,guess);t=guess-offset(tz,t);return t;
}
export const addDays=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*864e5).toISOString().slice(0,10);
// Settlement-style local-day max (market unit, integer) from weather2 METAR: tenths T group + 6h max groups (as settle-check.mjs).
const met={};
export function dayMax(icao,d,tz,unit){
  const obs=(met[icao]??=readMetar('../weather2/metar/'+icao));
  const start=localTs(d,tz),end=localTs(addDays(d,1),tz);
  const day=obs.filter(o=>o.ts>=start&&o.ts<end);if(day.length<18)return null;
  const maxC=Math.max(...day.map(o=>o.c)),max6=Math.max(-99,...day.filter(o=>o.max6!=null&&o.ts>=start+6*3600).map(o=>o.max6));
  const m=Math.max(maxC,max6);return unit==='F'?Math.round(toF(m)):Math.round(m);
}
// Open-Meteo hourly daily max for local date d, field f ('temperature_2m_previous_day1' etc.), °F.
const om={};
export function omMax(code,d,f){
  const j=(om[code]??=JSON.parse(readFileSync('research/data/weather2/openmeteo/'+code+'.json')));
  const v=[];j.hourly.time.forEach((t,i)=>{if(t.startsWith(d))v.push(j.hourly[f][i]);});
  return v.length===24&&v.every(x=>x!=null)?Math.max(...v):null;
}
// NBM (NBS) daytime max for local date d from the run at `runHourZ` UTC on `runDate`: txn at ftime d+1 00Z. °F.
const nbs={};
export function nbsMax(icao,d,runDate,runHourZ){
  if(!existsSync('research/data/weather2/nbs/'+icao+'.csv'))return null;
  const rows=(nbs[icao]??=(()=>{const L=readFileSync('research/data/weather2/nbs/'+icao+'.csv','utf8').trim().split('\n');const h=L[0].split(',');
    const iR=h.indexOf('runtime'),iF=h.indexOf('ftime'),iT=h.indexOf('txn'),iS=h.indexOf('xnd');const m=new Map();
    for(const l of L.slice(1)){const c=l.split(',');if(c[iT]!=='')m.set(c[iR]+'|'+c[iF],{txn:+c[iT],xnd:c[iS]===''?null:+c[iS]});}return m;})());
  return rows.get(runDate+' '+String(runHourZ).padStart(2,'0')+':00:00|'+addDays(d,1)+' 00:00:00')??null;
}
export const cvt=(f,unit)=>unit==='F'?f:(f-32)*5/9;
// Normal / Student-t CDFs.
export function Phi(x){const t=1/(1+.2316419*Math.abs(x)),d=.3989423*Math.exp(-x*x/2);const p=d*t*(.3193815+t*(-.3565638+t*(1.781478+t*(-1.821256+t*1.330274))));return x>0?1-p:p;}
export function tcdf(x,nu){ // regularized incomplete beta via continued fraction
  const xb=nu/(nu+x*x);const ib=betai(nu/2,.5,xb);return x>0?1-ib/2:ib/2;}
function betai(a,b,x){if(x<=0)return 0;if(x>=1)return 1;const lb=lgamma(a+b)-lgamma(a)-lgamma(b);const bt=Math.exp(lb+a*Math.log(x)+b*Math.log(1-x));
  return x<(a+1)/(a+b+2)?bt*betacf(a,b,x)/a:1-bt*betacf(b,a,1-x)/b;}
function betacf(a,b,x){let c=1,d=1-(a+b)*x/(a+1);d=1/d;let h=d;for(let m=1;m<200;m++){const m2=2*m;let aa=m*(b-m)*x/((a-1+m2)*(a+m2));d=1+aa*d;c=1+aa/c;d=1/d;h*=d*c;
  aa=-(a+m)*(a+b+m)*x/((a+m2)*(a+1+m2));d=1+aa*d;c=1+aa/c;d=1/d;const del=d*c;h*=del;if(Math.abs(del-1)<1e-10)break;}return h;}
function lgamma(z){const g=7,c=[0.99999999999980993,676.5203681218851,-1259.1392167224028,771.32342877765313,-176.61502916214059,12.507343278686905,-0.13857109526572012,9.9843695780195716e-6,1.5056327351493116e-7];
  if(z<.5)return Math.log(Math.PI/Math.sin(Math.PI*z))-lgamma(1-z);z-=1;let x=c[0];for(let i=1;i<g+2;i++)x+=c[i]/(z+i);const t=z+g+.5;return .5*Math.log(2*Math.PI)+(z+.5)*Math.log(t)-t+Math.log(x);}
// P(integer settlement in [lo,hi]) given location mu, scale s, family {nu:Infinity|number}.
export function bucketProb(lo,hi,mu,s,nu){
  const F=x=>!Number.isFinite(x)?(x>0?1:0):(nu===Infinity?Phi((x-mu)/s):tcdf((x-mu)/s,nu));
  return F(hi+.5)-F(lo-.5);
}
// All World WXHIGHTEMP event files: settled (data/weather + data/weather2/world) and closed-unsettled (flagged).
export function loadEvents(){
  const out=[];
  for(const [dir,settled] of [['research/data/weather/',true],['research/data/weather2/world/',true],['research/data/weather2/world_unsettled/',false]]){
    if(!existsSync(dir))continue;
    for(const f of readdirSync(dir).filter(f=>f.endsWith('.json'))){const e=JSON.parse(readFileSync(dir+f));e.settled=settled;out.push(e);}
  }
  return out;
}
export const cost=(ask,extra=0)=>(ask+.005+extra)/.97+.01;
