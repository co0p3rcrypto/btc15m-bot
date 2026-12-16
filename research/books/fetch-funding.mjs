// Hyperliquid /info is a read-only public data endpoint. No signing, wallet or order routes.
import {writeFileSync, mkdirSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
const H=3600000, start=Date.UTC(2026,5,15,8), end=start+26*168*H, since=start-170*H;
const info = async (type,params={}) => {
  if(!['spotMeta','fundingHistory','candleSnapshot'].includes(type)) throw Error('data only');
  for(let i=0; i<5; i++){
    await sleep(500*2**i);
    const res=await fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({type,...params}),signal:AbortSignal.timeout(30000)});
    if(res.ok) return res.json();
    if(res.status!==429 && res.status<500) throw Error('info '+type+' HTTP '+res.status);
  }
  throw Error('info unavailable, retry later');
};
const meta=await info('spotMeta');
const index=name=>meta.tokens.find(a=>a.name===name)?.index;
const spot=meta.universe.find(a=>a.tokens[0]===index('UBTC')&&a.tokens[1]===index('USDC'))?.name;
if(!spot) throw Error('Missing UBTC/USDC');
const funding=[];
for (let s=since; s<=end; s+=480*H) {
  const endTime=Math.min(end+H,s+480*H)-1;
  const chunk=await info('fundingHistory',{coin:'BTC',startTime:s,endTime});
  if(!Array.isArray(chunk)||chunk.some(x=>x.coin!=='BTC'||x.time<s||x.time>endTime)) throw Error('bad funding history');
  funding.push(...chunk);
}
const bars=async coin=>{
  const result=await info('candleSnapshot',{req:{coin,interval:'1h',startTime:start-H,endTime:end-1}});
  if (!Array.isArray(result)||result.some(x=>x.s!==coin||x.i!=='1h'||x.T!==x.t+H-1)) throw Error('bad bars');
  return result.map(x=>[x.t,Number(x.c),Number(x.h),Number(x.l)]);
};
const perpBars=await bars('BTC'),spotBars=await bars(spot);
console.log({spot,start,end,funding:funding.length,perpBars:perpBars.length,spotBars:spotBars.length});
mkdirSync('research/data',{recursive:true});
writeFileSync('research/data/hl-btc.json',JSON.stringify({start,end,spot,funding,spotBars,perpBars}));
