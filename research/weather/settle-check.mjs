// Does World's winning bucket match the local-day METAR maximum? Definitional check, no prices. node research/weather/settle-check.mjs
import {readdirSync,readFileSync} from 'node:fs';
import {readMetar,toF,bucket} from './metar.mjs';
const met={},rows=[];
for(const f of readdirSync('research/data/weather')){
  const e=JSON.parse(readFileSync('research/data/weather/'+f));
  const icao=e.metadata.icao,obs=(met[icao]??=readMetar(icao));
  const start=e.close-86400,day=obs.filter(o=>o.ts>=start&&o.ts<e.close);
  const winners=e.markets.filter(m=>m.result==='yes');
  if(winners.length!==1){rows.push({event:e.event,problem:'winners '+winners.length});continue;}
  const w=bucket(winners[0].ticker,winners[0].title);
  const maxC=Math.max(...day.map(o=>o.c)),max6=Math.max(-99,...day.filter(o=>o.max6!=null&&o.ts>=start+6*3600).map(o=>o.max6));
  const v=w.unit==='F'?Math.round(toF(Math.max(maxC,max6))):Math.round(Math.max(maxC,max6));
  const vObs=w.unit==='F'?Math.round(toF(maxC)):Math.round(maxC);
  rows.push({event:e.event,unit:w.unit,n:day.length,win:[w.lo,w.hi],metar:vObs,withMax6:v,ok:v>=w.lo&&v<=w.hi,okObs:vObs>=w.lo&&vObs<=w.hi,
    diff:v<w.lo?v-w.lo:v>w.hi?v-w.hi:0});
}
const good=rows.filter(r=>r.ok),bad=rows.filter(r=>!r.ok&&!r.problem);
console.log('events',rows.length,'match (incl. 6h max)',good.length,'match (hourly only)',rows.filter(r=>r.okObs).length,'problems',rows.filter(r=>r.problem).length);
console.log('mismatch diffs (metar minus bucket edge):',JSON.stringify(bad.map(r=>r.diff).reduce((a,d)=>(a[d]=(a[d]||0)+1,a),{})));
for(const r of bad.slice(0,15))console.log(JSON.stringify(r));
