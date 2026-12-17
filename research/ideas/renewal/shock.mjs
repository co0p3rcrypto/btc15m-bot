import {readData,priceSeries,outcomes} from '../../books/archive.mjs';
import {score,intent,WEEK,sum,serialize} from '../../books/ledger.mjs';
import {sd} from '../../books/signals.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
const buf=readFileSync('research/data/sol1s-close.f32'),sol=new Float32Array(buf.buffer,buf.byteOffset,buf.length/4);
const px=priceSeries(),alts=t=>sol[t-1785542400],labels=outcomes(),end=1797235200,start=end-19*WEEK;
const groups={},out={};
for(const lag of [15,60,180])for(const threshold of [1.5,2.5])for(const mode of ['quiet','opposed'])for(const dir of [1,-1])groups[[lag,threshold,mode,dir]]=[];
let eligible=0;
for(const [t,,,b,f,ten] of readData('renewal-panel.json')){
 if(t<start||t>=end||!b||b.spread>.06||Math.abs(b.mid-.5)>.1)continue;
 eligible++;
 const scale=p=>sd(Array.from({length:30},(_,j)=>Math.log(p(t-1-j*60)/p(t-61-j*60))));
 const btc=scale(px),alt=scale(alts);
 if(!(btc>0&&alt>0))continue;
 for(const lag of [15,60,180]){
  const z=(p,v)=>Math.log(p(t+300)/p(t+300-lag))/v/Math.sqrt(lag/60);
  const a=z(alts,alt),c=z(px,btc);
  if(!Number.isFinite(a+c)||Math.abs(a)<1.5)continue;
  const mode=Math.abs(c)<.5?'quiet':a*c<0?'opposed':null;
  if(!mode)continue;
  for(const threshold of [1.5,2.5])for(const dir of [1,-1]){
   if(Math.abs(a)<threshold)continue;
   const side=dir*a>0?'yes':'no';
   // panel index 5 is second 315. Load second 310 separately for latency stress.
   const book=[];book[300]=b;book[305]=f;book[310]=slow(t);
   const o=intent(book,300,side);
   if(o)groups[[lag,threshold,mode,dir]].push({...o,t,...labels.get(t)});
  }
 }
}
for(const [k,rows] of Object.entries(groups)){
 const x=score(rows,start,end),a=x.base;
 x.pass=a.trades>=30&&Math.min(sum(a.weekly.slice(0,9)),sum(a.weekly.slice(9)),x.stress.mean,x.slow.mean,a.ex5)>0;
 out[k]=x;
 console.log(k,a.trades,a.mean.toFixed(3),x.stress.mean.toFixed(3),x.slow.mean.toFixed(3),x.pass);
}
writeFileSync('research/ideas/renewal/shock.json',serialize({eligible,out}));
import {loadBook} from '../../books/archive.mjs';
function slow(t){return loadBook('WXBTC15M',t,310,1)[0];}
