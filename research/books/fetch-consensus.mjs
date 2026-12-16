// Price research only. Public metadata and anonymous taker prices, never a trading endpoint.
import {mkdirSync,existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {median,END} from './ledger.mjs';
const BASE='research/data/pm-twap',META=BASE+'/metadata.json';
const slug=t=>'btc-updown-15m-'+t;
let next=0;
async function request(url){
  if(!['gamma-api.polymarket.com','data-api.polymarket.com'].includes(url.hostname))throw Error('Unexpected data source');
  for(let i=0;i<6;i++){
    while(next>Date.now())await wait(next-Date.now());
    next=Date.now()+370;
    let res;
    try{
      res=await fetch(url,{signal:AbortSignal.timeout(25000)});
      if(res.ok)return await res.json();
    }catch(err){if(i===5)throw err;}
    if(res?.status===429)next=Date.now()+Math.max(30000,Number(res.headers.get('retry-after'))*1000||0);
    if(res?.status>=400&&res.status<500&&res.status!==429)throw Error('HTTP '+res.status);
    await res?.body?.cancel().catch(()=>{});
    await wait(1000*2**i);
  }
  throw Error('Public data unavailable');
}
const save=(file,x)=>{writeFileSync(file+'.part',JSON.stringify(x));renameSync(file+'.part',file);};
export function metadata(e,t){
  const m=e?.markets?.[0];
  if(e?.slug!==slug(t)||e?.markets?.length!==1||!m?.conditionId||Date.parse(e.endDate)!==(t+900)*1000||
    !m.description?.includes('btc-usd-twap-60s')||!(Number(e.eventMetadata?.priceToBeat)>0)||
    JSON.parse(m.outcomes).join('/')!=='Up/Down')return null;
  return {id:m.conditionId,opening:Number(e.eventMetadata.priceToBeat),close:e.eventMetadata.finalPrice==null?null:Number(e.eventMetadata.finalPrice)};
}
export function summarizeTrades(trades,t,id){
  const points=new Map();
  for(const x of trades){
    if(x.condition_id!==id||x.event_slug!==slug(t))throw Error('Wrong contract');
    const s=Number(x.timestamp)-t,p=Number(x.price);
    if(!Number.isInteger(s)||s<0||s>=600||!(p>0&&p<1)||!(Number(x.size)*p>=10))continue;
    if(!['Up','Down'].includes(x.outcome))throw Error('Ambiguous side');
    if(!points.has(s))points.set(s,[]);
    points.get(s).push(x.outcome==='Up'?p:1-p);
  }
  return [...points].map(([s,a])=>[s,median(a)]).sort((a,b)=>a[0]-b[0]);
}
async function collect(){
  mkdirSync(BASE,{recursive:true});
  const meta=existsSync(META)?JSON.parse(readFileSync(META)):{};
  const jobs=[];
  for(let t=1786350600;t<END;t+=900)if(!existsSync(BASE+'/'+t+'.json'))jobs.push(t);
  let done=0,missing=0;
  while(jobs.length){
    const group=jobs.splice(0,40);
    const unknown=group.filter(t=>!(t in meta));
    if(unknown.length){
      const url=new URL('https://gamma-api.polymarket.com/events');
      url.searchParams.set('limit','50');
      for(const t of unknown)url.searchParams.append('slug',slug(t));
      const data=await request(url);
      if(!Array.isArray(data))throw Error('Missing events');
      for(const t of unknown)meta[t]=metadata(data.find(e=>e.slug===slug(t)),t);
      save(META,meta);
    }
    async function one(){
      while(group.length){
        const t=group.shift(),m=meta[t];
        let cursor=null,rows=[];
        if(!m)missing++;
        else{
          // The API drops the market filter after page 1 and returns all markets newest first.
          // Keep only this market's rows and stop once trades predate the window.
          const seen=new Set();
          do{
            if(seen.has(cursor)||seen.size>400)throw Error('Bad pagination '+t);
            seen.add(cursor);
            const url=new URL('https://data-api.polymarket.com/v2/trades');
            if(cursor)url.searchParams.set('cursor',cursor);
            else url.search=new URLSearchParams({condition:m.id,limit:'1000',filter_type:'CASH',filter_amount:'10',taker_only:'true'}).toString();
            const data=await request(url);
            if(!Array.isArray(data.data)||!data.pagination)throw Error('Missing data '+t);
            rows.push(...data.data.filter(x=>x.condition_id===m.id));
            cursor=data.pagination.next_cursor;
            if(data.pagination.has_more&&!cursor)throw Error('Incomplete data '+t);
            if(data.data.length&&Math.min(...data.data.map(x=>Number(x.timestamp)))<t)break;
          }while(cursor);
        }
        save(BASE+'/'+t+'.json',m?{t,opening:m.opening,close:m.close,prices:summarizeTrades(rows,t,m.id)}:null);
        if(++done%400===0)console.log('markets',done,'missing',missing);
      }
    }
    await Promise.all(Array.from({length:4},one));
  }
  console.log('done',done,'missing',missing);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await collect();
