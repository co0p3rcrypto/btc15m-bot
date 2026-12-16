// Calibration study: extract per-window book snapshots + labels + BTC vol regime. Offline only.
// From repo root: node research/ideas/calib/extract.mjs design|later
import {readdirSync,writeFileSync,existsSync} from 'node:fs';
import {START,SPLIT,END} from '../../books/ledger.mjs';
import {loadBook,outcomes,readData,priceSeries} from '../../books/archive.mjs';
const period=process.argv[2];
if(!['design','later'].includes(period))throw Error('period');
const [LO,HI]=period==='design'?[START,SPLIT]:[SPLIT,END];
const P=priceSeries();
// minute log returns on the Binance 1 s close grid
const M0=1780272000+60, NM=Math.floor((1797292800-M0)/60);
const r2=new Float64Array(NM+1);
for(let i=1;i<=NM;i++){const a=P(M0+(i-1)*60),b=P(M0+i*60);const r=Math.log(b/a);r2[i]=r2[i-1]+(Number.isFinite(r)?r*r:0);}
const rms=(t,mins)=>{const i=Math.floor((t-M0)/60);if(i-mins<0)return null;return Math.sqrt((r2[i]-r2[i-mins])/mins);};
const box=readData('world-box.json'),fin=readData('world-final.json'),thin=readData('world-thin.json'),na=readData('world-new-a.json');
const lab15=outcomes();
function label(series,t){
  if(series==='WXBTC15M')return lab15.get(t)?.up;
  for(const src of [box,fin,thin,na]){const v=src[series]?.[t];if(v&&typeof v.up==='boolean')return v.up;}
  return undefined;
}
const CFG={15:{secs:[60,120,180,240,300,360,420,480,540],off:30,n:580},5:{secs:[30,60,90,120,150,180,210,240],off:0,n:300},
  60:{secs:[2760,2880,3000,3120,3240],off:2730,n:580}};
const SERIES=['WXBTC15M','WXBTC5M','WXBTC60M',...['ETH','SOL','XRP','HYPE'].flatMap(a=>['WX'+a+'15M','WX'+a+'5M','WX'+a+'60M'])];
const q=x=>x?[+x.ask.toFixed(5),+(x.ask*x.askQty).toFixed(2)]:null;
const out=[],audit={};
for(const series of SERIES){
  const len=+/(\d+)M$/.exec(series)[1],C=CFG[len],a=audit[series]={files:0,labelled:0,bad:0};
  const dir='research/data/history/'+series;if(!existsSync(dir))continue;
  for(const f of readdirSync(dir)){
    const t=+f.split('.')[0];if(!(t>=LO&&t+len*60<=HI))continue;
    a.files++;const up=label(series,t);if(typeof up!=='boolean')continue;
    let b;try{b=loadBook(series,t,C.off,C.n);}catch{a.bad++;continue;}
    a.labelled++;
    const pts={};
    for(const s of C.secs){const x=b[s-C.off];if(!x)continue;const x5=b[s+5-C.off],x10=b[s+10-C.off];
      pts[s]={mid:+x.mid.toFixed(5),spr:+x.spread.toFixed(4),y:q(x.yes),n:q(x.no),y5:q(x5?.yes),n5:q(x5?.no),y10:q(x10?.yes),n10:q(x10?.no)};}
    const d=new Date(t*1000);
    out.push({series,t,up,dow:d.getUTCDay(),hour:d.getUTCHours(),v30:rms(t+C.secs[0],30),v240:rms(t+C.secs[0],240),v1d:rms(t+C.secs[0],1440),v7d:rms(t+C.secs[0],10080),pts});
  }
  console.log(series,JSON.stringify(a));
}
writeFileSync(`research/data/calib/rows-${period}.json`,JSON.stringify(out));
console.log('rows',out.length);
