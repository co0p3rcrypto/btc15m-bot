// X4 (SELFCROSS.md): YES + NO of one market below $1 after costs. Cached books only, offline.
import {existsSync,writeFileSync} from 'node:fs';
import {loadBook} from './archive.mjs';
import {fileFor} from './fetch.mjs';
import {START,END} from './ledger.mjs';
const legCost=a=>(a+.005)/.97+.01,OCT=1790812800;
const cost=q=>q?.yes&&q?.no&&q.yes.ask*q.yes.askQty>=1&&q.no.ask*q.no.askQty>=1?legCost(q.yes.ask)+legCost(q.no.ask):null;
const out={};
for(const [series,len,step] of [['WXBTC15M',900,900],['WXBTC5M',300,300],['WXBTC60M',3600,3600]]){
  const ev=[];let windows=0;
  for(let t=START;t<END;t+=step){if(!existsSync(fileFor(series,t)))continue;windows++;const b=loadBook(series,t,0,len);
    for(let k=0;k<len;k++){const c=cost(b[k]);if(c==null||c>=1)continue;
      const c5=cost(b[k+5]),c10=cost(b[k+10]);
      ev.push({t,k,c,c5,c10,depth:Math.min(b[k].yes.askQty,b[k].no.askQty),p5:c5!=null&&c5<1?1-c5:null,p10:c10!=null&&c10<1?1-c10:null});break;}}
  const a5=ev.filter(e=>e.p5!=null),a10=ev.filter(e=>e.p10!=null);
  out[series]={windows,events:ev.length,at5:a5.length,profit5:a5.reduce((s,e)=>s+e.p5,0),at10:a10.length,profit10:a10.reduce((s,e)=>s+e.p10,0),
    sinceOct:a5.filter(e=>e.t>=OCT).length,seconds:ev.map(e=>e.k),last:ev.at(-1)&&new Date(ev.at(-1).t*1000).toISOString().slice(0,10),events_:ev};
  console.log(series,{...out[series],events_:undefined});
}
const m=out.WXBTC15M;m.pass=m.sinceOct>=10&&m.profit10>0;console.log('primary WXBTC15M pass',m.pass);
writeFileSync('research/books/selfcross.json',JSON.stringify(out,null,1));
