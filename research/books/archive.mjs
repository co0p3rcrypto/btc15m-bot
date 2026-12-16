// Strict offline readers. No socket or API calls when imported.
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {tickerAt,minutesOf} from '../../world-quotes.mjs';
import {fileFor,validateHistory} from './fetch.mjs';
import {START, END} from './ledger.mjs';
export const readData=f=>JSON.parse(readFileSync('research/data/'+f));
export const readBoth=f=>({...readData(f+'-oos.json'),...readData(f+'-is.json')});
export function outcomes(){
  const labels=readBoth('world'),strikes=readBoth('world-late'),data=new Map();
  for(let t=START;t<END;t+=900){
    const r=labels[t],m=strikes[t];
    if(!r||!m||typeof r.up!=='boolean'||!(m.open>0&&m.close>0)||m.result!==(r.up?'yes':'no')||
       r.up!==(m.close>=m.open)||!Number.isSafeInteger(r.settled)||r.settled<t+960)throw Error('Bad settlement '+t);
    data.set(t,{up:r.up,settled:r.settled,open:m.open,close:m.close});
  }
  return data;
}
export function tape(series,t){
  const a=readData('swaps/'+series+'/'+t+'.json');
  if(a.t!==t||a.ticker!==tickerAt(series,t*1000).ticker||!Array.isArray(a.rows)||
    a.rows.some(([s],i)=>s<0||s>=minutesOf(series)*60||(i>0&&s<a.rows[i-1][0]))) throw Error('Trade archive identity/order');
  return a;
}
export function quality(){
  return {windows:0,unavailable:0,empty:0,buckets:0,missing:0,differentSlot:0,invalid:0,crossed:0,valid:0,insufficient:0};
}
export function indexed(book,start,n,q=quality()){
  const ys=new Array(n),ns=new Array(n),xs=new Array(n);
  q.windows++;q.buckets+=n;
  if(!book){q.unavailable++;q.missing+=n;return xs;}
  if(!book.yes.length&&!book.no.length)q.empty++;
  for(const row of book.yes)if(row.ts>=start&&row.ts<start+n)ys[row.ts-start]=row;
  for(const row of book.no)if(row.ts>=start&&row.ts<start+n)ns[row.ts-start]=row;
  for(let s=0;s<n;s++){
    const y=ys[s], no=ns[s];
    if(!y||!no){q.missing++;continue;}
    if(y.slotId!==no.slotId){q.differentSlot++;continue;}
    if(![y.bid,no.bid,y.ask,no.ask].every(x=>Number.isFinite(x)&&x>0&&x<1)){q.invalid++;continue;}
    if(y.ask<y.bid||no.ask<no.bid){q.crossed++;continue;}
    q.valid++;
    if(!(y.ask*y.askQty>=1&&no.ask*no.askQty>=1))q.insufficient++;
    xs[s]={yes:y,no,slot:y.slotId,mid:(y.bid+y.ask+2-no.bid-no.ask)/4,spread:y.ask+no.ask-1};
  }
  return xs;
}
export function loadBook(series,t,offset=0,n=600,q=quality()){
  const r=JSON.parse(gunzipSync(readFileSync(fileFor(series,t))));
  if(r.t!==t||r.ticker!==tickerAt(series,t*1000).ticker||r.lo>t+offset||r.hi<t+offset+n-1)
    throw Error('Wrong market or partial file '+r.ticker);
  if(r.book)validateHistory(r.book,r.lo,r.hi);
  return indexed(r.book,t+offset,n,q);
}

export function priceSeries(){
  const b=readFileSync('research/data/btc1s-close.f32');
  const px=new Float32Array(b.buffer,b.byteOffset,b.length/4);
  if(px.length!==1797292800-1780272000)throw Error('BTC data size');
  return t=>px[t-1780272000];
}
