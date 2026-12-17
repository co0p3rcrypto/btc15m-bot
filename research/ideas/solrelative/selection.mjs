// Enumerate joint sign flips in Gray code order, one changed week per step.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const result=JSON.parse(readFileSync(new URL('./results.json',import.meta.url)));
const rows=result.tests.map(x=>x.full.base.weekly.map(n=>Math.round(n*1e6)));
const sums=rows.map(r=>r.reduce((a,b)=>a+b,0));
const peak=Math.max(...sums),n=1<<19;
let extreme=1,previous=0;
for(let i=1;i<n;i++){
 const mask=i^(i>>>1),changed=mask^previous,j=31-Math.clz32(changed);
 const sign=mask&changed?-2:2;
 let max=-Infinity;
 for(let k=0;k<rows.length;k++){
  sums[k]+=sign*rows[k][j];max=Math.max(max,sums[k]);
 }
 extreme+=Number(max>=peak);previous=mask;
}
assert(rows.every(r=>r.length===19)&&rows.length===64);
const audit={peak:peak/1e6,extreme,n,p:extreme/n};
console.log(audit);
writeFileSync(new URL('./selection.json',import.meta.url),JSON.stringify(audit,null,2)+'\n');
