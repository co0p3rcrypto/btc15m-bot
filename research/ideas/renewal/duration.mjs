import {priceSeries,outcomes,loadBook} from '../../books/archive.mjs';
import {START,SPLIT,END,WEEK,intent,replay,quoteProblem,serialize,sum} from '../../books/ledger.mjs';
import {signal} from './signal.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import checkpoint from './checkpoint-rows.json' with {type:'json'};
import walk from './walk.json' with {type:'json'};
const px=priceSeries(),labels=outcomes(),rows=[];
for(let t=START;t<END;t+=900){
  const x=signal(t,px,()=>0);
  if(!x)continue;
  const b=loadBook('WXBTC15M',t),o=intent(b,300,x.side);
  if(o)rows.push({...o,t,...labels.get(t),after:b.slice(305,321).map(v=>v?.[x.side])});
}
const out={};
for(let c=0;c<=5;c++){
  const accept=(r,q)=>!quoteProblem(q)&&q.ask+c/100<=r.q.ask+1e-12;
  const a=rows.filter(r=>accept(r,r.five));
  const old=replay(checkpoint,END,END+WEEK,{exclude:r=>!accept(r,r.five)});
  out[c]={reused:{net:old.net,trades:old.trades},extra:{}};
  for(const d of Array.from({length:16},(_,i)=>i)){
    const input=a.filter(r=>accept(r,r.after[d])).map(r=>({...r,five:r.after[d]}));
    // Same decision and reserve. All fills are before second 322, far inside the time gate.
    const log=[],x=replay(input,START,END,{log});
    if(!d)assert(Math.abs(x.net-walk.tests[c].all.net)<1e-7);
    const full=replay(input.map(r=>({...r,five:{...r.five,ask:r.q.ask-c/100}})),START,END);
    const days=new Map();
    for(const r of log){const day=Math.floor(r.t/86400);days.set(day,(days.get(day)||0)+r.profit);}
    const yes=sum(log.filter(r=>r.side==='yes').map(r=>r.profit));
    const continuous=a.filter(r=>Array.from({length:d+1},(_,i)=>accept(r,r.after[i])).every(Boolean)).length;
    out[c].extra[d]={weekly:x.weekly,full:full.mean,losing:x.losing,zero:x.zero,target:x.target,attempts:a.length,continuous,trades:x.trades,mean:x.mean,first:sum(x.weekly.slice(0,13))/13,later:sum(x.weekly.slice(13))/13,yes,no:x.net-yes,bestDay:Math.max(...days.values()),dd:x.drawdown,ex5:x.ex5};
  }

}
const ref=out[0].extra[0].weekly;
const grid=Object.values(out).flatMap(x=>Object.values(x.extra));
const diffs=grid.map(x=>Array.from({length:13},(_,i)=>x.weekly[2*i]+x.weekly[2*i+1]-ref[2*i]-ref[2*i+1]));
const gains=diffs.map(sum),raw=gains.map(()=>0),adjusted=raw.slice();
for(let mask=0;mask<8192;mask++){
  const simulated=diffs.map(d=>sum(d.map((v,i)=>mask&(1<<i)?v:-v)));
  const max=Math.max(...simulated);
  for(let j=0;j<grid.length;j++){
    raw[j]+=Number(simulated[j]>=gains[j]-1e-9);
    adjusted[j]+=Number(max>=gains[j]-1e-9);
  }
}
grid.forEach((x,i)=>{x.rawP=raw[i]/8192;x.adjustedP=adjusted[i]/8192;});
for(const [c,v] of Object.entries(out)){
  const a=Object.values(v.extra);
  console.log(c,a.map(x=>x.mean.toFixed(2)).join(' '),Math.min(...a.map(x=>x.adjustedP)));
}
writeFileSync('research/ideas/renewal/duration.json',serialize(out));
