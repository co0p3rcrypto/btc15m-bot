import {compare} from './compare.mjs';
import {readData,priceSeries,outcomes} from '../../books/archive.mjs';
import {START,END,WEEK,quoteProblem,replay,serialize,sum,median} from '../../books/ledger.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const px=priceSeries(),labels=outcomes(),panel=readData('renewal-panel.json');
const names=['short15','short30','long90','long120','last','median','post','blend','two','three','residence'];
const groups=Object.fromEntries(['primary',...names].map(n=>[n,[]]));
function cross(path,level,first=1){
  let side=0,changes=[],time=0;
  for(let j=first;j<=300;j++){
    const x=Math.log(path[j]/level),d=x>.00015?1:x<-.00015?-1:0;
    if(d&&side!==d){side=d;changes.push(j);}
    time+=side;
  }
  return {fade:changes.length>=4&&changes.at(-1)>=270?-side:0,changes,time};
}
for(const [i,[t,,,b,a,f,s]] of panel.entries()){
  assert.equal(t,START+900*i);
  if(!b||!a)continue;
  const path=Array.from({length:301},(_,j)=>px(t+j));
  const pre=Array.from({length:120},(_,j)=>px(t-120+j));
  assert([...path,...pre].every(p=>p>0));
  const mean=v=>v.reduce((a,p)=>a+p/v.length,0);
  const ref=mean(pre.slice(-60)),main=cross(path,ref);
  function add(k,d){
    if(!d)return;
    const side=d>0?'yes':'no',q=b[side],trigger=a[side];
    if(quoteProblem(q)||quoteProblem(trigger)||trigger.ask+.04>q.ask+1e-12)return;
    groups[k].push({t,side,q,s:305,ten:f?.[side],slow:s?.[side],...labels.get(t)});
  }
  if(main.fade){add('primary',main.fade);continue;}
  const votes=[15,30,90,120].map(n=>cross(path,mean(pre.slice(-n))).fade);
  votes.forEach((v,j)=>add(names[j],v));
  add('last',cross(path,pre.at(-1)).fade);
  add('median',cross(path,median(pre.slice(-60))).fade);
  add('post',cross(path,mean(path.slice(0,30)),30).fade);
  add('blend',cross(path,(ref+mean(path.slice(0,60)))/2,60).fade);
  const agree=votes.filter(Boolean);
  if(new Set(agree).size===1){
    if(agree.length>=2)add('two',agree[0]);
    if(agree.length>=3)add('three',agree[0]);
  }
  const c=main.changes;
  if(c.length>=3&&300-c.at(-1)<30&&c.at(-1)-c.at(-2)<30)add('residence',Math.sign(main.time));
}
compare(groups,'research/ideas/renewal/anchors.json');
