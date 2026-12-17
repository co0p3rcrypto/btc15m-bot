import {createHash} from 'node:crypto';
import {createReadStream,mkdirSync,createWriteStream,existsSync,renameSync,statSync} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
const base='https://huggingface.co/datasets/aliplayer1/polymarket-crypto-updown/resolve/ffb15ce5c9bdea2c98f3503973807ec4387c668e/';
const folder='research/data/outside/';
mkdirSync(folder,{recursive:true});
async function get(source,name,size,sha){
 const file=folder+name+'.parquet',part=file+'.part';
 if(!existsSync(file)){
  for(let n=0;n<6;n++){
   const start=existsSync(part)?statSync(part).size:0;
   if(start===size)break;
   assert(start<size);
   try{
    const r=await fetch(base+source,{headers:{Range:'bytes='+start+'-'+(size-1)},signal:AbortSignal.timeout(1800000)});
    if(!r.ok||start>0&&r.status!==206){await r.body?.cancel();throw Error('HTTP '+r.status);}
    if(r.status===206)assert.equal(r.headers.get('content-range'),'bytes '+start+'-'+(size-1)+'/'+size);
    await pipeline(r.body,createWriteStream(part,{flags:start?'a':'w'}));
   }catch(e){
    if(n===5||/HTTP 40[13]/.test(e.message))throw e;
    console.log('resume after',e.name);
    await wait(4000*(n+1));
   }
  }
 }
 const target=existsSync(file)?file:part;
 assert.equal(statSync(target).size,size);
 const hash=createHash('sha256');
 for await(const chunk of createReadStream(target))hash.update(chunk);
 assert.equal(hash.digest('hex'),sha);
 if(target!==file)renameSync(target,file);
 console.log('verified',name,size);
}
await get('data/markets.parquet','markets',13420321,'2cf01fea1659cc96193f2437e8b95a05429ad6bede359fe5d0193974c154219f');
await get('data/orderbook/crypto=BTC/timeframe=15-minute/part-0.parquet','bbo',1860192973,'9688c28b15aff7707181835ccc3549f11d02fbccc0b67f1bde5d9865507f8c4a');
