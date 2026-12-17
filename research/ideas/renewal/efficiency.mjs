import {readData,loadBook,outcomes} from '../../books/archive.mjs';
import {score,intent,START,END,sum,serialize} from '../../books/ledger.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const labels=outcomes(),paths=readData('renewal-mid.json'),groups={},out={};
for(const type of ['smooth','choppy'])for(const zone of ['inner','outer'])for(const dir of [1,-1])groups[[type,zone,dir]]=[];
for(const [i,[t,,,b,f]] of readData('renewal-panel.json').entries()){
 const [ts,p]=paths[i];assert.equal(t,ts);
 const a=Array.from({length:13},(_,j)=>p[180+j*10]);
 if(a.some(v=>v==null)||Math.abs(a[12]-5000)>2000)continue;
 const delta=a[12]-a[0],length=sum(a.slice(1).map((v,j)=>Math.abs(v-a[j])));
 if(length<1000||Math.abs(delta)<500)continue;
 const efficiency=Math.abs(delta)/length,type=efficiency>=.65?'smooth':efficiency<=.2?'choppy':null;
 if(!type)continue;
 const zone=Math.abs(a[12]-5000)<=1000?'inner':'outer';
 const book=[];book[300]=b;book[305]=f;book[310]=loadBook('WXBTC15M',t,310,1)[0];
 for(const dir of [1,-1]){
  const r=intent(book,300,dir*delta>0?'yes':'no');
  if(r)groups[[type,zone,dir]].push({...r,t,...labels.get(t)});
 }
}
for(const [k,rows] of Object.entries(groups)){
 const x=score(rows,START,END),a=x.base;
 x.pass=a.trades>=30&&Math.min(sum(a.weekly.slice(0,13)),sum(a.weekly.slice(13)),x.stress.mean,x.slow.mean,a.ex5)>0;
 out[k]=x;
 console.log(k,a.trades,a.mean.toFixed(3),x.stress.mean.toFixed(3),x.slow.mean.toFixed(3),a.blocks.funding,x.pass);
}
writeFileSync('research/ideas/renewal/efficiency.json',serialize(out));
