import {readFileSync,writeFileSync} from 'node:fs';
import {serialize,sum} from '../../books/ledger.mjs';
const load=name=>JSON.parse(readFileSync('research/ideas/renewal/'+name+'.json'));
const top=load('entry')['30-8-1-2-false'];
const variants=['anchors','book-study','breakouts','entry'].flatMap(k=>Object.values(load(k)));
const blocks=variants.map(v=>Array.from({length:13},(_,i)=>v.base.delta[2*i]+v.base.delta[2*i+1]));
let extreme=0;
for(let mask=0;mask<8192;mask++){
  const max=Math.max(...blocks.map(row=>sum(row.map((v,i)=>mask&(1<<i)?v:-v))));
  extreme+=Number(max>=top.base.gain-1e-8);
}
const result={tested:variants.length,adjusted:extreme/8192,exBestWeek:top.base.gain-Math.max(...top.base.delta),exBestFive:top.alone.ex5*26};
console.log(result);
writeFileSync('research/ideas/renewal/selection-audit.json',serialize(result));
