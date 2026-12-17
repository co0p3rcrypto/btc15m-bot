// Funding-rate history from Binance USDT-M, Bybit linear and OKX swaps (public, read-only). Resumable.
// node fetch_venues.mjs [bn] [by] [okx]     (default: all three, run concurrently; each venue paced on its own)
// Output: research/data/carry/{bn,by,okx}/<symbol>.json = [[settleTimeMs, rate, extra], ...] ascending.
//   bn extra = markPrice at settlement (null when blank); okx: rate = realizedRate, extra = fundingRate.
import {readFileSync,writeFileSync,existsSync,appendFileSync} from 'node:fs';
const D=new URL('../../data/carry/',import.meta.url).pathname;
const snap=JSON.parse(readFileSync(D+'ctx/snapshot.json','utf8'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const log=(v,s)=>{const l=`${new Date().toISOString()} [${v}] ${s}`;console.log(l);appendFileSync(D+'venues_fetch.log',l+'\n');};
function pacer(gapMs){let last=0;return async()=>{const w=last+gapMs-Date.now();if(w>0)await sleep(w);last=Date.now();};}
async function getJ(url,pace,v){
  for(let a=0;a<8;a++){await pace();
    try{const r=await fetch(url,{signal:AbortSignal.timeout(30000)});
      if(r.status===429||r.status===418||r.status===403){log(v,`HTTP ${r.status} backoff ${url}`);await sleep(30000*(a+1));continue;}
      if(!r.ok){log(v,`HTTP ${r.status} ${url}`);await sleep(3000*(a+1));continue;}
      return await r.json();}catch(e){log(v,`err ${e.message} ${url}`);await sleep(3000*(a+1));}}
  throw Error('giving up '+url);
}
const now=Date.now();
// ---- symbol lists
const norm=b=>{let m=b.match(/^(1000000|100000|10000|1000|100|1M)([A-Z0-9]+)$/);if(m&&!/^\d+$/.test(m[2]))return m[2];m=b.match(/^([A-Z]+)1000$/);if(m)return m[1];return b;};
const hlBases=new Set(snap.hl.main[0].universe.map(u=>u.name.startsWith('k')&&u.name[1]===u.name[1].toUpperCase()?u.name.slice(1):u.name));
const bnSyms=snap.bnInfo.symbols.filter(s=>s.contractType==='PERPETUAL'&&s.quoteAsset==='USDT').map(s=>({sym:s.symbol,start:s.onboardDate-864e5}));
const bnHave=new Set(snap.bnInfo.symbols.filter(s=>s.contractType==='PERPETUAL'&&s.quoteAsset==='USDT').map(s=>norm(s.baseAsset)));
const bnProbe=[...hlBases].filter(b=>!bnHave.has(b)).flatMap(b=>[b+'USDT','1000'+b+'USDT']);
const byList=snap.byInstr.filter(s=>s.contractType==='LinearPerpetual'&&s.quoteCoin==='USDT');
const bySyms=byList.map(s=>({sym:s.symbol,start:+s.launchTime}));
const byHave=new Set(byList.map(s=>norm(s.baseCoin)));
const allBases=new Set([...hlBases,...snap.bnInfo.symbols.filter(s=>s.contractType==='PERPETUAL'&&s.quoteAsset==='USDT').map(s=>norm(s.baseAsset))]);
const byProbe=[...allBases].filter(b=>!byHave.has(b)).flatMap(b=>[b+'USDT','1000'+b+'USDT']);
const okxSyms=snap.okxInstr.filter(s=>s.settleCcy==='USDT').map(s=>s.instId);

async function binance(){
  const v='bn',pace=pacer(650),list=[...bnSyms];
  if(existsSync(D+'bn_probe.json')){for(const sym of JSON.parse(readFileSync(D+'bn_probe.json','utf8')))list.push({sym,start:1567296000000,probe:true});}
  else for(const sym of bnProbe){const j=await getJ(`https://fapi.binance.com/fapi/v1/fundingRate?symbol=${sym}&startTime=1567296000000&limit=1`,pace,v).catch(()=>null);
    if(Array.isArray(j)&&j.length){list.push({sym,start:1567296000000,probe:true});log(v,`probe hit ${sym}`);}}
  let k=0;for(const {sym,start} of list){k++;const f=D+`bn/${sym}.json`;let rows=existsSync(f)?JSON.parse(readFileSync(f,'utf8')):[];
    let t=rows.length?rows.at(-1)[0]+1:Math.max(1567296000000,start);
    while(true){const j=await getJ(`https://fapi.binance.com/fapi/v1/fundingRate?symbol=${sym}&startTime=${t}&limit=1000`,pace,v);
      if(!Array.isArray(j)){log(v,`bad ${sym} ${JSON.stringify(j).slice(0,150)}`);break;}
      for(const x of j)rows.push([x.fundingTime,+x.fundingRate,x.markPrice===''||x.markPrice==null?null:+x.markPrice]);
      if(j.length)t=j.at(-1).fundingTime+1;if(j.length<1000)break;}
    writeFileSync(f,JSON.stringify(rows));if(k%25===0||k===list.length)log(v,`${k}/${list.length} ${sym} rows=${rows.length}`);}
}
async function bybit(){
  const v='by',pace=pacer(40),list=[...bySyms];
  if(existsSync(D+'by_probe.json')){for(const sym of JSON.parse(readFileSync(D+'by_probe.json','utf8')))list.push({sym,start:0,probe:true});}
  else for(const sym of byProbe){const j=await getJ(`https://api.bybit.com/v5/market/funding/history?category=linear&symbol=${sym}&limit=1`,pace,v).catch(()=>null);
    if(j?.retCode===0&&j.result?.list?.length){list.push({sym,start:0,probe:true});log(v,`probe hit ${sym}`);}}
  let k=0;const queue=[...list];const worker=async()=>{while(queue.length){const {sym,start}=queue.shift();k++;const f=D+`by/${sym}.json`;if(existsSync(f)){continue;}
    const rows=[];let end=now;
    while(true){const j=await getJ(`https://api.bybit.com/v5/market/funding/history?category=linear&symbol=${sym}&limit=200&endTime=${end}`,pace,v);
      if(j?.retCode!==0){log(v,`bad ${sym} ${JSON.stringify(j).slice(0,150)}`);break;}
      const L=j.result.list;for(const x of L)rows.push([+x.fundingRateTimestamp,+x.fundingRate,null]);
      if(L.length<200)break;const oldest=Math.min(...L.map(x=>+x.fundingRateTimestamp));if(oldest<=start)break;end=oldest-1;}
    rows.sort((a,b)=>a[0]-b[0]);const ded=rows.filter((r,i)=>!i||r[0]!==rows[i-1][0]);
    writeFileSync(f,JSON.stringify(ded));if(k%50===0||k===list.length)log(v,`${k}/${list.length} ${sym} rows=${ded.length}`);}};
  await Promise.all([worker(),worker(),worker(),worker()]);
}
async function okx(){
  const v='okx',pace=pacer(260);let k=0;
  for(const id of okxSyms){k++;const f=D+`okx/${id}.json`;if(existsSync(f))continue;const rows=[];let after='';
    while(true){const j=await getJ(`https://www.okx.com/api/v5/public/funding-rate-history?instId=${id}&limit=100${after?'&after='+after:''}`,pace,v);
      if(j?.code!=='0'){log(v,`bad ${id} ${JSON.stringify(j).slice(0,150)}`);break;}
      for(const x of j.data)rows.push([+x.fundingTime,+x.realizedRate,+x.fundingRate]);
      if(j.data.length<100)break;after=Math.min(...j.data.map(x=>+x.fundingTime));}
    rows.sort((a,b)=>a[0]-b[0]);writeFileSync(f,JSON.stringify(rows.filter((r,i)=>!i||r[0]!==rows[i-1][0])));
    if(k%50===0||k===okxSyms.length)log(v,`${k}/${okxSyms.length} ${id} rows=${rows.length}`);}
}
const which=process.argv.slice(2);const run=n=>!which.length||which.includes(n);
log('all',`bn ${bnSyms.length}+probe ${bnProbe.length}; by ${bySyms.length}+probe ${byProbe.length}; okx ${okxSyms.length}`);
await Promise.all([run('bn')&&binance().then(()=>log('bn','done')),run('by')&&bybit().then(()=>log('by','done')),run('okx')&&okx().then(()=>log('okx','done'))].filter(Boolean));
