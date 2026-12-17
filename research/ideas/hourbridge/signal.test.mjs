import test from 'node:test';
import assert from 'node:assert/strict';
import {signal,variants,implied,normal,score} from './signal.mjs';
const t=1783900800;
function book(s,mid){
 const side=p=>({ts:t+s,ask:p+.005,bid:p-.005,askQty:100});
 return {mid,spread:.01,yes:side(mid),no:side(1-mid)};
}
const params=hour=>({t,hour,quarter:()=>book(0,.5),strike:100,open:()=>100,settled:()=>undefined,px:()=>100});
test('normal-score conversion is symmetric and shrinks equal strikes toward even',()=>{
 assert.equal(Object.keys(variants()).length,32);
 assert(Math.abs(normal(1.96)-.975)<.00001);
 for(const p of [.05,.25,.5,.75,.95])assert(Math.abs(normal(score(p))-p)<1e-6);
 const high=implied(.8,117,0,100,100,1);
 assert(high>.5&&high<.8);
 assert(implied(.5,117,900,100.1,100,.0005)>.5);
 assert(implied(.5,117,900,99.9,100,.0005)<.5);
});
test('common strike is checked and other market input always lags the decision',()=>{
 const h={120:book(120,.35),125:book(125,.30)};
 const seen=[];
 const a={...params(h),quarter:(ts,s)=>{seen.push(s);return book(s,.5);}};
 const x=signal(a);
 assert.equal(x.get('opening,10,1,2').side,'yes');
 assert(seen.includes(117)&&!seen.includes(120));
 assert.equal(signal({...a,open:()=>102}).size,0);
});
test('a later fill cannot alter an earlier trigger',()=>{
 const h={120:book(120,.35),125:book(125,.30),300:book(300,.35),305:book(305,.30)};
 const rule='opening,6,1,2';
 const initial=signal(params(h)).get(rule);
 assert.equal(initial.s,125);
 h[130]=book(130,.99);
 assert.deepEqual(signal(params(h)).get(rule),initial);
});
test('quarter surprise requires release at the decision time',()=>{
 const h={540:book(540,.4),1020:book(1020,.5),1025:book(1025,.46)};
 const x=params(h);
 assert.equal(signal(x).size,0);
 const released=(start,now)=>{assert.equal(start,t);assert.equal(now,t+1021);return true;};
 assert.equal(signal({...x,settled:released}).get('surprise,jump,1,2').side,'yes');
});
test('opposite changes after a quarter reset are distinct from continuation',()=>{
 const h={869:book(869,.4),899:book(899,.5),930:book(930,.42),935:book(935,.45)};
 const r=signal(params(h));
 assert.equal(r.get('boundary,flip,1,2').side,'no');
 assert(!r.has('boundary,same,1,2'));
});
