import {priceSeries,outcomes,readData} from '../../books/archive.mjs';
import {START,END,serialize,sum} from '../../books/ledger.mjs';
import {order,score} from './long.mjs';
import {writeFileSync} from 'node:fs';
const panel=readData('renewal-panel.json'),paths=readData('renewal-mid.json'),px=priceSeries(),labels=outcomes();
const out={};
for(const lag of [10,20,25,0])for(const leg of lag===10?['baseline']:['primary','breakout','both']){
  const rows=[];
  for(const [i,[t,,,b,a,f,,s,u]] of panel.entries()){
    const r=order(t,px,paths[i][1],b,a,f,lag===20?s:u,lag?leg:'baseline',null,{lag,discount:lag?null:leg});
    if(r)rows.push({...r,...labels.get(t)});
  }
  const base=score(rows,START,END).result,full=score(rows,START,END,true).result;
  out[leg+lag]={base,full};
  const diff=base.weekly.map((v,i)=>v-out.baseline10.base.weekly[i]);
  console.log(leg,lag,base.trades,...[base.mean,full.mean,base.drawdown,sum(diff.slice(0,13)),sum(diff.slice(13))].map(x=>x.toFixed(3)));
}
writeFileSync('research/ideas/renewal/deferred.json',serialize(out));
