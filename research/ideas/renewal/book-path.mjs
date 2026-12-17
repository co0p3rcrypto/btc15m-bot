import {loadBook} from '../../books/archive.mjs';
import {START,END} from '../../books/ledger.mjs';
import {writeFileSync} from 'node:fs';
const paths=[];
for(let t=START;t<END;t+=900){
  const book=loadBook('WXBTC15M',t,0,301);
  paths.push([t,book.map(v=>v&&v.spread<=.06?Math.round(v.mid*10000):null)]);
}
writeFileSync('research/data/renewal-mid.json',JSON.stringify(paths));
