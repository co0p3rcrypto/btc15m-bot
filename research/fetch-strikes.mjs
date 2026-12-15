// World opening strike per WXBTC15M window (metadata.open_price / 1e11). Public endpoint.
// node research/fetch-strikes.mjs <startUnix> <endUnix> <out.json>
import {writeFileSync,existsSync,readFileSync} from 'node:fs';
import {tickerFor} from '../world-shadow.mjs';
const [start,end,out]=[+process.argv[2],+process.argv[3],process.argv[4]];
const B='https://markets-api-proxy.world-xyz.workers.dev/api/v1';
const H={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const data=existsSync(out)?JSON.parse(readFileSync(out)):{};
const wins=[];for(let t=start;t<end;t+=900)if(!(t in data))wins.push(t);
async function get(url){for(let i=0;i<6;i++){try{const r=await fetch(url,{headers:H,signal:AbortSignal.timeout(15000)});if(r.status===404)return null;if(r.ok)return await r.json();}catch{}await sleep(500*2**i);}throw Error(url);}
let n=0;
async function worker(){while(wins.length){const t=wins.shift(),m=await get(`${B}/market/${tickerFor(t/900)}`);
  const s=Number(m?.metadata?.open_price)/1e11,d=/\$([\d,.]+)/.exec(m?.yesSubTitle||'');
  data[t]=s>0&&d&&Math.abs(s-Number(d[1].replaceAll(',','')))<.011?+s.toFixed(4):null;
  if(++n%1000===0){writeFileSync(out,JSON.stringify(data));console.log(n);}}}
await Promise.all(Array.from({length:6},worker));
writeFileSync(out,JSON.stringify(data));console.log('done',Object.values(data).filter(Boolean).length);
