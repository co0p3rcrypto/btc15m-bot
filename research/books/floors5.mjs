// Pre-registration X4: quarter floor (15m + final 5m) for ETH, SOL, XRP and HYPE. Public read-only history; offline scoring.
// node research/books/floors4.mjs [COIN ...]   (books cached under research/data/history/WX{coin}60M-end/ and WX{coin}5M/)
import {existsSync,mkdirSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {tickerAt} from '../../world-quotes.mjs';
import {request,validateHistory} from './fetch.mjs';
import {indexed} from './archive.mjs';
const B='https://markets-api-proxy.world-xyz.workers.dev/api/v1';
const FROM=1785542400,TO=1797235200; // 1 Aug 00:00 .. 14 Dec 08:00 UTC (hours)
const legCost=ask=>(ask+.005)/.97+.01;
async function book(series,t,lo,hi,suffix=''){
  const dir='research/data/history/'+series+suffix,file=dir+'/'+t+'.json.gz';
  if(existsSync(file))return JSON.parse(gunzipSync(readFileSync(file)));
  mkdirSync(dir,{recursive:true});
  const ticker=tickerAt(series,t*1000).ticker;
  const b=await request(B+'/market/'+ticker+'/price-history?startTs='+lo+'&endTs='+hi+'&resolution=1');
  if(b)validateHistory(b,lo,hi);
  const rec={ticker,t,lo,hi,book:b};
  writeFileSync(file+'.part',gzipSync(JSON.stringify(rec),{level:3}));renameSync(file+'.part',file);
  return rec;
}
const meta=async(series,t)=>{const m=await request(B+'/market/'+tickerAt(series,t*1000).ticker);
  return m&&{status:m.status,result:m.result,open:Number(m.metadata?.open_price)/1e11,close:Number(m.metadata?.close_price)/1e11};};
function pairCost(o,i,s,pairing){
  const a=o[s],b=i[s];if(!a||!b)return null;
  const [l1,l2]=pairing==='A'?[a.yes,b.no]:[a.no,b.yes];
  if(!(l1.ask*l1.askQty>=1&&l2.ask*l2.askQty>=1))return null;
  return legCost(l1.ask)+legCost(l2.ask);
}
const coins=process.argv.slice(2).length?process.argv.slice(2):['ETH','SOL','XRP','HYPE'];
// Merge into the existing report so separate runs per coin never overwrite each other.
const OUT='research/books/floors5.json';
const report=existsSync(OUT)?JSON.parse(readFileSync(OUT)):{prereg:'research/books/FLOORS5.md',coins:{}};
for(const coin of coins){
  const S60=`WX${coin}15M`,S15=`WX${coin}5M`;
  const r={hours:0,missing:0,candidateHours:0,equal:0,valid:0,events:[],sameClose:0,checked:0,doubleLoss:0};
  for(let h=FROM;h<TO;h+=3600){
    const t=h+3300;
    const [o,i]=await Promise.all([book(S60,h+2700,h+3300,h+3599,'-end'),book(S15,t,t,t+299)]);
    if(!o.book||!i.book){r.missing++;continue;}
    r.hours++;
    const O=indexed(o.book,h+3300,300),I=indexed(i.book,t,300); // index k = second k of the final 5m window
    let any=false;
    for(let k=10;k<=280&&!any;k++)for(const p of ['A','B']){const c=pairCost(O,I,k,p);if(c!=null&&c<1){any=true;break;}}
    if(!any)continue;
    r.candidateHours++;
    const [m60,m15]=await Promise.all([meta(S60,h+2700),meta(S15,t)]);
    if(!m60||!m15||m60.status!=='finalized'||m15.status!=='finalized'){r.missing++;continue;}
    r.checked++;if(Math.abs(m60.close-m15.close)<1e-9)r.sameClose++;
    if(m60.open===m15.open){r.equal++;continue;}
    const p=m60.open<m15.open?'A':'B';
    const pay=p==='A'?Number(m60.result==='yes')+Number(m15.result==='no'):Number(m60.result==='no')+Number(m15.result==='yes');
    if(pay===0)r.doubleLoss++;
    for(let k=10;k<=280;k++){
      const c=pairCost(O,I,k,p);if(c==null||c>=1)continue;
      const c5=pairCost(O,I,k+5,p),c10=pairCost(O,I,k+10,p);
      r.valid++;
      r.events.push({hour:h,second:3300+k,cost:c,cost5:c5,cost10:c10,pay,profit5:c5!=null&&c5<1?pay-c5:null,profit10:c10!=null&&c10<1?pay-c10:null,
        sameClose:Math.abs(m60.close-m15.close)<1e-9});
      break;
    }
  }
  const at5=r.events.filter(e=>e.profit5!=null),at10=r.events.filter(e=>e.profit10!=null),oct=at5.filter(e=>e.hour>=1790812800);
  r.summary={events:r.events.length,at5:at5.length,at10:at10.length,profit5:at5.reduce((a,e)=>a+e.profit5,0),profit10:at10.reduce((a,e)=>a+e.profit10,0),
    sinceOct:oct.length,lastEvent:r.events.at(-1)?.hour??null,losses5:at5.filter(e=>e.profit5<0).length,
    pass:oct.length>=10&&r.doubleLoss===0&&at10.reduce((a,e)=>a+e.profit10,0)>0};
  report.coins[coin]=r;
  console.log(coin,{hours:r.hours,missing:r.missing,candidateHours:r.candidateHours,checked:r.checked,sameClose:r.sameClose,doubleLoss:r.doubleLoss,...r.summary});
  const merged=existsSync(OUT)?JSON.parse(readFileSync(OUT)):report;merged.coins[coin]=r;writeFileSync(OUT,JSON.stringify(merged,null,1));
}
