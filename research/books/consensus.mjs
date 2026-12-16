import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {readData,readBoth,loadBook,outcomes,priceSeries} from './archive.mjs';
import {intent,median,FAMILY_SLOTS,worst,END,serialize} from './ledger.mjs';
import {select} from './selection.mjs';
import {gaussian,sd} from './signals.mjs';
const begin=1786350600,split=1791793800;
const rules=[];
for(const width of [15,45]){
  for(const gap of [.03,.06,.10])rules.push({width,gap,kind:'external'});
  for(const gap of [.03,.06])rules.push({width,gap,kind:'agreement'});
  rules.push({width,gap:.08,kind:'fade'});
}
const name=r=>[r.kind,r.width,r.gap].join('-');
const init=()=>Object.fromEntries(rules.map(r=>[name(r),[]]));
export function zOf(p){
  if(p===.5)return 0;
  let lo=-8,hi=8;
  for(let i=0;i<28;i++){
    const mid=(lo+hi)/2;
    if(gaussian(mid)<p)lo=mid;else hi=mid;
  }
  return (lo+hi)/2;
}
export function externalMedian(prices,second,width,lag){
  const last=second-lag;
  const a=prices.filter(([s])=>s>=0&&s>last-width&&s<=last);
  if(a.length<3||a.at(-1)[0]<=last-5)return null;
  return median(a.map(x=>x[1]));
}
export function kalshiMap(k,t,strike,px){
  const adjusted=new Map();
  if(!(k?.strike>0&&strike>0))return adjusted;
  for(const [sec,bid,ask] of k.bars){
    if(!(sec>=60&&sec<=540&&sec%60===0&&bid>0&&ask>=bid&&ask<1&&ask-bid<=.05+1e-10))continue;
    const sigma=sd(Array.from({length:30},(_,i)=>{
      const last=t+sec-1-i*60;
      return Math.log(px(last)/px(last-60));
    }));
    if(!(sigma>0))continue;
    const offset=Math.log(k.strike/strike)/(sigma*Math.sqrt((900-sec)/60));
    adjusted.set(sec,gaussian(zOf((bid+ask)/2)+offset));
  }
  return adjusted;
}

export function compareMarkets(book,prices,k,lag=10){
  const trades={};
  for(let s=60;s<=590;s+=5){
    const b=book[s];if(!b||b.spread>.02+1e-12)continue;
    const adjusted=k.get(60*Math.floor((s+1-lag)/60));
    const values={15:externalMedian(prices,s,15,lag),45:externalMedian(prices,s,45,lag)};
    for(const r of rules){
      const key=name(r),p=values[r.width];
      if(trades[key]||p==null)continue;
      let d;
      if(r.kind==='fade'){
        if(Math.abs(p-b.mid)<r.gap)continue;
        d=Math.sign(b.mid-p);
      }else{
        const y=p-worst(b.yes.ask),n=1-p-worst(b.no.ask);
        if(Math.max(y,n)<r.gap)continue;
        d=y>n?1:-1;
        if(r.kind==='agreement'&&!(d*(adjusted-b.mid)>=.03))continue;
      }
      const entry=intent(book,s,d>0?'yes':'no');
      if(entry)trades[key]=entry;
    }
  }
  return trades;
}
function run(){
  const labels=outcomes(),px=priceSeries(),kalshi=readBoth('kalshi'),regular=init(),stale=init();
  const checks={windows:0,unavailable:0,openingMismatch:0,differentEndPrice:0,missingEndPrice:0,noTrades:0};
  for(let t=begin;t<END;t+=900){
    const e=readData('pm-twap/'+t+'.json'),l=labels.get(t);
    checks.windows++;
    if(!e){checks.unavailable++;continue;}
    if(e.t!==t||e.prices.some(([s,p],i)=>!(s>=0&&s<600&&p>0&&p<1)||i>0&&s<=e.prices[i-1][0]))throw Error('Corrupt external price series '+t);
    if(Math.abs(e.opening-l.open)>.01){checks.openingMismatch++;continue;}
    if(!(e.close>0))checks.missingEndPrice++;
    else if(Math.abs(e.close-l.close)>.01)checks.differentEndPrice++;
    if(!e.prices.length){checks.noTrades++;continue;}
    const book=loadBook('WXBTC15M',t),k=kalshiMap(kalshi[t],t,l.open,px);
    for(const [lag,group] of [[10,regular],[20,stale]]){
      const signals=compareMarkets(book,e.prices,k,lag);
      for(const [key,x] of Object.entries(signals))group[key].push({...x,t,up:l.up,settled:l.settled});
    }
  }
  const {designs,eligible,later}=select(regular,{stale,start:begin,split});
  writeFileSync('research/books/consensus.json',serialize({tier:'historical_displayed_book',familySlots:FAMILY_SLOTS,periods:[begin,split,END],checks,designs,eligible,later}));
  console.log(checks,eligible,later.map(x=>[x.name,x.test.base.mean,x.paperCandidate]));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)run();
