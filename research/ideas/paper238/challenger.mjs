// Separate public-data replay. Treat the original recorder as read-only.
import {request} from '../../books/fetch.mjs';
import {indexed} from '../../books/archive.mjs';
import {WEEK} from '../../books/ledger.mjs';
import {tickerAt} from '../../../world-quotes.mjs';
import {decide,pressure,account} from './rule.mjs';
import {existsSync,readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
const source='research/data/paper238/',root='research/data/challenger/';
const read=f=>JSON.parse(readFileSync(f));
const {start,end}=read(source+'status.json');
assert.equal(end-start,13*WEEK);
mkdirSync(root,{recursive:true});
function save(f,x){
 writeFileSync(root+f+'.tmp',JSON.stringify(x));
 renameSync(root+f+'.tmp',root+f);
}
async function bars(t,perp=false,eth=false){
 const base=perp?'https://fapi.binance.com/fapi/v1':'https://api.binance.com/api/v3';
 const from=t-306*60;
 const a=await request(base+'/klines?symbol='+(eth?'ETH':'BTC')+'USDT&interval=1m&startTime='+from*1000+'&limit=311');
 assert(a.length===311&&a.every((r,i)=>r[0]===(from+i*60)*1000&&r[6]===r[0]+59999&&+r[4]>0&&+r[5]>=0&&+r[9]>=0&&+r[9]<=+r[5]));
 return a;
}
async function candidate(t){
 const a=await bars(t),p=await bars(t,true),e=await bars(t,false,true);
 const im=x=>2*x.slice(-5).reduce((s,r)=>s+Number(r[9]),0)/x.slice(-5).reduce((s,r)=>s+Number(r[5]),0)-1;
 const u=im(a),v=im(e),move=a[310][4]-a[305][4];
 const premium=i=>Math.log(Math.fround(+p[i][4])/Math.fround(+a[i][4]));
 const d=i=>premium(i)-premium(i-5);
 const past=Array.from({length:60},(_,k)=>d(305-5*k));
 const avg=past.reduce((s,x)=>s+x,0)/60;
 const sd=Math.sqrt(past.reduce((s,x)=>s+(x-avg)**2,0)/59);
 const change=d(310);
 const flow=Math.min(Math.abs(u),Math.abs(v))>=.2&&u*v<0&&u*move<0;
 const shock=sd>0&&Math.abs(change)>=Math.max(.0001,2*sd)&&change*move>0;
 return {t,u,v,move,sd,change,flow,shock,vote:flow?u<0:shock?change<0:undefined};
}
if(process.argv.includes('--check')){console.log(await candidate(start-1800));process.exit();}
const rows=[];
let t=start,extra=0;
function status(error=null){
 save('status.json',{pid:process.pid,updated:new Date(),next:t,windows:(t-start)/900,extra,error,...account(rows,start,13)});
}
while(t<end){
 try{
  while(t<end&&existsSync(source+t+'.json')){
   const r=read(source+t+'.json');assert.equal(r.t,t);
   let order=r.order,leg='frozen';
   if(!order&&pressure(r.spot,r.perp)===undefined){
    const file=t+'.json';
    if(!existsSync(root+file))save(file,await candidate(t));
    const c=read(root+file);assert.equal(c.t,t);
    const b=indexed(r.book,t,316);
    const path=Array.from({length:301},(_,i)=>b[i]&&b[i].spread<=.06?Math.round(b[i].mid*10000):null);
    order=decide(t,s=>r.px[s-t+60],path,b[300],b[305],b[315],b[310],c.vote);
    leg=c.flow?'ETH':'basis';
   }
   if(order){
    const ticker=tickerAt('WXBTC15M',t*1000).ticker;
    const m=await request('https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+ticker);
    assert(m.ticker===ticker&&m.openTime===t&&m.closeTime===t+900);
    const settled=Math.max(t+900,m.closedAt||0)+60;
    if(m.status!=='finalized'||!['yes','no'].includes(m.result)||settled>Date.now()/1000)break;
    rows.push({...order,leg,up:m.result==='yes',settled});
    if(leg!=='frozen')extra++;
   }
   t+=900;
  }
  status();
 }catch(e){status(String(e));}
 await sleep(30000);
}
