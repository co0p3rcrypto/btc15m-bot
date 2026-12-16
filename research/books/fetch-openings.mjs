// Only open-time fields, fetched in batches. Final prices and results are never cached here.
import {mkdirSync,readFileSync,existsSync,writeFileSync,renameSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {tickerAt,minutesOf} from '../../world-quotes.mjs';
import {END,START,WEEK} from './ledger.mjs';
import {request} from './fetch.mjs';
const ROOT='research/data/history/opens';
const seriesList=['WXBTC5M','WXBTC15M','WXBTC60M'];

export function opening(m,series){
  const t=m.openTime,price=Number(m.metadata?.open_price)/1e11,feed=m.metadata?.feed_id_hex;
  const step=minutesOf(series)*60;
  if(!Number.isSafeInteger(t)||t%step||m.closeTime!==t+step||m.ticker!==tickerAt(series,t*1000).ticker)
    throw Error('Bad market time or identity '+m.ticker);
  if(!(price>0&&Number.isFinite(price))||!/^[0-9a-f]{64}$/i.test(feed))return [t,null];
  return [t,{price,feed:feed.toLowerCase()}];
}

export async function fetchOpenings(){
  mkdirSync(ROOT,{recursive:true});
  const complete={};
  for(const series of seriesList){
    const groups={};
    let offset=0,previous=-1;
    while(true){
      const file=ROOT+'/'+series+'-'+offset+'.json';
      let batch;
      if(existsSync(file))batch=JSON.parse(readFileSync(file));
      else{
        const q=new URLSearchParams({seriesTicker:series,withNestedMarkets:'true',limit:'200',
          sortBy:'strikeDate',sortOrder:'asc',cursor:String(offset)});
        const res=await request('https://markets-api-proxy.world-xyz.workers.dev/api/v1/events?'+q);
        if(!res?.events?.length)throw Error('Missing events '+series+' '+offset);
        batch={rows:res.events.map(e=>{
          if(e.seriesTicker!==series||e.markets?.length!==1)throw Error('Wrong series');
          return opening(e.markets[0],series);
        }),cursor:res.cursor??null};
        writeFileSync(file+'.part',JSON.stringify(batch));
        renameSync(file+'.part',file);
        await wait(350);
      }
      for(const [t,meta] of batch.rows){
        if(!Number.isSafeInteger(t)||t<=previous)throw Error('Duplicate or unsorted opening '+t);
        previous=t;
        if(t>=START+4*WEEK-2700&&t<END&&(series!=='WXBTC5M'||t%900===0))groups[t]=meta;
      }
      if(previous>=END-minutesOf(series)*60)break;
      if(Number(batch.cursor)!==offset+batch.rows.length)throw Error('Unexpected cursor '+series);
      offset=Number(batch.cursor);
      if(offset%4000===0)console.log(series,offset);
    }
    complete[series]=groups;
    console.log(series,'openings',Object.keys(groups).length,'without strike or feed',Object.values(groups).filter(x=>!x).length);
  }
  writeFileSync(ROOT+'.json.part',JSON.stringify(complete));
  renameSync(ROOT+'.json.part',ROOT+'.json');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await fetchOpenings()
