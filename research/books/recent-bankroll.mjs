// Out-of-period check. Only retrieve strikes when a fixed-dollar discount exists.
import {request,validateHistory} from './fetch.mjs';
import {indexed} from './archive.mjs';
import {tickerAt} from '../../world-quotes.mjs';
import {quoteProblem,worst} from './ledger.mjs';
import {writeFileSync} from 'node:fs';
const base='https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/';
const jobs=[];
for(let h=1797235200;h<1797472800;h+=3600)
  for(const coin of ['BTC','ETH','SOL','XRP','HYPE'])jobs.push({h,coin});
const result={hours:jobs.length,empty:0,usable:0,candidates:0,valid:0,hits:[]};
async function worker(){
  while(jobs.length){
    const {h,coin}=jobs.shift();
    const urls=[60,15].map(n=>base+tickerAt('WX'+coin+n+'M',(h+3600-n*60)*1000).ticker);
    const start=h+2730,end=h+3299;
    const [outer,inner]=await Promise.all(urls.map(async url=>{
      const raw=await request(url+'/price-history?startTs='+start+'&endTs='+end+'&resolution=1');
      if(raw)validateHistory(raw,start,end);
      return indexed(raw,start,570);
    }));
    let metadata,usable=false;
    for(let k=0;k<=564;k++){
      const a=outer[k],b=inner[k];
      if(!a||!b||a.slot!==b.slot)continue;
      usable=true;
      const cheap=q=>!quoteProblem(q)&&Math.floor(1e6/worst(q.ask))>2020000;
      if(!(cheap(a.yes)&&cheap(b.no)||cheap(a.no)&&cheap(b.yes)))continue;
      if(!metadata){
        result.candidates++;
        metadata=await Promise.all(urls.map(url=>request(url)));
      }
      const [x,y]=metadata.map(m=>m?.metadata);
      if(!x?.feed_id_hex||x.feed_id_hex!==y?.feed_id_hex||!(x.open_price>0&&y.open_price>0))break;
      const diff=Number(x.open_price)-Number(y.open_price);
      if(!diff)break;
      const [u,v]=diff<0?['yes','no']:['no','yes'];
      if(!cheap(a[u])||!cheap(b[v]))continue;
      result.valid++;
      const c=outer[k+5],d=inner[k+5];
      if(c&&d&&c.slot===d.slot&&cheap(c[u])&&cheap(d[v])&&c[u].ask<=1.03*a[u].ask&&d[v].ask<=1.03*b[v].ask)
        result.hits.push({h,coin,k,minimum:Math.floor(1e6/worst(Math.max(c[u].ask,d[v].ask)))-2020000});
      break;
    }
    if(usable)result.usable++;else result.empty++;
  }
}
await Promise.all(Array.from({length:4},worker));
writeFileSync('research/books/recent-bankroll.json',JSON.stringify(result,null,2)+'\n');
console.log(result);
