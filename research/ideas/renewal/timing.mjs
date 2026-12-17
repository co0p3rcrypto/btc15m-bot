import {priceSeries,outcomes,loadBook} from '../../books/archive.mjs';
import {START,SPLIT,END,intent,replay,worst,serialize,sum} from '../../books/ledger.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const px=priceSeries(),labels=outcomes(),groups={4:[],5:[],6:[],7:[],8:[],9:[],first4:[],first5:[]};
for(let t=START;t<END;t+=900){
  let opening=0;
  for(let s=-60;s<0;s++)opening+=px(t+s)/60;
  let side=0,changes=0,last=-1,book;
  for(let s=1;s<=540;s++){
    const r=Math.log(px(t+s)/opening);
    if(!Number.isFinite(r))throw Error('Bad BTC price');
    const next=r>.00015?1:r<-.00015?-1:0;
    if(next&&next!==side){if(side)changes++;side=next;last=s;}
    if(s<240||s%60||changes<3||last<s-30)continue;
    book??=loadBook('WXBTC15M',t);
    const order=intent(book,s,side>0?'no':'yes');
    if(!order)continue;
    const row={...order,t,...labels.get(t)};
    groups[s/60].push(row);
    for(const m of [4,5]){
      const a=groups['first'+m];
      if(s>=m*60&&a.at(-1)?.t!==t)a.push(row);
    }
  }
}
const results={};
for(const [key,rows] of Object.entries(groups))for(const penny of [0,.01]){
  const cap=r=>worst(r.q.ask)-penny/.97;
  const run=(start,end,delay=5,extra=0,log=null)=>replay(rows,start,end,{delay,extra,log,exclude:r=>worst((delay===5?r.five:r.ten).ask,extra)>cap(r)+1e-12});
  const log=[],base=run(START,END,5,0,log),design=run(START,SPLIT),later=run(SPLIT,END),slow=run(START,END,10),stress=run(START,END,5,.01);
  const byTime=new Map(rows.map(r=>[r.t,r]));
  const full=sum(log.map(x=>(x.win?Math.floor(1e6/cap(byTime.get(x.t))):0)-1010000))/26e6;
  results[key+'-'+penny]={design,later,base,slow,stress,full};
  console.log(key,penny,base.trades,...[design.mean,later.mean,base.mean,full,slow.mean,stress.mean,base.drawdown,base.ex5].map(x=>x.toFixed(2)));
}
assert.equal(results['5-0'].base.net,22.695202);
writeFileSync('research/ideas/renewal/timing.json',serialize(results));
