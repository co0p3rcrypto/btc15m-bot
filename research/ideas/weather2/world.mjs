// Read-only World JSON API helper (≤ 3 req/s). No credentials, no orders.
import {setTimeout as delay} from 'node:timers/promises';
const B='https://markets-api-proxy.world-xyz.workers.dev/api/v1/';
const headers={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
let next=0;
export async function get(url){
  for(let i=0;i<6;i++){
    while(next>Date.now())await delay(next-Date.now());
    next=Date.now()+350;
    try{const r=await fetch(B+url,{headers,signal:AbortSignal.timeout(25000)});if(r.ok)return await r.json();if(r.status===404)return null;
      if(r.status===400)throw Error('HTTP 400 '+url+' '+(await r.text()).slice(0,120));}
    catch(e){if(String(e.message).startsWith('HTTP 400')||i===5)throw e;}
    await delay(1000*2**i);
  }
}
