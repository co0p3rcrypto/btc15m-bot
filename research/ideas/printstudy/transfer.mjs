import {readFileSync,existsSync,writeFileSync} from 'node:fs';
import {request,validateHistory} from '../../books/fetch.mjs';
import {indexed,loadBook,tape} from '../../books/archive.mjs';
import {fetchSwaps,swapFile} from '../../books/fetch-swaps.mjs';
import {START,END,WEEK,replay,quoteProblem} from '../../books/ledger.mjs';
import {tickerAt} from '../../../world-quotes.mjs';
import {vote} from './prints.mjs';
import {dir} from './cache.mjs';
import {limitOrder,save} from './benchmark.mjs';
import assert from 'node:assert/strict';

const first=1785744000,stop=first+19*WEEK;
const all=new Map([['early',['WXBTC15M',1781183700,START,900]],['later',['WXBTC15M',END,1797499800,900]],
 ['sol',['WXSOL15M',first,stop,900]],...['ETH','XRP','HYPE'].map(a=>[a.toLowerCase(),['WX'+a+'15M',first+2700,stop,3600]])]);
const valid=b=>b&&b.mid>=.35&&b.mid<=.65&&b.spread<=.04;
function eligible(t,book){
 const b=book[0],a=book[5];
 if(!valid(b)||!a)return [];
 return ['yes','no'].map(side=>limitOrder(t,540,'reverse',side,b,a,.02)).filter(Boolean);
}
function assetCandidates(series,start,end,step){
 const file=dir+series+'-possible.json';
 if(existsSync(file))return JSON.parse(readFileSync(file));
 const times=[];
 let windows=0,missing=0,near=0;
 for(let t=start;t<end;t+=step){
  windows++;
  const book=loadBook(series,t,540,6);
  if(!book[0]||!book[5]){missing++;continue;}
  if(valid(book[0]))near++;
  if(eligible(t,book).length)times.push(t);
 }
 const saved={windows,missing,near,times};
 writeFileSync(file,JSON.stringify(saved));
 return saved;
}
async function getMarket(series,t,history){
 const ticker=tickerAt(series,t*1000).ticker;
 const url='https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+ticker;
 const file=dir+ticker+(history?'-book.json':'-label.json');
 if(!existsSync(file)){
  const data=await request(url+(history?'/price-history?startTs='+(t+540)+'&endTs='+(t+555)+'&resolution=1':''));
  if(!data)return;
  if(history)validateHistory(data,t+540,t+555);
  else assert(data.ticker===ticker&&data.openTime===t&&data.closeTime===t+900&&data.status==='finalized'&&['yes','no'].includes(data.result));
  writeFileSync(file,JSON.stringify(history?data:{up:data.result==='yes',settled:Math.max(t+900,data.closedAt||0)+60}));
 }
 const data=JSON.parse(readFileSync(file));
 return history?indexed(data,t+540,16):data;
}
function score(rows,start,weeks,mode){
 const orders=[],log=[];
 for(const r of rows){
  const x=mode==='slow'?r.ten:r.five;
  if(quoteProblem(x)||x.ask>r.limit+1e-12)continue;
  orders.push({...r,ten:mode==='cap'?{...x,ask:r.limit}:x});
 }
 const a=replay(orders,start,start+weeks*WEEK,{delay:10,extra:mode==='stress'?.01:0,log});
 return {net:a.net,trades:a.trades,wins:a.wins,drawdown:a.drawdown,blocks:a.blocks,log};
}
async function collect(name,[series,start,end,step]){
 const btc=series==='WXBTC15M',c=btc?null:assetCandidates(series,start,end,step);
 const windows=c?c.windows:(end-start)/900;
 const times=c?c.times:Array.from({length:windows},(_,i)=>start+i*900);
 console.log(name,windows,'windows',c?.missing??'-','missing prechecks',times.length,'tapes to check');
 if(process.argv.includes('--prepare'))return;
 const rows=[];
 let signals=0,missingTape=0,missingBook=0,missingLabel=0;
 for(const t of times){
  if(!existsSync(swapFile(series,t)))await fetchSwaps(series,t,t+900);
  const a=tape(series,t);
  if(a.missing){missingTape++;continue;}
  // Reversal depends on prints only. Other vote components are discarded.
  const direction=vote(a.rows,null,540).reverse;
  if(!direction)continue;
  signals++;
  const book=btc?await getMarket(series,t,true):loadBook(series,t,540,16);
  if(!book?.[0]||!book[5]){missingBook++;continue;}
  const o=eligible(t,book).find(x=>x.side===(direction>0?'no':'yes'));
  if(!o)continue;
  const label=await getMarket(series,t,false);
  if(!label){missingLabel++;continue;}
  rows.push({...o,...label,five:book[10]?.[o.side],ten:book[15]?.[o.side]});
 }
 const out={series,start,end,step,windows,missingScreen:c?.missing??null,screenedTapes:times.length,signals,missingTape,missingBook,missingLabel,orders:rows.length};
 for(const mode of ['base','slow','cap','stress'])out[mode]=score(rows,btc?start:first,btc?1:19,mode);
 console.log(name,'orders',rows.length,'trades',out.base.trades,'net',out.base.net);
 return out;
}
const report={};
for(const [name,params] of all){
 if(process.argv.includes('--assets')&&params[0]==='WXBTC15M')continue;
 if(process.argv.includes('--btc')&&params[0]!=='WXBTC15M')continue;
 report[name]=await collect(name,params);
}
if(!process.argv.includes('--prepare'))save(process.argv.includes('--btc')?'transfer-btc':process.argv.includes('--assets')?'transfer-assets':'transfer',report);
