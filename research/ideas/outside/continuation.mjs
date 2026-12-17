// Exploratory transfer only. One continuation rule prompted by external labels.
// No tuning on World. Require both displacement references near strike.
import {readData,priceSeries} from '../../books/archive.mjs';
import {openPanel} from '../printstudy/cache.mjs';
import {limitOrder,makeBase,makeRunner,first,compact} from '../printstudy/benchmark.mjs';
import {writeFileSync} from 'node:fs';
const panel=openPanel(),px=priceSeries(),run=makeRunner(panel),base=makeBase(panel);
const vote=readData('basis-entry.json')['5/2/1/-1'],orders=[];
let candidates=0,near=0;
for(const [t] of panel.prints){
 if(vote[t]===undefined)continue;
 candidates++;
 let mean=0,varSum=0;
 for(let j=-60;j<0;j++)mean+=px(t+j)/60;
 for(let j=-1;j>=-1741;j-=60)varSum+=Math.log(px(t+j)/px(t+j-60))**2;
 const sd=Math.max(.0001,Math.sqrt(varSum/30))*Math.sqrt(10);
 if(![mean,px(t-1)].every(r=>Math.abs(Math.log(px(t+300)/r))<=.4*sd))continue;
 near++;
 const b=panel.book(t,300);
 if(!b||b.spread>.04||Math.abs(b.mid-.5)>.1)continue;
 const o=limitOrder(t,300,'continue',vote[t]?'no':'yes',b,panel.book(t,305),0);
 if(o)orders.push(o);
}
const out={candidates,near,intents:orders.length};
console.log(out);
for(const [key,list] of Object.entries({alone:orders,benchmark:base.all,combined:first(base.orders,orders,base.times)})){
 out[key]={};
 for(const [mode,a,b] of [['base',0,26],['early',0,13],['later',13,26],['slower',0,26],['stress',0,26],['cap',0,26]]){
  const r=compact(run(list,['early','later'].includes(mode)?'base':mode,a,b));
  out[key][mode]=r;
  console.log(key,mode,r.trades,r.wins,r.mean.toFixed(3),r.drawdown.toFixed(3));
 }
}
writeFileSync('research/ideas/outside/continuation.json',JSON.stringify(out,null,2)+'\n');
