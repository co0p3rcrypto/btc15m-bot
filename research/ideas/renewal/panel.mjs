import {loadBook} from '../../books/archive.mjs';
import {START,END} from '../../books/ledger.mjs';
import {writeFileSync} from 'node:fs';
const panel=[];
for(let t=START;t<END;t+=900){
  const b=loadBook('WXBTC15M',t,270,61);
  panel.push([t,...[270,290,300,305,315,320,325,330].map(s=>b[s-270]??null)]);
}
writeFileSync('research/data/renewal-panel.json',JSON.stringify(panel));
