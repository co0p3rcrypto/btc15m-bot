import {readData,priceSeries,outcomes} from '../../books/archive.mjs';
import {START,END,quoteProblem} from '../../books/ledger.mjs';
import {compare} from './compare.mjs';
import assert from 'node:assert/strict';
const px=priceSeries(),labels=outcomes(),panel=readData('renewal-panel.json'),paths=readData('renewal-mid.json');
assert.equal(paths.length,(END-START)/900);
const groups={primary:[],failed:[],resume:[],breakout:[],reject:[]};
const bands=[200,400,600];
for(const band of bands)for(const name of ['fade','follow','opposite','agree','chop'])groups[name+band]=[];
for(const [i,[t,,,b,a,f,s]] of panel.entries()){
  const [ts,path]=paths[i];
  assert(t===ts&&ts===START+900*i&&path.length===301);
  if(!b||!a)continue;
  function add(k,d){
    if(!d)return;
    const side=d>0?'yes':'no',q=b[side],trigger=a[side];
    if(quoteProblem(q)||quoteProblem(trigger)||trigger.ask+.04>q.ask+1e-12)return;
    groups[k].push({t,side,q,s:305,ten:f?.[side],slow:s?.[side],...labels.get(t)});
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
  if(path[270]!==null){
    const x=path[270]-5000,y=path[300]-5000;
    if(Math.abs(x)>=1000&&Math.abs(y)<=300){add('failed',-Math.sign(x));add('resume',Math.sign(x));}
    if(Math.abs(x)<=300&&Math.abs(y)>=1000){add('breakout',Math.sign(y));add('reject',-Math.sign(y));}
  }
  for(const band of bands){
    let side=0,changes=0,recent=-1;
    path.forEach((p,j)=>{
      if(p===null)return;
      const d=p>5000+band?1:p<5000-band?-1:0;
      if(d&&d!==side){if(side)changes++;side=d;recent=j;}
    });
    if(changes<3||recent<270)continue;
    add('fade'+band,-side);add('follow'+band,side);
    if(spot===-side)add('opposite'+band,-side);
    if(spot===side)add('agree'+band,-side);
    if(n>=2)add('chop'+band,-side);
  }
}
compare(groups,'research/ideas/renewal/book-study.json');
