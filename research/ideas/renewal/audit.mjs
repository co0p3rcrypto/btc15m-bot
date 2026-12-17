import {replay,START,SPLIT,END,WEEK,worst,sum} from '../../books/ledger.mjs';
import fresh from './checkpoint-rows.json' with {type:'json'};
import expected from './fresh.json' with {type:'json'};
import assert from 'node:assert/strict';
import {priceSeries,outcomes,loadBook} from '../../books/archive.mjs';
import {intent} from '../../books/ledger.mjs';

function audit(rows,start,end) {
  const log=[];
  const result=replay(rows,start,end,{log,exclude:r=>worst(r.five.ask)>worst(r.q.ask)+1e-12});
  const orders=new Map(rows.map(r=>[r.t,r]));
  // Hold the accepted set fixed. Charge the full decision limit or add a cent diagnostically.
  function net(price) {
    return sum(log.map(x=> (x.win?Math.floor(1e6/price(orders.get(x.t))):0)-1010000))/1e6;
  }
  assert(Math.abs(net(r=>worst(r.five.ask))-result.net)<1e-9);
  const best=log.map(x=>x.profit).sort((a,b)=>b-a);
  const weeks=(end-start)/WEEK;
  console.log({start,trades:log.length,net:result.net,meanPerFullWeek:start===END?null:result.net/weeks,
    fullLimitNet:net(r=>worst(r.q.ask)),fixedPlusCentNet:net(r=>worst(r.five.ask,.01)),
    skipBest:result.net-best[0],skipBestTwo:result.net-best[0]-best[1],
    drawdown:result.drawdown,availableLow:result.availableLow,fundingBlocks:result.blocks.funding});
  return result;
}
assert.equal(fresh.length,expected.eligible);
assert(fresh.every(r=>r.t<expected.stop&&r.q.ts===r.t+300&&r.five.ts===r.t+305&&r.ten.ts===r.t+310));
assert.equal(audit(fresh,END,END+WEEK).net,expected.limited.base.pnl);
if(process.argv.includes('--history')){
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

  for(const [a,b] of [[START,SPLIT],[SPLIT,END],[START,END]])audit(rows,a,b);
}
