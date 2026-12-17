import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {priceSeries,loadBook,outcomes} from '../../books/archive.mjs';
import {signP,WEEK,serialize} from '../../books/ledger.mjs';
import {openPanel} from '../printstudy/cache.mjs';
import {makeBase,limitOrder} from '../printstudy/benchmark.mjs';
import {shiftPanel,restore} from '../delivery/sensitivity.mjs';
import {account,attach} from '../hourbridge/ledger.mjs';
const end=1797235200,start=end-19*WEEK,split=start+9*WEEK;
const checkpoints=[180,300,420,540],names=['residual','opposed','recovery','path'];
const ret=(px,t)=>Math.log(px(t)/px(t-60));
const sum=v=>v.reduce((a,b)=>a+b,0);
export function model(t,btc,sol){
 const x=[],y=[];
 for(let i=0;i<60;i++){
  x.push(ret(btc,t-1-i*60));y.push(ret(sol,t-1-i*60));
 }
 const avg=sum(x)/60;
 const beta=sum(x.map((v,i)=>(v-avg)*y[i]))/sum(x.map(v=>(v-avg)**2));
 const rms=Math.sqrt(sum(x.map((v,i)=>(y[i]-beta*v)**2))/60);
 return s=>{
  const r=u=>ret(sol,u)-beta*ret(btc,u);
  const a=r(t+s-65),b=r(t+s-5),cut=Math.max(.0005,1.5*rms);
  return [Math.abs(b)>cut?Math.sign(b):0,Math.abs(a)>cut&&a*b<0&&Math.abs(b)>=.5*Math.abs(a)?Math.sign(b):0];
 };
}
const valid=b=>b&&b.spread>=0&&b.spread<=.06;
export function signals(book,s,[r,recovery]){
 const q=book(s);
 if(!valid(q)||q.mid<.35||q.mid>.65)return;
 const past=book(s-60);
 const opposed=valid(past)&&(q.mid-past.mid)*r<0?r:0;
 let up=0,down=0;
 for(let j=s-90;j<s;j++){
  const b=book(j);
  if(!valid(b)){up=down=0;break;}
  if(b.mid>=q.mid+.03)up++;
  if(b.mid<=q.mid-.03)down++;
 }
 return [r,opposed,recovery,up>=75?1:down>=75?-1:0];
}
function build(){
 const raw=readFileSync('research/data/sol1s-close.f32');
 const p=new Float32Array(raw.buffer,raw.byteOffset,raw.length/4);
 const sol=t=>p[t-1785542400],btc=priceSeries();
 const labels=JSON.parse(readFileSync('research/data/sol15-all-outcomes.json'));
 const groups={};
 for(const n of names)for(const s of checkpoints)for(const d of [1,-1])for(const c of [0,2])
  groups[[n,s,d,c]]=[[],[],[]];
 let coverage=0;
 for(let t=start;t<end;t+=900){
  const label=labels[t];
  if(!label)continue;
  assert(label.up===(label.close>=label.open)&&label.open>0&&label.close>0);
  const rawBook=loadBook('WXSOL15M',t,30,580),book=s=>rawBook[s-30];
  const external=model(t,btc,sol);
  for(const s of checkpoints){
   const forecast=external(s);
   for(const shift of [0,1,2]){
    const j=s+shift,v=signals(book,j,forecast);
    if(!v)continue;
    coverage+=Number(!shift);
    for(const [i,dir] of v.entries())if(dir)for(const d of [1,-1])for(const c of [0,2]){
     const side=dir*d>0?'yes':'no';
     const order=limitOrder(t,j,names[i],side,book(j),book(j+5),c/100);
     if(!order)continue;
     const fills={[j+10]:book(j+10)?.[side],[j+15]:book(j+15)?.[side]};
     groups[[names[i],s,d,c]][shift].push({...order,...label,series:'WXSOL15M',get:k=>fills[k]});
    }
   }
  }
 }
 return {groups,coverage};
}
function assess(lists,lo,hi){
 const run=(j,opts={})=>account(lists[j].filter(o=>hi!==split||o.settled<=split),lo,hi,opts);
 const {log,...base}=run(0,{history:true}),extra=run(0,{extra:.01}),slow=run(0,{delay:5}),cap=run(0,{cap:true}),one=run(1),two=run(2);
 const cases=[base,extra,slow,cap,one,two];
 const ex3=base.net-sum(log.map(x=>x.delta).filter(x=>x>0).sort((a,b)=>b-a).slice(0,3))/1e6;
 const floor=Math.min(...cases.slice(1).map(x=>x.mean));
 const pass=base.trades>=15&&ex3>0&&base.drawdown<=5&&floor>0&&cases.every(x=>!x.rejected.funds);
 return {base,ex3,floor,pass,p:signP(extra.weekly),extra:extra.mean,slow:slow.mean,cap:cap.mean,one:one.mean,two:two.mean};
}
function run(){
 const {groups,coverage}=build();
 const tests=Object.entries(groups).map(([k,x])=>({k,design:assess(x,start,split)}));
 const selected=tests.filter(x=>x.design.pass).sort((a,b)=>b.design.floor-a.design.floor)[0]?.k??null;
 for(const x of tests){x.later=assess(groups[x.k],split,end);x.full=assess(groups[x.k],start,end);}
 const best=tests.toSorted((a,b)=>b.full.base.mean-a.full.base.mean)[0].k;
 const panel=openPanel(),labels=outcomes(),combined=[];
 for(const j of [0,1,2]){
  const btc=attach(restore(panel,makeBase(shiftPanel(panel,j)).all,j),panel.book,labels);
  for(const k of new Set([selected,best].filter(Boolean)))for(const [lo,hi] of [[start,split],[split,end],[start,end]]){
   const calc=list=>account(list.filter(o=>hi!==split||o.settled<=split),lo,hi);
   const before=calc(btc),after=calc([...btc,...groups[k][j]]);
   combined.push({k,j,lo,hi,before:before.mean,after:after.mean,dd:after.drawdown,blocks:after.rejected.funds,delta:after.net-before.net});
  }
 }
 const z=tests.find(x=>x.k===selected);
 const pass=!!z&&z.later.pass&&z.later.p<=.05&&combined.filter(x=>x.k===selected).every(x=>x.delta>0&&!x.blocks);
 console.log({coverage,selected,best,pass});
 for(const x of tests.filter(x=>[selected,best].includes(x.k)))for(const a of [x.design,x.later,x.full])
  console.log(x.k,a.base.trades,a.base.wins,a.base.mean,a.base.drawdown,a.ex3,a.one,a.two,a.slow);
 writeFileSync(new URL('./results.json',import.meta.url),serialize({coverage,selected,best,pass,tests,combined}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)run();
