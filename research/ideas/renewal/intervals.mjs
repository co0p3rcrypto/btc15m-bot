import {readData,priceSeries,outcomes,loadBook} from '../../books/archive.mjs';
import {START,END,WEEK,sum,serialize,quoteProblem,worst,replay} from '../../books/ledger.mjs';
import {signal} from './signal.mjs';
import {frozen} from './frozen.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import old from './pressure-multi.json' with {type:'json'};
const px=priceSeries(),labels=outcomes(),paths=readData('renewal-mid.json'),entries=readData('interval-entries.json');
const groups={2:[],3:[],4:[],5:[],agree:[],control:[],veto:[],confirm:[],isolated:[],allVeto:[]},main=[];
for(const [i,[t,,,b,a,f]] of readData('renewal-panel.json').entries()){
 if(!b||!a)continue;
 const path=paths[i][1],o=frozen(t,px,path,b,a,f);
 if(o)main.push({...o,...labels.get(t)});
 if(Math.abs(b.mid-.5)>.1||b.spread>.04||signal(t,px,()=>0))continue;
 let n=0,gap=0,max=0;
 for(const v of path){if(v==null)max=Math.max(max,++gap);else{n++;gap=0;}}
 if(n>=240&&max<=10&&path[270]!=null&&path[300]!=null&&Math.abs(path[270]-5000)<=300&&Math.abs(path[300]-5000)>=800)continue;
 const votes=[1,2,3,4,5].map(j=>entries[j+'/-1/-1/-1'][t]);
 const valid=votes.slice(1).filter(v=>v!==undefined);
 let fast;
 for(const [key,rows] of Object.entries(groups)){
  let d=votes[0]??(key==='agree'?(valid.length>=2&&new Set(valid).size===1?valid[0]:undefined):votes[+key-1]);
  if(['veto','confirm','isolated','allVeto'].includes(key)){
   d=votes[0]??votes[4];
   const short=votes.slice(1,4).filter(v=>v!==undefined);
   if(votes[0]===undefined||key==='allVeto'){
    if(short.some(v=>v!==d)||key==='confirm'&&!short.length||key==='isolated'&&short.length)continue;
    if(key==='allVeto'&&votes[4]!==undefined&&votes[4]!==d)continue;
   }
  }
  if(d===undefined)continue;
  const side=d?'yes':'no',q=b[side],u=a[side];
  if(quoteProblem(q)||quoteProblem(u)||u.ask>q.ask+1e-12||u.ask-u.bid>q.ask-q.bid+1e-12)continue;
  fast??=loadBook('WXBTC15M',t,310,1)[0];
  rows.push({t,s:305,q,side,five:fast?.[side],ten:f?.[side],limit:q.ask,...labels.get(t)});
 }
}
function run(rows,delay,mode){
 let cash=23500000,peak=cash,dd=0,last=-1;
 const pending=[],losses=new Map(),log=[],weekly=Array(26).fill(0);
 function settle(now){
  while(pending.length&&pending[0].at<=now){
   const {at,p,t}=pending.shift(),day=Math.floor(at/86400);
   if(p<0)losses.set(day,(losses.get(day)||0)-p);
   cash+=p;peak=Math.max(peak,cash);dd=Math.max(dd,peak-cash);
   weekly[Math.floor((t-START)/WEEK)]+=p;log.push({t,p});
  }
 }
 for(const r of [...main,...rows].sort((a,b)=>a.t-b.t)){
  assert(r.t>last);last=r.t;
  const now=r.t+306,lag=r.kind?10:delay,q=lag===5?r.five:r.ten;
  settle(now);
  const reserve=(pending.length+1)*1010000;
  if(reserve>cash||reserve+(losses.get(Math.floor(now/86400))||0)>5000000)continue;
  const cost=mode==='stress'?.01:0;
  if(quoteProblem(q,cost)||q.ask+cost>r.limit+1e-12)continue;
  assert.equal(q.ts+1,now+lag);
  const price=mode==='cap'?r.limit:q.ask+cost;
  const p=((r.side==='yes')===r.up?Math.floor(970000/(price+.005)):0)-1010000;
  pending.push({t:r.t,at:r.settled,p});pending.sort((a,b)=>a.at-b.at);
 }
 settle(Infinity);
 assert.equal(cash-23500000,sum(weekly));
 return {mean:sum(weekly)/26e6,n:log.length,dd:dd/1e6,weekly:weekly.map(v=>v/1e6),wins:log.filter(r=>r.p>0).length};
}
const out={};
for(const [k,rows] of Object.entries(groups)){
 const a=out[k]={base:run(rows,5,'base'),slow:run(rows,10,'base'),cap:run(rows,5,'cap'),stress:run(rows,5,'stress')};
 console.log(k,a.base.n,a.base.wins,...[a.base.mean,a.slow.mean,a.cap.mean,a.stress.mean,a.base.dd].map(v=>v.toFixed(3)));
}
assert.deepEqual(out[5].base.weekly,old.out['5/-1/-1/-1'].a.weekly);
writeFileSync('research/ideas/renewal/intervals.json',serialize(out));
const gains=Object.entries(out).filter(([k])=>k!=='control').map(([,v])=>v.base.weekly.map((x,i)=>x-out.control.base.weekly[i]));
const target=sum(out[5].base.weekly)-sum(out.control.base.weekly);
let extreme=0;
for(let mask=0;mask<8192;mask++){
 const best=Math.max(...gains.map(g=>sum(g.map((v,i)=>mask&(1<<(i>>1))?v:-v))));
 if(best>=target-1e-9)extreme++;
}
console.log({target,extreme,p:extreme/8192});
