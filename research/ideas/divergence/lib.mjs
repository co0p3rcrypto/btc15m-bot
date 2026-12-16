// Polite read-only fetch helpers (<=3 req/s, retries with backoff) with on-disk cache.
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
export const DATA='/Users/cooperthorne/Downloads/btc15m-bot/research/data/divergence';
const CACHE=path.join(DATA,'cache');fs.mkdirSync(CACHE,{recursive:true});
const WH={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
export const WBASE='https://markets-api-proxy.world-xyz.workers.dev/api/v1';
let last=0;const gap=350;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export async function get(url,{headers={},cache=true}={}){
  const f=path.join(CACHE,crypto.createHash('sha1').update(url).digest('hex')+'.json');
  if(cache&&fs.existsSync(f))return JSON.parse(fs.readFileSync(f,'utf8'));
  for(let a=0;a<6;a++){
    const w=last+gap-Date.now();if(w>0)await sleep(w);last=Date.now();
    try{const r=await fetch(url,{headers:{'User-Agent':'research-client',...headers}});
      if(r.status===429||r.status>=500){await sleep(1000*2**a);continue;}
      if(!r.ok){const j={__error:r.status};if(r.status===404||r.status===400)fs.writeFileSync(f,JSON.stringify(j));return j;}
      const j=await r.json();if(cache)fs.writeFileSync(f,JSON.stringify(j));return j;
    }catch(e){await sleep(1000*2**a);}
  }
  throw Error('failed '+url);
}
export const world=(p,o)=>get(WBASE+'/'+p,{headers:WH,...o});
export const gamma=p=>get('https://gamma-api.polymarket.com/'+p);
export const clob=p=>get('https://clob.polymarket.com/'+p);
