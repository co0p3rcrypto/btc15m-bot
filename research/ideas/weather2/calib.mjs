// Forecast-error calibration on 1 Oct – 30 Nov 2026 only (before any World event). No World prices.
// node research/ideas/weather2/calib.mjs  → research/ideas/weather2/calib.json
import {writeFileSync} from 'node:fs';
import {cities,dayMax,omMax,nbsMax,cvt,addDays,bucketProb} from './lib.mjs';
const C0='2026-10-01',C1='2026-11-30';
const rows=[];
for(const [code,c] of Object.entries(cities)){
  for(let d='2026-09-29';d<='2026-12-16';d=addDays(d,1)){
    const truth=dayMax(c.icao,d,c.tz,c.unit);
    const om1=omMax(code,d,'temperature_2m_previous_day1'),om2=omMax(code,d,'temperature_2m_previous_day2'),om0=omMax(code,d,'temperature_2m');
    const n06=nbsMax(c.icao,d,d,6),n00=nbsMax(c.icao,d,d,0),n18p=nbsMax(c.icao,d,addDays(d,-1),18),wrong=nbsMax(c.icao,addDays(d,-1),d,6);
    rows.push({code,d,unit:c.unit,truth,om1:om1==null?null:cvt(om1,c.unit),om2:om2==null?null:cvt(om2,c.unit),om0:om0==null?null:cvt(om0,c.unit),
      nbs06:n06?cvt(n06.txn,c.unit):null,nbs06sd:n06?.xnd??null,nbs00:n00?cvt(n00.txn,c.unit):null,nbs18p:n18p?cvt(n18p.txn,c.unit):null,nbsWrong:wrong?cvt(wrong.txn,c.unit):null});
  }
}
const cal=rows.filter(r=>r.d>=C0&&r.d<=C1&&r.truth!=null);
const stat=(xs)=>{const n=xs.length,m=xs.reduce((a,b)=>a+b,0)/n,sd=Math.sqrt(xs.reduce((a,b)=>a+(b-m)**2,0)/(n-1));return {n,bias:m,sd,mae:xs.reduce((a,b)=>a+Math.abs(b),0)/n};};
const out={window:[C0,C1],cities:{},pooled:{},family:{}};
for(const f of ['om1','om2','om0','nbs06','nbs18p','nbsWrong']){
  const per={};
  for(const code of Object.keys(cities)){const e=cal.filter(r=>r.code===code&&r[f]!=null).map(r=>r.truth-r[f]);if(e.length>=30)per[code]=stat(e);}
  out.cities[f]=per;
  out.pooled[f]={F:stat(cal.filter(r=>r.unit==='F'&&r[f]!=null).map(r=>r.truth-r[f])),C:cal.some(r=>r.unit==='C'&&r[f]!=null)?stat(cal.filter(r=>r.unit==='C'&&r[f]!=null).map(r=>r.truth-r[f])):null};
}
// Family choice (Normal vs Student-t) by calibration log-likelihood of the exact integer outcome, per-city bias and SD.
for(const f of ['om1','nbs06']){
  out.family[f]={};
  for(const nu of [Infinity,10,5,3]){
    let ll=0,n=0;
    for(const r of cal){const s=out.cities[f][r.code];if(!s||r[f]==null)continue;
      const sc=nu===Infinity?s.sd:s.sd*Math.sqrt((nu-2)/nu);
      ll+=Math.log(Math.max(1e-9,bucketProb(r.truth,r.truth,r[f]+s.bias,Math.max(sc,.5),nu)));n++;}
    out.family[f][nu===Infinity?'normal':'t'+nu]={n,meanLogLik:ll/n};
  }
}
writeFileSync('research/ideas/weather2/calib.json',JSON.stringify(out,null,1));
writeFileSync('research/data/weather2/forecast-table.json',JSON.stringify(rows));
const pr=(f)=>Object.entries(out.cities[f]).map(([k,s])=>k+' '+s.bias.toFixed(1)+'±'+s.sd.toFixed(1)).join(' | ');
for(const f of ['om1','om2','om0','nbs06','nbs18p','nbsWrong'])console.log(f.padEnd(8),'pooledF bias',out.pooled[f].F.bias.toFixed(2),'sd',out.pooled[f].F.sd.toFixed(2),'mae',out.pooled[f].F.mae.toFixed(2),'n',out.pooled[f].F.n,out.pooled[f].C?'C sd '+out.pooled[f].C.sd.toFixed(2):'');
console.log('om1  ',pr('om1'));console.log('nbs06',pr('nbs06'));console.log(JSON.stringify(out.family));
console.log('missing truth',rows.filter(r=>r.truth==null).length,'of',rows.length);
