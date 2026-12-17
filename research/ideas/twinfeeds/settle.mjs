// Collect settlement metadata independently, only when observation ends.
import {existsSync,writeFileSync,renameSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {tickerAt} from '../../../world-quotes.mjs';
import {request} from '../../books/fetch.mjs';
import {root,start,end,worldURL} from './feeds.mjs';
export function settlement(t,m){
 assert(m.ticker===tickerAt('WXBTC15M',t*1000).ticker&&m.openTime===t&&m.closeTime===t+900);
 assert(m.rulesPrimary?.tokens?.source?.value==='Chainlink BTC/USD 60-second time-weighted average');
 if(m.status!=='finalized')return null;
 const open=Number(m.metadata?.open_price),close=Number(m.metadata?.close_price);
 assert(open>0&&close>0&&Number.isSafeInteger(open)&&Number.isSafeInteger(close));
 assert(m.result===(close>=open?'yes':'no'));
 assert([m.updatedAt,m.closedAt].every(x=>Number.isSafeInteger(x)&&x>=t+900));
 return {t,strike:open/1e11,close:close/1e11,result:m.result,settled:Math.max(m.updatedAt,m.closedAt,t+900)+60};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 assert(Date.now()>=end*1000,'Still observing');
 let n=0;
 for(let t=start;t<end;t+=900){
  const f=root+t+'-outcome.json';
  if(!existsSync(f)){
   const m=await request(worldURL(t));
   if(!m)continue;
   const out=settlement(t,m);
   if(!out)continue;
   writeFileSync(f+'.part',JSON.stringify(out));renameSync(f+'.part',f);
  }
  n++;
 }
 console.log('Finalized',n,'of',(end-start)/900);
}
