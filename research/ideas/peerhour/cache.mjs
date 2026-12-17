import {loadBook,readData} from '../../books/archive.mjs';
import {writeFileSync,existsSync} from 'node:fs';
const labels=readData('world-new-a.json'),rows=[];
const single=process.argv.includes('--single');
const assets=(single?['ETH','SOL','XRP']:['ETH','SOL','XRP','HYPE']).map(a=>'WX'+a+'60M');
for(let t=1785744000;t<1797235200;t+=3600){
 const books=assets.map(series=>{
  if(!existsSync('research/data/history/'+series+'/'+t+'.json.gz'))return [];
  return loadBook(series,t,2730,580);
 });
 for(const j of [2880,3060,3240]){
  const group=books.map((b,i)=>{
   const series=assets[i],at=d=>b[j-2730+d];
   return {series,up:labels[series]?.[t]?.up,prev:at(-90),now:at(0),check:at(5),fast:at(13),slow:at(15)};
  });
  if(single)rows.push({t,j,group:group.filter(x=>x.prev&&x.now)});else if(group.every(x=>x.prev&&x.now))rows.push({t,j,group});
 }
}
writeFileSync(single?'research/data/singlehour.json':'research/data/peerhour.json',JSON.stringify(rows));
console.log(rows.length);
