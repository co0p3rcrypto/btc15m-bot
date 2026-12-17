import {readData,priceSeries,outcomes} from '../../books/archive.mjs';
import {START,END,quoteProblem} from '../../books/ledger.mjs';
import {compare} from './compare.mjs';
import assert from 'node:assert/strict';
const px=priceSeries(),labels=outcomes(),panel=readData('renewal-panel.json'),paths=readData('renewal-mid.json');
assert.equal(paths.length,(END-START)/900);
const groups={primary:[]},rules=[];
for(const lag of [30])for(const points of [8,10])for(const cents of [0,1,2,3])for(const confirm of [true,false])for(const width of [1,3]){
  const key=[lag,points,width,cents,confirm].join('-');
  groups[key]=[];
  rules.push({lag,points,width,cents,confirm,key});
}
for(const [i,[t,,,b,a,f,s]] of panel.entries()){
  const [ts,path]=paths[i];
  assert(t===ts&&ts===START+900*i&&path.length===301);
  if(!b||!a)continue;
  function add(k,d,cut=.04){
    if(!d)return;
    const side=d>0?'yes':'no',q=b[side],trigger=a[side];
    if(quoteProblem(q)||quoteProblem(trigger)||trigger.ask+cut>q.ask+1e-12)return;
    groups[k].push({cut,t,side,q,s:305,ten:f?.[side],slow:s?.[side],...labels.get(t)});
  }
  let mean=0,spot=0,n=0,last=-1;
  for(let j=-60;j<0;j++)mean+=px(t+j)/60;
  for(let j=1;j<=300;j++){
    const r=Math.log(px(t+j)/mean),d=r>.00015?1:r<-.00015?-1:0;
    if(d&&d!==spot){if(spot)n++;last=j;spot=d;}
  }
  if(n>=3&&last>=270){add('primary',-spot);continue;}
  let gap=0,max=0,count=0;
  for(const p of path){
    if(p===null){max=Math.max(max,++gap);continue;}
    gap=0;count++;
  }
  if(count<240||max>10||path[300]===null)continue;
  function mid(j,width){
    const a=path.slice(j-width+1,j+1);
    if(a.includes(null))return NaN;
    return a.sort((a,b)=>a-b)[width>>1]-5000;
  }
  for(const {lag,points,width,cents,confirm,key} of rules){
    const x=mid(300-lag,width),y=mid(300,width);
    if(Math.abs(x)<=300&&Math.abs(y)>=points*100)if(!confirm||y*(px(t+300)-px(t+270))>0)add(key,Math.sign(y),cents/100);
  }
}
compare(groups,'research/ideas/renewal/entry.json');
