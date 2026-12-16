// Public, read-only forecast + observation archives for the 17 WXHIGHTEMP cities. No keys.
//  * Open-Meteo previous-runs API (best_match): hourly temperature_2m (latest), _previous_day1, _previous_day2, °F, local time.
//  * IEM ASOS raw METAR (same CSV layout as research/data/metar).
//  * IEM NBM text (model=NBS) runs, US stations only.
// Saves to research/data/weather2/{openmeteo,metar,nbs}/. node research/ideas/weather2/fetch-forecasts.mjs
import {mkdirSync,writeFileSync,existsSync,readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
const D='research/data/weather2',cities=JSON.parse(readFileSync('research/ideas/weather2/cities.json'));
for(const s of ['openmeteo','metar','nbs'])mkdirSync(D+'/'+s,{recursive:true});
const UA={'User-Agent':'weather-research (contact: none)'};
async function text(url,gap){
  for(let i=0;i<6;i++){
    await delay(gap);
    try{const r=await fetch(url,{headers:UA,signal:AbortSignal.timeout(120000)});const t=await r.text();
      if(r.ok&&!/Too many requests/i.test(t.slice(0,200)))return t;console.log('retry',r.status,t.slice(0,80));}
    catch(e){console.log('err',e.message);}
    await delay(15000*(i+1));
  }
  throw Error('failed '+url);
}
const START='2026-09-28',END='2026-12-18';
for(const [code,c] of Object.entries(cities)){
  const om=D+'/openmeteo/'+code+'.json';
  if(!existsSync(om)){
    const u='https://previous-runs-api.open-meteo.com/v1/forecast?latitude='+c.lat+'&longitude='+c.lon+
      '&hourly=temperature_2m,temperature_2m_previous_day1,temperature_2m_previous_day2&temperature_unit=fahrenheit&timezone='+encodeURIComponent(c.tz)+'&start_date='+START+'&end_date='+END;
    writeFileSync(om,await text(u,500));console.log('om',code);
  }
  const met=D+'/metar/'+c.icao+'.csv';
  if(!existsSync(met)){
    const st=c.icao.startsWith('K')?c.icao.slice(1):c.icao;
    const u='https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station='+st+'&data=tmpf&data=metar&year1=2026&month1=9&day1=28&year2=2026&month2=12&day2=18&tz=Etc/UTC&format=onlycomma&latlon=no&missing=M&trace=T&direct=no&report_type=3&report_type=4';
    writeFileSync(met,await text(u,6000));console.log('metar',code);
  }
  const nbs=D+'/nbs/'+c.icao+'.csv';
  if(c.icao.startsWith('K')&&!existsSync(nbs)){
    const u='https://mesonet.agron.iastate.edu/cgi-bin/request/mos.py?station='+c.icao+'&model=NBS&sts=2026-09-28T00:00Z&ets=2026-12-18T00:00Z&format=csv';
    writeFileSync(nbs,await text(u,6000));console.log('nbs',code);
  }
}
