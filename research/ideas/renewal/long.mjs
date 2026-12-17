import {priceSeries,outcomes,readData} from '../../books/archive.mjs';
import {START,END,WEEK,replay,serialize,sum,worst,quoteProblem} from '../../books/ledger.mjs';
import {signal} from './signal.mjs';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export function order(t,px,path,b,a,f,s,model,pred,options={}){
  if(!b||!a)return;
  const x=signal(t,px,()=>0);
  let side=x?.side,kind='primary';
  if(!side){
    let count=0,gap=0,max=0;
    for(const v of path){
      if(v===null)max=Math.max(max,++gap);
      else {gap=0;count++;}
    }
    if(count>=240&&max<=10&&path[270]!=null&&path[300]!=null&&Math.abs(path[270]-5000)<=300&&Math.abs(path[300]-5000)>=800){
      side=path[300]>5000?'yes':'no';kind='breakout';
    }
  }
  if(!side&&model.includes('/')&&pred){
    const [key,cut]=model.split('/'),p=pred[key==='simple'?0:1];
    const yes=p-1.01*worst(b.yes.ask),no=1-p-1.01*worst(b.no.ask);
    if(Math.max(yes,no)<Number(cut))return;
    side=yes>no?'yes':'no';kind='forecast';
    if(key==='agree'&&(side==='yes'?b.mid<=.5:b.mid>=.5))return;
  }
  if(!side)return;
  const late=model===kind||model==='both';
  const q=b[side],check=a[side],ten=(late?s:f)?.[side],limit=q.ask-(kind==='primary'?.04:.02)-(options.discount===kind||options.discount==='both'?.01:0);
  if([q,check,ten].some(v=>quoteProblem(v))||Math.max(check.ask,ten.ask)>limit+1e-12)return;
  return {t,s:305,side,kind,q,ten,limit,lag:late?(options.lag??15):10};
}
export function score(rows,start,end,full=false){
  const log=[];
  // The account reserves at second 306 for both lags. Latest possible fill is 321.
  const result=replay(full?rows.map(r=>({...r,ten:{...r.ten,ask:r.limit}})):rows,start,end,{delay:10,log});
  return {result,log};
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  const panel=readData('renewal-panel.json'),paths=readData('renewal-mid.json'),pred=readData('renewal-pred.json'),px=priceSeries(),labels=outcomes();
  const models=['baseline','primary','breakout','both',...['simple','rich','agree'].flatMap(k=>[k+'/0.06',k+'/0.12'])];
  const out={};
  for(const m of models){
    const rows=[];
    for(const [i,[t,,,b,a,f,s]] of panel.entries()){
      assert.equal(paths[i][0],t);
      const r=order(t,px,paths[i][1],b,a,f,s,m,pred[t]);
      if(r)rows.push({...r,...labels.get(t)});
    }
    const base=score(rows,START,END).result,full=score(rows,START,END,true).result;
    out[m]={base,full,rows};
    const diff=base.weekly.map((v,i)=>v-out.baseline.base.weekly[i]);
    const floor=Math.min(sum(diff.slice(0,13)),sum(diff.slice(13)));
    out[m].rank=full.net>out.baseline.full.net&&!base.blocks.funding&&!full.blocks.funding&&floor>0?floor:0;
    console.log(m,base.trades,...[base.mean,full.mean,base.drawdown,sum(diff.slice(0,13)),sum(diff.slice(13)),out[m].rank].map(x=>x.toFixed(3)));
  }
  assert(Math.abs(out.baseline.base.net-43.968717)<1e-7);
  const winner=models.toSorted((a,b)=>out[b].rank-out[a].rank)[0];
  console.log('selected',winner);
  writeFileSync('research/data/long-orders.json',JSON.stringify(Object.fromEntries(['baseline',winner].map(k=>[k,out[k].rows]))));
  for(const v of Object.values(out))delete v.rows;
  writeFileSync('research/ideas/renewal/long-world.json',serialize({winner,out}));
}
