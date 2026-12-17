import {priceSeries,outcomes,readData,indexed,loadBook} from '../../books/archive.mjs';
import {START,END,WEEK,quoteProblem,serialize,sum} from '../../books/ledger.mjs';
import {score} from './long.mjs';
import {signal} from './signal.mjs';
import x from './extended.json' with {type:'json'};
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const panel=readData('renewal-panel.json'),paths=readData('renewal-mid.json'),px=priceSeries(),labels=outcomes();
const tail=readData('renewal-tail.json'),prices=new Map(),pool=[];
for(const day of [14,15,16]){
 const csv=execFileSync('unzip',['-p','research/data/binance1s/BTCUSDT-1s-2026-12-'+day+'.zip'],{encoding:'utf8',maxBuffer:48000000});
 for(const line of csv.trim().split('\n')){const z=line.split(',');prices.set(Number(z[0])/1e6,Math.fround(+z[4]));}
}
const get=t=>t<END?px(t):t<1797465600?prices.get(t):tail[t-1797465600];
import {frozen} from './frozen.mjs';
import selected from './veto-spot.json' with {type:'json'};
for(let t=x.start;t<x.stop;t+=900){
 const i=(t-START)/900;
 let path,b,a,f;
 if(t>=START&&t<END){
  [,,,b,a,f]=panel[i];path=paths[i][1];
 }else{
  const book=indexed(readData((t<START?'renewal-early/':'renewal-check/')+t+'.json').book,t,316);
  b=book[300];a=book[305];f=book[315];
  path=Array.from({length:301},(_,j)=>book[j]&&book[j].spread<=.06?Math.round(book[j].mid*10000):null);
 }
 const r=frozen(t,get,path,b,a,f);
 if(!r)continue;
 const l=labels.get(t)??x.details.find(z=>z.t===t);
 pool.push({...r,up:l.up,settled:l.settled});
}
const {result:a,log}=score(pool,x.start,x.start+27*WEEK);
assert.equal(a.trades,72);assert.equal(a.wins,53);
assert(Math.abs(a.net-52.410428)<1e-7);
assert.deepEqual(a.weekly,selected.best.weekly);
console.log(a.trades,a.wins,a.net);
writeFileSync('research/data/frozen-log.json',serialize(log));
