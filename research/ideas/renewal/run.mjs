import {writeFileSync} from 'node:fs';
import {priceSeries, outcomes, loadBook} from '../../books/archive.mjs';
import {START,SPLIT,END,intent,score,screen,qualifies} from '../../books/ledger.mjs';
const px=priceSeries(), labels=outcomes(), rows=[];
for(let t=START;t<END;t+=900){
  let opening=0;
  for(let s=-60;s<0;s++)opening+=px(t+s)/60;
  let side=0,changes=0,last=-1;
  for(let s=1;s<=300;s++){
    const move=Math.log(px(t+s)/opening);
    const next=move>.00015?1:move<-.00015?-1:0;
    if(next&&next!==side){
      if(side)changes++;
      side=next;
      last=s;
    }
  }
  if(changes<3||last<270)continue;
  const order=intent(loadBook('WXBTC15M',t),300,side>0?'no':'yes');
  if(order)rows.push({t,...order,...labels.get(t)});
}
const design=score(rows,START,SPLIT),later=score(rows,SPLIT,END);
const result={design,later,pass:screen(design)&&screen(later)&&qualifies(later)};
writeFileSync('research/ideas/renewal/result.json',JSON.stringify(result,null,2)+'\n');
for(const [name,data] of Object.entries({design,later}))console.log(name,Object.values(data).map(x=>[x.trades,x.mean]));
