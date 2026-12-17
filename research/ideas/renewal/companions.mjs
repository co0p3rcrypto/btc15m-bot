import {priceSeries,outcomes,readData} from '../../books/archive.mjs';
import {START,END,WEEK,replay,quoteProblem,sum,serialize,signP} from '../../books/ledger.mjs';
import {writeFileSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const px=priceSeries(),labels=outcomes(),panel=readData('renewal-panel.json');
assert.equal(panel.length,(END-START)/900);
const retreat=x=>x.n>=3&&x.last<270&&x.side*x.delta<-.00015&&-x.side;
const follow=x=>x.n===2&&x.side*x.delta>.00015&&x.side;
const failed=x=>x.n===1&&x.side*x.delta<-.00015&&-x.side;
function alternate(x,band){
  let side=0,n=0,last=-1;
  for(let j=1;j<=300;j++){
    const r=x.moves[j],d=r>band?1:r<-band?-1:0;
    if(d&&side!==d){if(side)n++;side=d;last=j;}
  }
  return n>=3&&last>=270&&-side;
}
const rules={
  combined:x=>retreat(x)||(x.n===1&&x.last>=270&&x.side),
  trend:x=>Math.abs(x.prev)>.001&&x.prev*x.delta<0&&Math.sign(x.prev),
  counter:x=>Math.abs(x.prev)>.001&&x.prev*x.delta<0&&-Math.sign(x.prev),
  flowFade:x=>x.side*x.pressure< -2/3&&x.side,
  flowFollow:x=>x.side*x.pressure< -2/3&&-x.side,
  narrow:x=>alternate(x,.000075),wide:x=>alternate(x,.0003),scaled:x=>alternate(x,x.band),
  follow,failed,dual:x=>retreat(x)||follow(x),trio:x=>retreat(x)||follow(x)||failed(x),
  second:x=>x.n===2&&x.last>=270&&-x.side,
  breakout:x=>x.n===1&&x.last>=270&&x.side,
  retreat:x=>x.n>=3&&x.last<270&&x.side*x.delta<-.00015&&-x.side,
  pullback:x=>x.n===0&&x.side*x.r>.0003&&x.side*x.delta<-.0002&&x.side,
  quiet:x=>Math.abs(x.r)<.00015&&Math.abs(x.mid-.5)>.06&&Math.sign(.5-x.mid),
  extension:x=>Math.abs(x.r)>.001&&x.r*x.delta>0&&-Math.sign(x.r),
  disagreement:x=>Math.abs(x.r)>.0003&&Math.sign(x.r)*(x.mid-.5)<-.05&&Math.sign(x.r),
  unsupported:x=>Math.abs(x.shift)>.10&&Math.abs(x.delta)<.00015&&-Math.sign(x.shift)
};
const entries=[];
const buf=readFileSync('research/data/btc1s-flow.f32');
const flow=new Float32Array(buf.buffer,buf.byteOffset,buf.length/4);
for(const [i,[t,b270,,b,trigger,fill,slow,b325,b330]] of panel.entries()){
  assert.equal(t,START+900*i);
  let opening=0;
  const moves=[],returns=Array.from({length:30},(_,j)=>Math.log(px(t-1-60*j)/px(t-61-60*j)));
  const mean=sum(returns)/30,band=Math.max(.000075,Math.min(.0004,.5*Math.sqrt(sum(returns.map(v=>(v-mean)**2))/29)));
  for(let j=-60;j<0;j++)opening+=px(t+j)/60;
  let side=0,n=0,last=-1,r;
  for(let j=1;j<=300;j++){
    r=moves[j]=Math.log(px(t+j)/opening);
    if(!Number.isFinite(r))throw Error('Bad spot');
    const d=r>.00015?1:r<-.00015?-1:0;
    if(d&&side!==d){if(side)n++;side=d;last=j;}
  }
  const primary=n>=3&&last>=270;
  const flows=Array.from({length:30},(_,j)=>flow[t+300-j-1780272000]);
  const pressure=sum(flows)/(sum(flows.map(Math.abs))||1),prev=Math.log(px(t-1)/px(t-901));
  const x={prev,pressure,moves,band,side,n,last,r,delta:Math.log(px(t+300)/px(t+270)),mid:b?.mid,shift:b?.mid-b270?.mid};
  const signals=primary?[['primary',-side]]:Object.entries(rules).map(([k,f])=>[k,f(x)]);
  for(const [k,d] of signals){
    if(!d)continue;
    const direction=d>0?'yes':'no',q=b?.[direction],check=trigger?.[direction];
    if(quoteProblem(q)||quoteProblem(check)||check.ask+.02>q.ask+1e-12)continue;
    entries.push({k,check,t,s:305,side:direction,q,ten:fill?.[direction],b325:b325?.[direction],b330:b330?.[direction],slow:slow?.[direction],...labels.get(t)});
  }
}
function run(name,gate,mode,days=7,cents=4){
  const rows=[];
  const settled=[];
  for(const r of entries){
    if(r.k!=='primary'&&(r.k!==name||(gate&&(r.t+306<START+days*86400||settled.some(at=>at<=r.t+306&&r.t+306-at<days*86400)))))continue;
    const cut=r.k==='primary'?.04:cents/100;
    if(r.check.ask+cut>r.q.ask+1e-12)continue;
    let q=mode==='slow'?r.slow:r.ten;
    if(r.k!=='primary'&&mode.startsWith('only')){
      q=r[mode.slice(4)];
      if(quoteProblem(q))continue;
    }
    if(r.k!=='primary'&&mode==='cent'){
      if(quoteProblem(q))continue;
      q={...q,ask:q.ask+.01};
    }
    if(quoteProblem(q)||q.ask+cut>r.q.ask+1e-12)continue;
    if(r.k==='primary'){
      settled.push(r.settled);
    }
    rows.push({...r,ten:mode==='full'?{...q,ask:r.q.ask-cut}:q});
  }
  const log=[],base=replay(rows,START,END,{delay:10,log});
  const main=new Set(rows.filter(r=>r.k==='primary').map(r=>r.t));
  return {...base,added:log.filter(r=>!main.has(r.t)),main:log.filter(r=>main.has(r.t)).length};
}
const ref={},results={};
for(const mode of ['base','full','slow'])ref[mode]=run(null,false,mode);
assert.equal(ref.base.trades,47);
assert(Math.abs(ref.base.net-36.18652)<1e-7);
const idle=ref.base.counts.map((n,i)=>!n?i:-1).filter(i=>i>=0);
for(const name of Object.keys(rules))for(const gate of [false,true]){
  const key=name+(gate?'-gap':'');
  const a=results[key]={};
  for(const mode of Object.keys(ref)){
    const b=run(name,gate,mode),control=ref[mode];
    const diff=b.weekly.map((v,i)=>v-control.weekly[i]);
    a[mode]={...b,gain:sum(diff),early:sum(diff.slice(0,13)),late:sum(diff.slice(13)),
      idleGain:sum(idle.map(i=>diff[i])),covered:idle.filter(i=>b.counts[i]).length,missedPrimary:control.main-b.main};
  }
  const b=a.base;
  console.log(key,b.trades-47,b.covered,...[b.idleGain,b.early,b.late,b.mean,b.drawdown,a.full.gain,a.slow.gain].map(v=>v.toFixed(2)),b.missedPrimary,b.blocks.funding);
}
writeFileSync('research/ideas/renewal/companions.json',serialize({idle,ref,results}));
const sensitivity=[];
for(const name of ['retreat','combined'])for(const days of [3,5,7,10,14])for(const cents of [2,3,4,5]){
  const row={name,days,cents};
  for(const mode of Object.keys(ref)){
    const b=run(name,true,mode,days,cents),base=ref[mode];
    const gain=b.net-base.net;
    row[mode]={gain,count:b.added.length,idle:sum(idle.map(i=>b.weekly[i]-base.weekly[i])),lost:base.main-b.main,dd:b.drawdown,exBest:gain-Math.max(0,...b.added.map(r=>r.profit))};
  }
  sensitivity.push(row);
}
writeFileSync('research/ideas/renewal/sensitivity.json',serialize(sensitivity));
const checks={};
for(const mode of ['base','onlyslow','onlyb325','onlyb330','cent']){
  const a=run('combined',true,mode),b=ref.base;
  const delta=a.weekly.map((v,i)=>v-b.weekly[i]),active=delta.filter(v=>Math.abs(v)>1e-9);
  checks[mode]={gain:a.net-b.net,added:a.added.length,missedPrimary:b.main-a.main,idle:sum(idle.map(i=>delta[i])),
    exTwo:a.net-b.net-sum(a.added.map(r=>r.profit).sort((x,y)=>y-x).slice(0,2)),p:signP(active)};
}
writeFileSync('research/ideas/renewal/companion-checks.json',serialize(checks));
