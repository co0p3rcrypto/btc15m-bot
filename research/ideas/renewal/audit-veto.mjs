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
import {replay} from '../../books/ledger.mjs';
import selected from './veto-spot.json' with {type:'json'};
for(const r of [...readData('long-orders.json').baseline,...x.details].sort((a,b)=>a.t-b.t)){
 const {t,side}=r;
 const b=t>=START&&t<END?loadBook('WXBTC15M',t,300,16):indexed(readData((t<START?'renewal-early/':'renewal-check/')+t+'.json').book,t+300,16);
 const q=b[0][side],a=b[5][side],fill=b[15][side];
 assert.equal(q.ts,t+300);assert.equal(a.ts,t+305);assert.equal(fill.ts,t+315);
 assert.equal(fill.ask,r.ten.ask);
 if(r.kind==='breakout'&&a.ask-a.bid>q.ask-q.bid)continue;
 const continuous=Array.from({length:11},(_,j)=>b[j+5]?.[side]).every(v=>!quoteProblem(v)&&v.ask<=r.limit+1e-12);
 pool.push({...r,continuous});
}
function run(lag,mode='base'){
 const rows=pool.filter(r=>lag===null||r.kind==='primary'||(r.side==='yes'?1:-1)*Math.log(get(r.t+305-lag)/get(r.t+290-lag))>=-.0001)
 .filter(r=>mode!=='continuous'||r.continuous).map(r=>mode==='cap'?{...r,ten:{...r.ten,ask:r.limit}}:r);
 const log=[],a=replay(rows,x.start,x.start+27*WEEK,{delay:10,log});
 const independent=rows.map(r=>((r.up===(r.side==='yes'))?Math.floor(970000/(r.ten.ask+.005)):0)-1010000);
 assert(Math.abs(sum(independent)/1e6-a.net)<1e-6);
 const weekly=a.weekly.slice(0,26);
 return {lag,mode,n:a.trades,wins:a.wins,net:a.net,mean:a.net/x.weeks,dd:a.drawdown,completeMean:sum(weekly)/26,target:weekly.filter(v=>v>=6).length,losing:weekly.filter(v=>v<0).length,zero:a.counts.slice(0,26).filter(v=>!v).length,log};
}
const ref=run(null),current=run(0);
assert.equal(ref.n,77);assert(Math.abs(current.net-selected.best.net)<1e-6);
const removed=ref.log.filter(v=>!current.log.some(z=>z.t===v.t));
const tests=[ref,current,...[1,2,3,5,10].map(v=>run(v)),run(0,'cap'),run(0,'continuous')].map(({log,...z})=>z);
console.table(tests);console.log(removed.map(v=>v.profit));
writeFileSync('research/ideas/renewal/audit-veto.json',serialize({tests,removed}));
