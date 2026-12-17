import {writeFileSync} from 'node:fs';
import {outcomes, loadBook} from '../../books/archive.mjs';
import {START,SPLIT,END,intent,score,screen,qualifies} from '../../books/ledger.mjs';
const labels=outcomes(), rows=[];
for(let t=START;t<END;t+=900){
  let surprise=0,valid=true;
  for(const offset of [1800,2700,3600]){
    const p=t-offset,label=labels.get(p);
    if(!label||label.settled>t+301){valid=false;break;}
    const snapshot=loadBook('WXBTC15M',p,300,1)[0];
    if(!snapshot){valid=false;break;}
    surprise+=Number(label.up)-snapshot.mid;
  }
  if(!valid||Math.abs(surprise)<1.5)continue;
  const book=loadBook('WXBTC15M',t), side=surprise>0?'no':'yes';
  if(!book[300]||(side==='yes'?book[300].mid:1-book[300].mid)>.55)continue;
  const order=intent(book,300,side);
  if(order)rows.push({t,...order,...labels.get(t)});
}
const design=score(rows,START,SPLIT),later=score(rows,SPLIT,END);
const result={design,later,pass:screen(design)&&screen(later)&&qualifies(later)};
writeFileSync('research/ideas/serial/result.json',JSON.stringify(result,null,2)+'\n');
for(const [name,data] of Object.entries({design,later}))console.log(name,Object.values(data).map(x=>[x.trades,x.mean]));
