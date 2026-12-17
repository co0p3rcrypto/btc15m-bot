import {START,END} from '../../books/ledger.mjs';
import {loadBook,tape} from '../../books/archive.mjs';
import {createHash} from 'node:crypto';
import {openSync,closeSync,writeSync,mkdirSync,renameSync,writeFileSync,existsSync,statSync,readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
export const dir='research/data/printstudy/';
const count=(END-START)/900, per=600*6, bytes=count*per*8;
export function prepare(){
 mkdirSync(dir,{recursive:true});
 const f=openSync(dir+'books.f64.tmp','w'),rows=[],hash=createHash('sha256');
 const v=new Float64Array(per),buf=Buffer.from(v.buffer);
 let valid=0,swaps=0;
 try{
  for(let t=START;t<END;t+=900){
   const b=loadBook('WXBTC15M',t,0,600),raw=tape('WXBTC15M',t);
   assert(!raw.missing);
   // No anonymous grouping keys required. Use observed cash amounts only.
   const trades=raw.rows.filter(r=>r[0]<600).map(r=>r.slice(0,4));
   swaps+=trades.length;
   rows.push([t,trades]);
   v.fill(NaN);
   for(let s=0;s<600;s++){
    if(!b[s])continue;
    valid++;
    const {yes:y,no:n}=b[s];
    assert(y.ts===t+s&&n.ts===t+s);
    v.set([y.bid,y.ask,y.askQty,n.bid,n.ask,n.askQty],6*s);
   }
   assert.equal(writeSync(f,buf),buf.length);
   hash.update(buf);
   if(rows.length%2016===0)console.log(rows.length,'markets');
  }
 }finally{closeSync(f);}
 assert.equal(statSync(dir+'books.f64.tmp').size,bytes);
 writeFileSync(dir+'prints.json.tmp',JSON.stringify(rows));
 renameSync(dir+'books.f64.tmp',dir+'books.f64');
 renameSync(dir+'prints.json.tmp',dir+'prints.json');
 const meta={start:START,end:END,count,bytes,valid,swaps,sha256:hash.digest('hex')};
 writeFileSync(dir+'meta.json',JSON.stringify(meta));
 console.log(meta);
}
export function openPanel(){
 assert(existsSync(dir+'meta.json'),'run cache.mjs first');
 const buf=readFileSync(dir+'books.f64');
 const meta=JSON.parse(readFileSync(dir+'meta.json'));
 assert.equal(buf.length,bytes);
 assert.equal(createHash('sha256').update(buf).digest('hex'),meta.sha256);
 const data=new Float64Array(buf.buffer,buf.byteOffset,bytes/8),prints=JSON.parse(readFileSync(dir+'prints.json'));
 assert.equal(prints.length,count);
 function book(t,s){
  const i=(t-START)/900;
  if(!Number.isInteger(i)||i<0||i>=count||!Number.isInteger(s)||s<0||s>=600)throw Error('Out of bounds snapshot');
  const j=i*per+s*6;
  if(!Number.isFinite(data[j]))return;
  const yes={ts:t+s,bid:data[j],ask:data[j+1],askQty:data[j+2]};
  const no={ts:t+s,bid:data[j+3],ask:data[j+4],askQty:data[j+5]};
  return {yes,no,mid:(yes.bid+yes.ask+2-no.bid-no.ask)/4,spread:yes.ask+no.ask-1};
 }
 return {book,prints,meta,data};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)prepare();
