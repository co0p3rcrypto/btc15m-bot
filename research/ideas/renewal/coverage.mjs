import {priceSeries,loadBook} from '../../books/archive.mjs';
import {START,END,WEEK,intent,serialize} from '../../books/ledger.mjs';
import {signal} from './signal.mjs';
import {writeFileSync} from 'node:fs';
const px=priceSeries();
const counts=Array.from({length:26},()=>[0,0,0,0,0]);
for(let t=START;t<END;t+=900){
  const x=signal(t,px,()=>0);
  if(!x)continue;
  const b=loadBook('WXBTC15M',t),o=intent(b,300,x.side);
  const a=counts[Math.floor((t-START)/WEEK)];
  a[0]++;a[1]+=Number(!!b[300]);a[2]+=Number(!!o);a[3]+=Number(!!o?.five);a[4]+=Number(!!o?.five&&o.five.ask+.04<=o.q.ask+1e-12);
}
console.table(counts);
writeFileSync('research/ideas/renewal/coverage.json',serialize(counts));
