// Necessary condition for two $1 buys to cover their joint $2.02 cost.
// Recover the strike-valid side from the archived first signal's cost, never from profit.
import {readFileSync} from 'node:fs';
const read=name=>JSON.parse(readFileSync('research/books/'+name+'.json'));
const alt=read('floors2').coins;
const btc=read('floor-events').events;
import {loadBook} from './archive.mjs';
import {quoteProblem,worst} from './ledger.mjs';
import {writeFileSync} from 'node:fs';
const report={};
for(const coin of ['BTC','ETH','SOL','XRP','HYPE']){
  const counts={hours:0,discount:0,equalDollars:0,delayed:0,slow:0,stress:0};
  const hits=[];
  const events=coin==='BTC'?btc:alt[coin].events;
  for(const event of events){
    const h=event.hour;
    if(h<1785542400||h>=1797235200)continue;
    const t=h+2700;
    const outer=loadBook('WX'+coin+'60M',h,2730,570);
    const inner=loadBook('WX'+coin+'15M',t,30,570);
    counts.hours++;
    let discount=false;
    function legs(k,side){
      const a=outer[k],b=inner[k];
      if(!a||!b||a.slot!==b.slot)return null;
      const x=a[side],y=b[side==='yes'?'no':'yes'];
      return quoteProblem(x)||quoteProblem(y)?null:[x.ask,y.ask];
    }
    function floor(pair,extra=0){
      return Math.floor(1e6/worst(Math.max(...pair),extra))-2020000;
    }
    const origin=(event.second??event.s)-30;
    const sides=['yes','no'].filter(side=>{
      const a=outer[origin]?.[side], b=inner[origin]?.[side==='yes'?'no':'yes'];
      return a&&b&&Math.abs(worst(a.ask)+worst(b.ask)+.02-(event.cost??event.total))<1e-7;
    });
    if(sides.length!==1)continue;
    const side=sides[0];
    for(let k=origin;k<=564;k++){
      const pair=legs(k,side);
      if(!pair)continue;
      if(worst(pair[0])+worst(pair[1])+.02<1)discount=true;
      if(floor(pair)<=0)continue;
      counts.equalDollars++;
      for(const [delay,extra,key] of [[5,0,'delayed'],[10,0,'slow'],[5,.01,'stress']]){
        if(k+delay>=570)continue;
        const later=legs(k+delay,side);
        if(!later||later.some((p,i)=>p>pair[i]*1.03)||floor(later,extra)<=0)continue;
        counts[key]++;
        hits.push({h,second:k+30,side,key,pair,later,micro:floor(later,extra)});
      }
      break;
    }
    counts.discount+=Number(discount);
  }
  console.log(coin,counts);
  report[coin]={counts,hits};
}
writeFileSync('research/books/bankroll-valid.json',JSON.stringify(report,null,2)+'\n');
