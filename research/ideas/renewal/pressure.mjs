import {readData,loadBook,outcomes} from '../../books/archive.mjs';
import {score,intent,START,END,sum,serialize} from '../../books/ledger.mjs';
import history from './pressure-history.json' with {type:'json'};
import {writeFileSync} from 'node:fs';
const entries=readData('pressure-entry.json'),labels=outcomes(),groups={},out={};
for(const k in history)groups[k]=[];
for(const [t,,,b,f] of readData('renewal-panel.json')){
 if(!b||b.spread>.04||Math.abs(b.mid-.5)>.1)continue;
 let book;
 for(const k in entries){
  if(!(t in entries[k]))continue;
  if(!book){book=[];book[300]=b;book[305]=f;book[310]=loadBook('WXBTC15M',t,310,1)[0];}
  const r=intent(book,300,entries[k][t]?'yes':'no');
  if(r)groups[k].push({...r,t,...labels.get(t)});
 }
}
for(const [k,rows] of Object.entries(groups)){
 const x=score(rows,START,END),a=x.base;
 const support=history[k].every(([n,w])=>n>=100&&2*w>n);
 const first=sum(a.weekly.slice(0,13)),last=sum(a.weekly.slice(13));
 const pass=support&&a.trades>=30&&Math.min(first,last,a.ex5,x.stress.mean,x.slow.mean)>0&&Object.values(x).every(v=>!v.blocks.funding);
 out[k]={...x,first,last,support,pass};
 console.log(k,support,a.trades,...[a.mean,x.stress.mean,x.slow.mean,first,last,a.drawdown].map(v=>v.toFixed(2)),pass);
}
writeFileSync('research/ideas/renewal/pressure.json',serialize(out));
import {replay,quoteProblem} from '../../books/ledger.mjs';
const follow={};
for(const cut of [0,.01,.02])for(const stable of [false,true]){
 const input=groups['1/-1/-1/-1'];
 const run=(delay,extra,log)=>replay(input,START,END,{delay,extra,log,exclude:r=>{
  const q=delay===5?r.five:r.ten;
  return q.ask+extra>r.q.ask-cut+1e-12||stable&&q.ask-q.bid>r.q.ask-r.q.bid+1e-12;
 }});
 const log=[],base=run(5,0,log),stress=run(5,.01),slow=run(10,0);
 const first=sum(base.weekly.slice(0,13)),last=sum(base.weekly.slice(13));
 const pass=base.trades>=30&&Math.min(first,last,base.ex5,stress.mean,slow.mean)>0&&[base,stress,slow].every(v=>!v.blocks.funding);
 follow[[cut,stable]]={base,stress,slow,first,last,pass,log};
 console.log(cut,stable,base.trades,...[first,last,base.mean,stress.mean,slow.mean,base.ex5,base.drawdown].map(v=>v.toFixed(2)),pass);
}
writeFileSync('research/ideas/renewal/pressure-cap.json',serialize(follow));
