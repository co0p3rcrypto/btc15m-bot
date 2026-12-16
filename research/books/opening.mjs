// Pre-registration 25: floors in a new market's opening seconds (BTC, cached books). Offline only.
// node research/books/opening.mjs
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {START,END} from './ledger.mjs';
import {loadBook,outcomes,readData} from './archive.mjs';
import {fileFor} from './fetch.mjs';
const legCost=ask=>(ask+.005)/.97+.01,labels=outcomes(),box=readData('world-box.json'),OCT=1790812800;
const prior={hour15:new Set(JSON.parse(readFileSync('research/books/floor-events.json')).events.map(e=>e.hour)),
  hour5:new Set(JSON.parse(readFileSync('research/books/floors3.json')).floors.hourFloor.list.map(e=>e.t)),
  quarter:new Set(JSON.parse(readFileSync('research/books/floors3.json')).floors.quarterFloor.list.map(e=>e.t))};
function pairOf(X,Y){
  const lower=X.K<Y.K?X:Y,higher=X.K<Y.K?Y:X,legs=[[lower,'yes'],[higher,'no']];
  const pay=legs.reduce((a,[m,s])=>a+Number((s==='yes')===m.up),0);
  const cost=k=>{let c=0;for(const [m,s] of legs){const q=m.book[k]?.[s];if(!q||!(q.ask*q.askQty>=1))return null;c+=legCost(q.ask);}return c;};
  return {pay,cost};
}
const res={hour15:{n:0,same:0,doubleLoss:0,skippedPrior:0,events:[]},hour5:{n:0,same:0,doubleLoss:0,skippedPrior:0,events:[]},quarter:{n:0,same:0,doubleLoss:0,skippedPrior:0,events:[]}};
function scanFirst(key,id,X,Y,lo,hi,same){
  const r=res[key];r.n++;if(same)r.same++;
  const P=pairOf(X,Y);if(P.pay===0)r.doubleLoss++;
  for(let k=lo;k<=hi;k++){const c=P.cost(k);if(c==null||c>=1)continue;
    if(prior[key].has(id)){r.skippedPrior++;return;}
    const c5=P.cost(k+5),c10=P.cost(k+10);
    r.events.push({id,second:k,cost:c,cost5:c5,cost10:c10,pay:P.pay,same,profit5:c5!=null&&c5<1?P.pay-c5:null,profit10:c10!=null&&c10<1?P.pay-c10:null});return;}
}
for(let t=START;t<END;t+=900){
  const l=labels.get(t),t5=t+600,m5=box.WXBTC5M[t5],has5=m5&&existsSync(fileFor('WXBTC5M',t5));
  if(has5&&m5.open!==l.open)
    scanFirst('quarter',t,{book:loadBook('WXBTC5M',t5,0,20),K:m5.open,up:m5.up},{book:loadBook('WXBTC15M',t,600,20),K:l.open,up:l.up},1,9,Math.abs(m5.close-l.close)<1e-9);
  if(t%3600!==2700)continue;
  const h=t-2700,m60=box.WXBTC60M[h];if(!m60||!existsSync(fileFor('WXBTC60M',h)))continue;
  if(m60.open!==l.open)
    scanFirst('hour15',h,{book:loadBook('WXBTC60M',h,2700,40),K:m60.open,up:m60.up},{book:loadBook('WXBTC15M',t,0,40),K:l.open,up:l.up},1,29,Math.abs(m60.close-l.close)<1e-9);
  if(has5&&m5.open!==m60.open)
    scanFirst('hour5',h,{book:loadBook('WXBTC60M',h,3300,20),K:m60.open,up:m60.up},{book:loadBook('WXBTC5M',t5,0,20),K:m5.open,up:m5.up},1,9,Math.abs(m5.close-m60.close)<1e-9);
}
for(const [k,r] of Object.entries(res)){
  const a5=r.events.filter(e=>e.profit5!=null),a10=r.events.filter(e=>e.profit10!=null),since=a5.filter(e=>e.id>=OCT).length;
  r.summary={events:r.events.length,at5:a5.length,profit5:a5.reduce((s,e)=>s+e.profit5,0),at10:a10.length,profit10:a10.reduce((s,e)=>s+e.profit10,0),
    sinceOct:since,losses5:a5.filter(e=>e.profit5<0).length,notSameAt5:a5.filter(e=>!e.same).length,last:r.events.at(-1)?.id??null,
    pass:since>=10&&r.doubleLoss===0&&a10.reduce((s,e)=>s+e.profit10,0)>0};
  console.log(k,{n:r.n,same:r.same,doubleLoss:r.doubleLoss,skippedPrior:r.skippedPrior,...r.summary,last:r.summary.last&&new Date(r.summary.last*1000).toISOString().slice(0,10)});
}
writeFileSync('research/books/opening.json',JSON.stringify({prereg:'research/books/OPENING.md',...res},null,1));
