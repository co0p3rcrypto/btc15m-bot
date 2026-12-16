// Read-only live recorder: Hyperliquid mids (xyz:ANT, xyz:NVDA, ZEC) every ~1 s, appended as JSON lines. node record_hl.mjs <seconds>
import fs from 'node:fs';
const OUT='/Users/cooperthorne/Downloads/btc15m-bot/research/data/new5m/hl_mids_live.jsonl',DUR=+process.argv[2]||7200,end=Date.now()+DUR*1000;
const post=b=>fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b),signal:AbortSignal.timeout(5000)}).then(r=>r.json());
while(Date.now()<end){const t0=Date.now();
  try{const [a,x]=await Promise.all([post({type:'allMids'}),post({type:'allMids',dex:'xyz'})]);
    fs.appendFileSync(OUT,JSON.stringify({ts:t0/1000,ZEC:+a.ZEC,ANT:+x['xyz:ANT'],NVDA:+x['xyz:NVDA']})+'\n');}catch(e){}
  await new Promise(r=>setTimeout(r,Math.max(0,1000-(Date.now()-t0))));}
