// A single BTC15 intent, with no position or realized labels in the other maturity.
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {START,WEEK,END,FAMILY_SLOTS,worst,intent,serialize} from './ledger.mjs';
import {loadBook,readData,quality,outcomes,priceSeries} from './archive.mjs';
import {gaussian,sd} from './signals.mjs';
import {zOf} from './consensus.mjs';
import {append,select} from './selection.mjs';

const begin=START+4*WEEK,split=END-11*WEEK;
const levels=[3,6,10];
const names=['short-3','short-6','short-10','short-fade','hour-3','hour-6','hour-10','hour-fade','bound-3','bound-6'];

export function sameReference(primary,other,commonOpen){
  return !!(primary?.feed&&primary.feed===other?.feed&&primary.price>0&&other.price>0&&
    (!commonOpen||Math.abs(primary.price-other.price)<=.01));
}
export function translate(p,u,short,ratio,now,px){
  const remaining=(900-u-1-40)/60;
  if(short)return gaussian(zOf(p)*Math.sqrt((300-u-1-40)/60/remaining));
  const sigma=sd(Array.from({length:30},(_,k)=>Math.log(px(now-60*k)/px(now-60*(k+1)))));
  if(!(sigma>0))return null;
  return gaussian(zOf(p)+Math.log(ratio)/(sigma*Math.sqrt(remaining)));
}
export function maturitySignals(book,t,short,hour,px,lag=2){
  if(![2,10].includes(lag))throw Error('Unexpected book lag');
  const entries=Object.fromEntries(names.map(k=>[k,null]));
  for(const [prefix,ref] of [['short',short],['hour',hour]]){
    if(!ref)continue;
    const early=prefix==='short';
    for(let s=60;s<=(early?235:590);s+=5){
      const u=s-lag;
      const b=book[s],r=ref.book[u];
      if(!b||b.spread>.02+1e-12||!r||r.spread>.04+1e-12||!(r.mid>=.05&&r.mid<=.95)||
          ![r.yes,r.no].every(q=>q.ask*q.askQty>=1))continue;
      const price=side=>1.01*worst(b[side].ask);
      if(!early&&ref.ratio!==1){
        const side=ref.ratio>1?'yes':'no';
        const minP=side==='yes'?r.mid:1-r.mid;
        for(const points of [3,6])if(minP-price(side)>=points/100)
          entries['bound-'+points]??=intent(book,s,side);
      }
      const p=translate(r.mid,u,early,ref.ratio,t+u,px);
      if(p==null)continue;
      const a=p-price('yes'),c=1-p-price('no');
      for(const points of levels)if(Math.max(a,c)>=points/100)
        entries[prefix+'-'+points]??=intent(book,s,a>=c?'yes':'no');
      if(Math.abs(p-b.mid)>=.08)
        entries[prefix+'-fade']??=intent(book,s,p>b.mid?'no':'yes');
    }
  }
  return entries;
}

function run(){
  const meta=readData('history/opens.json'),labels=outcomes(),px=priceSeries();
  const checks={windows:0,missingPrimary:0,shortMismatch:0,hourly:0,hourMismatch:0,short:quality(),hour:quality()};
  const rows={},stale={};
  for(let t=begin;t<END;t+=900){
    if((t-begin)%WEEK===0)console.log('Comparing week',(t-begin)/WEEK+1);
    checks.windows++;
    const primary=meta.WXBTC15M[t],label=labels.get(t);
    if(!primary){checks.missingPrimary++;continue;}
    if(primary.price!==label.open)throw Error('Different primary strike '+t);
    const book=loadBook('WXBTC15M',t);
    const five=meta.WXBTC5M[t],sixty=meta.WXBTC60M[t-2700];
    let short=null,hour=null;
    if(sameReference(primary,five,true))
      short={book:loadBook('WXBTC5M',t,0,240,checks.short),ratio:five.price/primary.price};
    else checks.shortMismatch++;
    if(t%3600===2700){
      checks.hourly++;
      if(sameReference(primary,sixty,false))
        hour={book:loadBook('WXBTC60M',t-2700,2700,600,checks.hour),ratio:sixty.price/primary.price};
      else checks.hourMismatch++;
    }
    append(rows,maturitySignals(book,t,short,hour,px),t,label);
    append(stale,maturitySignals(book,t,short,hour,px,10),t,label);
  }
  const result=select(rows,{stale,start:begin,split});
  if(result.designs.length!==10)throw Error('Incomplete maturity trials');
  const report={tier:'historical_displayed_book',familySlots:FAMILY_SLOTS,periods:[begin,split,END],checks,...result};
  writeFileSync('research/books/maturity.json',serialize(report));
  console.log(checks,result.eligible,result.later.map(x=>[x.name,x.test.base.mean,x.paperCandidate]));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)run();
