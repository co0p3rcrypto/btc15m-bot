import {loadBook} from '../../books/archive.mjs';
import {START,END,quoteProblem} from '../../books/ledger.mjs';
import {existsSync,writeFileSync,readFileSync} from 'node:fs';
const file='research/data/regime7.json';
function feature(t,b){
 const p=[];
 for(let i=0;i<=120;i++){
  if(!b[i]||b[i].spread>.04)return null;
  p.push(Math.round(b[i].mid*10000));
 }
 const avg=p.reduce((a,x)=>a+x,0)/121;
 const sd=Math.sqrt(p.reduce((a,x)=>a+(x-avg)**2,0)/121);
 const moves=p.slice(1).map((v,i)=>Math.abs(v-p[i]));
 const delta=p[120]-p[0];
 const features=[delta/(moves.reduce((a,x)=>a+x,0)||1),(p[120]-avg)/(sd||1),Math.sign(delta)*moves.filter(v=>v>=100).length];
 return {t,features,b:b[120],u:b[125],fast:b[130],slow:b[135]};
}
if(!existsSync(file)){
 const data=[];
 for(let t=START;t<END;t+=900){
  const r=feature(t,loadBook('WXBTC15M',t,300,136));
  if(r)data.push(r);
 }
 writeFileSync(file,JSON.stringify(data));
}
export function build(){
 const data=JSON.parse(readFileSync(file)),groups={};
 for(const n of [96,672])for(const k of [0,1,2]){
  const hist=[];
  for(const cut of [.9,.75])for(const d of [1,-1])groups[[n,k,cut,d]]=[];
  for(const {t,features,b,u,fast,slow} of data){
   const v=features[k],rank=hist.filter(x=>x<Math.abs(v)).length/n;
   hist.push(Math.abs(v));if(hist.length<=n)continue;hist.shift();
   if(!u||Math.abs(b.mid-.5)>.1||!v)continue;
   for(const cut of [.9,.75])if(rank>=cut)for(const d of [1,-1]){
    const side=v*d>0?'yes':'no',q=b[side],a=u[side],limit=q.ask-.02;
    if(quoteProblem(q)||quoteProblem(a)||a.ask>limit+1e-12||a.ask-a.bid>q.ask-q.bid+1e-12)continue;
    groups[[n,k,cut,d]].push({t,s:425,side,q,limit,fast:fast?.[side],slow:slow?.[side]});
   }
  }
 }
 return groups;
}
