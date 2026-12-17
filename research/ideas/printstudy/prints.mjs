import {openPanel} from './cache.mjs';
import {limitOrder,makeBase,save} from './benchmark.mjs';
import {evaluate,show} from './evaluate.mjs';
import {pathToFileURL} from 'node:url';
const types=['size','exit','loss','reverse'];
const bucket=()=>({pos:0,neg:0});
function update(x,sign,amount){if(sign>0)x.pos+=amount;else x.neg+=amount;}
function direction({pos,neg},min,frac){
 const total=pos+neg;
 return total>=min*1e6&&Math.abs(pos-neg)>=total*frac?Math.sign(pos-neg):0;
}
export function vote(rows,b,s){
 const small=bucket(),large=bucket(),sales=bucket(),loss=bucket(),recent=bucket(),old=bucket();
 for(const [sec,kind,cash,shares] of rows){
  if(sec>s-10||sec<=s-190||cash<1e6)continue;
  const yes=kind.endsWith('_yes'),buy=kind.startsWith('buy_');
  const sign=buy===yes?1:-1;
  update(sec>s-100?recent:old,sign,cash);
  if(!buy){update(sales,sign,cash);continue;}
  update(cash<10e6?small:large,sign,cash);
  if(b&&cash/shares-b[yes?'yes':'no'].bid>=.05-1e-12)update(loss,sign,cash);
 }
 const a=direction(small,1,.5),d=direction(large,10,.5),x=direction(old,5,.75),y=direction(recent,5,.75);
 return {size:a*d<0?d:0,exit:direction(sales,5,.75),loss:direction(loss,10,.75),reverse:x*y<0?y:0};
}
export function makeGroups({book,prints}){
 const groups={};
 for(const m of [6,7,8,9])for(const kind of types)for(const sign of [1,-1])for(const cents of [0,2])
  groups[[m,kind,sign,cents]]=[];
 for(const [t,rows] of prints){
  if(!rows.length)continue;
  for(const m of [6,7,8,9]){
   const s=m*60,b=book(t,s),a=book(t,s+5);
   if(!b||!a||b.mid<.35||b.mid>.65||b.spread>.04)continue;
   const votes=vote(rows,b,s);
   for(const kind of types)if(votes[kind])for(const sign of [1,-1])for(const cents of [0,2]){
    const side=votes[kind]*sign>0?'yes':'no',order=limitOrder(t,s,kind,side,b,a,cents/100);
    if(order)groups[[m,kind,sign,cents]].push(order);
   }
  }
 }
 return groups;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const panel=openPanel(),groups=makeGroups(panel);
 const data=evaluate(panel,groups,makeBase(panel).all);
 save('prints',data);show(data);
}
