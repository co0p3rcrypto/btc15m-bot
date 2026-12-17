import {writeFileSync} from 'node:fs';
import {priceSeries,outcomes,loadBook} from '../../books/archive.mjs';
import {START,SPLIT,END,intent,score,screen,qualifies,serialize} from '../../books/ledger.mjs';
const rows={narrowFade:[],strongRecross:[],retracement:[]};
const px=priceSeries(), labels=outcomes();
for(let t=START;t<END;t+=900){
  let opening=0;
  for(let s=-60;s<0;s++)opening+=px(t+s)/60;
  let side=0,changes=0,last=-1;
  for(let s=1;s<=300;s++){
    const r=Math.log(px(t+s)/opening);
    const next=r>.00015?1:r<-.00015?-1:0;
    if(next&&next!==side){if(side)changes++;side=next;last=s;}
  }
  const recross=changes>=3&&last>=270;
  const first=Math.log(px(t+240)/px(t+60));
  const pull=Math.log(px(t+300)/px(t+240));
  const reversal=Math.abs(first+pull)>=.0012&&Math.sign(first)===Math.sign(first+pull)&&
    Math.sign(first)*pull<=-Math.abs(first)/3;
  if(!recross&&!reversal)continue;
  const book=loadBook('WXBTC15M',t),b=book[300];
  if(!b)continue;
  const width=k=>b[k].ask-b[k].bid;
  const follow=side>0?'yes':'no',fade=side>0?'no':'yes';
  const retrace=first>0?'no':'yes';
  const candidates={
    narrowFade:recross&&width(fade)<width(follow)&&fade,
    strongRecross:recross&&side*Math.log(px(t+300)/opening)>=.0005&&follow,
    retracement:reversal&&Math.sign(first)*(b.mid-.5)>0&&width(retrace)<=.02&&retrace,
  };
  for(const [name,k] of Object.entries(candidates)){
    const order=k&&intent(book,300,k);
    if(order)rows[name].push({t,...order,...labels.get(t)});
  }
}
const results=Object.fromEntries(Object.entries(rows).map(([name,x])=>{
  const design=score(x,START,SPLIT),later=score(x,SPLIT,END);
  return [name,{design,later,pass:screen(design)&&qualifies(later)}];
}));
writeFileSync('research/ideas/bankroll-audit/new.json',serialize(results));
for(const [name,x] of Object.entries(results))console.log(name,x.design.base.trades,x.later.base.trades,x.later.base.mean,x.later.stress.mean,x.later.slow.mean,x.pass);
