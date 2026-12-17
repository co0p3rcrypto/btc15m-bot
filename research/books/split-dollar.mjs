// One dollar total. Fix both input amounts at decision time, before looking at arrival books.
import {readFileSync,writeFileSync} from 'node:fs';
import {loadBook} from './archive.mjs';
import {quoteProblem,worst} from './ledger.mjs';
const read=name=>JSON.parse(readFileSync('research/books/'+name+'.json'));
const alt=read('floors2').coins;
const btc=read('floor-events').events;
const rows=[];
for(const coin of ['BTC','ETH','SOL','XRP','HYPE']){
  for(const event of coin==='BTC'?btc:alt[coin].events){
    const h=event.hour;
    if(h<1785542400||h>=1797235200)continue;
    const t=h+2700;
    const outer=loadBook('WX'+coin+'60M',h,2730,570);
    const inner=loadBook('WX'+coin+'15M',t,30,570);
    const origin=(event.second??event.s)-30;
    // First discount in the archived strike-valid direction. Reject ambiguous reconstruction.
    const sides=['yes','no'].filter(side=>{
      const a=outer[origin]?.[side],b=inner[origin]?.[side==='yes'?'no':'yes'];
      return a&&b&&Math.abs(worst(a.ask)+worst(b.ask)+.02-(event.cost??event.total))<1e-7;
    });
    if(sides.length!==1)continue;
    const side=sides[0];
    function prices(k){
      const a=outer[k],b=inner[k];
      if(!a||!b||a.slot!==b.slot)return null;
      const pair=[a[side],b[side==='yes'?'no':'yes']];
      return pair.some(q=>quoteProblem(q))?null:pair.map(q=>q.ask);
    }
    for(let k=origin;k<=564;k++){
      const p=prices(k);
      if(!p)continue;
      const first=Math.floor(1e6*worst(p[0])/(worst(p[0])+worst(p[1])));
      const inputs=[first,1000000-first];
      function floor(q,extra=0){
        if(!q||q.some((x,j)=>x>1.03*p[j]||worst(x,extra)>.70))return null;
        return Math.min(...inputs.map((amount,j)=>Math.floor(amount/worst(q[j],extra))))-1020000;
      }
      if(!(floor(p)>0))continue;
      const q=prices(k+5);
      rows.push({coin,h,s:k+30,inputs,p,q,base:floor(q),stress:floor(q,.01),slow:floor(prices(k+10))});
      break;
    }
  }
}
const report={};
for(const key of ['base','stress','slow']){
  const hits=rows.filter(x=>x[key]>0);
  const net=hits.reduce((s,x)=>s+x[key],0)/1e6;
  report[key]={signals:rows.length,positive:hits.length,minimumSurplus:net,
    sinceOctober:hits.filter(x=>x.h>=1790812800).length,
    oneUnhedgedLoss:net-Math.max(0,...hits.flatMap(x=>x.inputs))/1e6-.01};
}
console.log(report);
writeFileSync('research/books/split-dollar.json',JSON.stringify({report,rows},null,2)+'\n');
