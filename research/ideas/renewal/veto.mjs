import {readData} from '../../books/archive.mjs';
import {START,END,worst,serialize,sum} from '../../books/ledger.mjs';
import {score} from './long.mjs';
import {writeFileSync} from 'node:fs';
const rows=readData('long-orders.json').baseline,pred=readData('renewal-pred.json');
const ref=score(rows,START,END).result,f=score(rows,START,END,true).result,results=[];
for(const leg of ['primary','breakout','both'])for(const model of [0,1])for(const margin of [0,.05,.10]){
  const input=rows.filter(r=>{
    if(leg!=='both'&&r.kind!==leg)return true;
    const p=pred[r.t][model];
    return (r.side==='yes'?p:1-p)+margin>=1.01*worst(r.limit);
  });
  const a=score(input,START,END).result,b=score(input,START,END,true).result;
  const delta=a.weekly.map((v,i)=>v-ref.weekly[i]);
  const first=sum(delta.slice(0,13)),later=sum(delta.slice(13));
  results.push({leg,model,margin,first,later,fullGain:b.net-f.net,mean:a.mean,dd:a.drawdown,trades:a.trades,pass:Math.min(first,later,b.net-f.net)>0});
}
console.log(results.filter(r=>r.pass),results.sort((a,b)=>b.mean-a.mean)[0]);
writeFileSync('research/ideas/renewal/veto.json',serialize(results));
