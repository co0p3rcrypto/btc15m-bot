// METAR readers for the weather research (IEM ASOS archive CSV with raw METAR). Offline only.
import {readFileSync} from 'node:fs';
// Returns [{ts (observation epoch s), c (°C, tenths when a T group exists, else whole degrees), max6 (°C or null)}].
export function readMetar(icao){
  const lines=readFileSync('research/data/metar/'+icao+'.csv','utf8').trim().split('\n').slice(1);
  const out=[];
  for(const line of lines){
    const [,valid,,...rest]=line.split(',');const raw=rest.join(',');
    const ts=Date.parse(valid.replace(' ','T')+':00Z')/1000;if(!Number.isFinite(ts))continue;
    let c=null;
    const tg=/ T([01])(\d{3})([01])(\d{3})/.exec(raw);
    if(tg)c=(tg[1]==='1'?-1:1)*Number(tg[2])/10;
    else{const m=/ (M?\d{2})\/(M?\d{2})? /.exec(' '+raw.split(' RMK')[0]+' ');if(m)c=(m[1].startsWith('M')?-1:1)*Number(m[1].replace('M',''));}
    const g6=/ 1([01])(\d{3})(?= |$)/.exec(raw.split(' RMK')[1]??'');
    const max6=g6?(g6[1]==='1'?-1:1)*Number(g6[2])/10:null;
    if(c!=null)out.push({ts,c,max6,tenths:!!tg});
  }
  return out.sort((a,b)=>a.ts-b.ts);
}
export const toF=c=>c*9/5+32;
// Bucket from a market ticker suffix and title: {lo, hi} inclusive in the market's unit, open ends as ±Infinity.
export function bucket(ticker,title){
  const unit=title.includes('°C')?'C':'F',suf=ticker.split('-').pop();
  let m;
  if((m=/^LT(-?\d+)$/.exec(suf)))return {unit,lo:-Infinity,hi:Number(m[1])-1};
  if((m=/^GE(-?\d+)$/.exec(suf)))return {unit,lo:Number(m[1]),hi:Infinity};
  if((m=/^B(-?\d+)$/.exec(suf))){const lo=Number(m[1]);const r=/(-?\d+)\s*[–-]\s*(-?\d+)°/.exec(title);return {unit,lo,hi:r?Number(r[2]):lo};}
  throw Error('Unknown bucket '+ticker);
}
