// Out-of-sample check of the frozen 6.4 rules. Same pipeline for both periods:
// every WXBTC15M window, checkpoints at minutes 2, 3, 4, 6 (+8s), World chart percentages,
// Binance BTCUSDT minute closes and taker flow. No rule or parameter was changed for this run.
// node research/oos64.mjs   (after fetch-world64.mjs has written research/data/world-{oos,is}.json)
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {account} from '../p61.mjs';
import {rules64,live64,evaluate64,sigmaBp,LIMIT64} from '../p64.mjs';
const OFFSETS=[2,3,4,6].flatMap(m=>[m*60+7,m*60+7-60]); // must match fetch-world64.mjs
const W=604800000,read=f=>JSON.parse(readFileSync(f));
const minutes={...read('data/flow/minutes-summer.json'),...read('data/flow/minutes.json')};
const costs=Array.from({length:9},(_,i)=>i/4);
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const periods=[
  {key:'oos',label:'15 Jun – 14 Sep 2026 (unseen)',start:Date.UTC(2026,5,15,8,30)/1000,file:'research/data/world-oos.json'},
  {key:'is',label:'14 Sep – 14 Dec 2026 (rules designed here)',start:1789374600,file:'research/data/world-is.json'}];
const idx=s=>OFFSETS.indexOf(s);

function events(period,extra){
  const data=read(period.file),groups=Object.fromEntries(rules64.map(k=>[k,[]]));
  let windows=0,priced=0;
  for(let t=period.start;t<period.start+13*604800;t+=900){
    const w=data[t];
    if(!w)continue;
    windows++;
    for(const m of [2,3,4,6]){
      const t0=t+m*60,at=t0+8,yes=w.p[idx(m*60+7)],prev=w.p[idx(m*60+7-60)];
      const close=k=>minutes[t0-60*k]?.[2];
      if(!(yes>0&&yes<1)||!close(0)||!close(1))continue;
      priced++;
      const cost=mid=>(mid+.01+extra/100)/.97;
      const closes=Array.from({length:16},(_,i)=>close(15-i));
      const f={up:cost(yes),down:cost(1-yes),move:1e4*(close(0)/close(1)-1),
        priorMove:close(2)?1e4*(close(1)/close(2)-1):NaN,
        sigma:closes.every(Boolean)?sigmaBp(closes):NaN,trend15:closes[0]?1e4*(closes[15]/closes[0]-1):NaN,
        change:prev>0&&prev<1?yes-prev:NaN,flow:minutes[t0]?.[0],priorFlow:minutes[t0-60]?.[0]};
      for(const [name,v] of Object.entries(evaluate64(f))){
        if(v.reason||!(v.price<=.70))continue;
        groups[name].push({at:at*1000,win:t*1000,price:v.price,side:v.side,reason:'eligible',leg:v.leg,
          label:{side:w.up?'UP':'DOWN',finalized:true,settledAt:w.settled*1000}});
      }
    }
  }
  return {groups,windows,priced};
}
const report={tier:'chart_proxy',note:'Frozen 6.4 rules, no changes. Grade A control not testable: the historical model pipeline is not in the repository.',costs,limit:LIMIT64,periods:[]};
import {existsSync} from 'node:fs';
for(const p of periods.filter(p=>existsSync(p.file)&&!(p.key==='is'&&process.env.OOS_ONLY))){
  const grid=costs.map(x=>events(p,x)),start=p.start*1000,end=start+13*W;
  const strategies=rules64.map(rule=>{
    const gains=[];
    const {recent,...a}=account(grid[0].groups[rule],start,end,Infinity,LIMIT64,(r,x)=>gains.push(x));
    assert.equal(a.pending,0);
    const top=gains.filter(x=>x>0).sort((x,y)=>y-x);
    const mean=a.pnl/13,margin=2.179*Math.sqrt(sum(a.weekly.map(v=>(v-mean)**2))/156);
    return {name:rule,live:live64.includes(rule),...a,mean,ci:[mean-margin,mean+margin],
      curve:grid.map(g=>account(g.groups[rule],start,end,Infinity,LIMIT64).pnl/13),
      without5:(a.pnl-sum(top.slice(0,5)))/13,losing:a.weekly.filter(x=>x<0).length};
  });
  report.periods.push({key:p.key,label:p.label,start,end,windows:grid[0].windows,priced:grid[0].priced,strategies});
  console.log('\n'+p.label,'windows',grid[0].windows,'checkpoints',grid[0].priced);
  console.table(strategies.map(a=>({rule:a.name,wl:a.wins+'/'+a.losses,wk:a.mean.toFixed(2),
    ci:a.ci.map(x=>x.toFixed(2)).join('…'),c1:a.curve[4].toFixed(2),c2:a.curve[8].toFixed(2),dd:a.drawdown.toFixed(2),
    lose:a.losing,ex5:a.without5.toFixed(2)})));
}
writeFileSync('backtest64oos.json',JSON.stringify(report,(_,v)=>typeof v==='number'?+v.toFixed(6):v)+'\n');
