import {readData,indexed,loadBook} from '../../books/archive.mjs';
import {START,END,WEEK,serialize,sum,quoteProblem} from '../../books/ledger.mjs';
import {score} from './long.mjs';
import x from './extended.json' with {type:'json'};
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const rows=[...readData('long-orders.json').baseline,...x.details].sort((a,b)=>a.t-b.t);
for(const r of rows){
 const {t,side}=r;
 const b=t>=START&&t<END?loadBook('WXBTC15M',t,300,16):indexed(readData((t<START?'renewal-early/':'renewal-check/')+t+'.json').book,t+300,16);
 const q=b[0][side],a=b[5][side];
 assert(!quoteProblem(a)&&a.ask<=r.limit+1e-8);
 assert(Math.abs(b[15][side].ask-r.ten.ask)<1e-7);
 const first=Array.from({length:6},(_,i)=>b[i]?.[side]?.ask);
 r.flags={spread:a.ask-a.bid<=q.ask-q.bid,depth:a.askQty>=q.askQty,small:a.ask>=q.ask-.08,
 rebound:first.every(Number.isFinite)&&a.ask>Math.min(...first),low:first.every(Number.isFinite)&&a.ask===Math.min(...first),
 stable:b[4]?.[side]?.ask<=r.limit,firm:a.bid>=q.bid-(q.ask-r.limit),narrow:a.ask-a.bid<=.03,
 early:b[2]?.[side]?.ask<=r.limit,liquid:a.askQty*a.ask>=10};
}
function test(input,full=false){
 const {result,log}=score(input,x.start,x.start+27*WEEK,full);
 return {net:result.net,mean:result.net/x.weeks,dd:result.drawdown,n:log.length,weekly:result.weekly,halves:[START,START+13*WEEK].map(t=>sum(log.filter(r=>r.t>=t&&r.t<t+13*WEEK).map(r=>r.profit)))};
}
const base=test(rows),cap=test(rows,true),out=[];
assert(Math.abs(base.net-x.base.net)<1e-6);
for(const leg of ['primary','breakout','both'])for(const flag of Object.keys(rows[0].flags)){
 const selected=rows.filter(r=>leg!=='both'&&r.kind!==leg||r.flags[flag]);
 const a=test(selected),b=test(selected,true);
 const delta=a.weekly.map((v,i)=>v-base.weekly[i]);
 const gains=a.halves.map((v,i)=>v-base.halves[i]);
 out.push({leg,flag,a,b,gains,exBest:sum(delta)-Math.max(...delta),capGain:b.net-cap.net});
}
out.sort((a,b)=>b.a.net-a.a.net);
for(const v of out.slice(0,7))console.log(v.leg,v.flag,v.a.n,...[v.a.mean,v.a.dd,...v.gains,v.exBest,v.capGain].map(x=>x.toFixed(3)));
writeFileSync('research/ideas/renewal/path-risk.json',serialize({base,cap,out}));
