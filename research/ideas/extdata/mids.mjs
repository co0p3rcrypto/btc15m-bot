// Extract World WXBTC15M YES mid at decision seconds 60 and 300 (book second s, usable at t+s+1). Offline, read-only.
// node research/ideas/extdata/mids.mjs design|later   -> research/data/extdata/mids-<period>.json
import {writeFileSync} from 'node:fs';
import {START,SPLIT,END} from '../../books/ledger.mjs';
import {loadBook,outcomes,quality} from '../../books/archive.mjs';
const period=process.argv[2];if(!['design','later'].includes(period))throw Error('period');
const [a,b]=period==='design'?[START,SPLIT]:[SPLIT,END];
const labels=outcomes(),q=quality(),out={};
for(let t=a;t<b;t+=900){
  const l=labels.get(t);let bk;
  try{bk=loadBook('WXBTC15M',t,0,320,q);}catch(e){continue;}
  const m=s=>bk[s]?+bk[s].mid.toFixed(5):null, sp=s=>bk[s]?+bk[s].spread.toFixed(4):null;
  out[t]={up:l.up,open:l.open,m60:m(60),m300:m(300),sp60:sp(60),sp300:sp(300)};
}
writeFileSync(`research/data/extdata/mids-${period}.json`,JSON.stringify(out));
console.log(period,Object.keys(out).length,q);
