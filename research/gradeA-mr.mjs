// Grade A mean-reversion control (6.1 MR ≥15¢, one-loss daily stop) on rebuilt historical calls.
// node research/gradeA-mr.mjs <oos|is> [--json]
import {readFileSync} from 'node:fs';
import {account} from '../p61.mjs';
import {LIMIT64} from '../p64.mjs';
export function mrRows(calls,extra=0,{floor=.15}={}){
  const rows=[];
  for(const c of calls){
    const s=c.dir==='LONG'?1:-1,side=p=>s>0?p:1-p;
    if(!(c.yes>0&&c.yes<1)||!(c.prev>0&&c.prev<1)||!(c.spot60>0))continue;
    if(!(s*(c.spot/c.spot60-1)>0&&side(c.yes)-side(c.prev)>0))continue;
    const price=((1-side(c.yes))+.01+extra/100)/.97;
    if(price<floor||price>.70)continue;
    rows.push({at:(c.t+c.minute*60+8)*1000,win:c.t*1000,price,side:s>0?'DOWN':'UP',reason:'eligible',
      label:{side:c.up?'UP':'DOWN',finalized:true,settledAt:c.settled*1000}});
  }
  return rows;
}
export function summarize(file){
  const d=JSON.parse(readFileSync(file)),start=d.start*1000,end=start+13*604800000;
  const run=(extra,limit=LIMIT64,o)=>account(mrRows(d.calls,extra,o),start,end,Infinity,limit);
  const a=run(0),gains=[];
  account(mrRows(d.calls,0),start,end,Infinity,LIMIT64,(r,p)=>gains.push(p));
  const top=gains.filter(x=>x>0).sort((x,y)=>y-x),sum=x=>x.reduce((p,q)=>p+q,0);
  const mean=a.pnl/13,ci=2.179*Math.sqrt(sum(a.weekly.map(v=>(v-mean)**2))/156);
  return {a,mean,ci:[mean-ci,mean+ci],c1:run(1).pnl/13,c2:run(2).pnl/13,five:run(0,5,{floor:0}).pnl/13,
    ex5:(a.pnl-sum(top.slice(0,5)))/13,losing:a.weekly.filter(x=>x<0).length};
}
if(import.meta.url===`file://${process.argv[1]}`){
  const s=summarize(`research/data/gradeA-${process.argv[2]}.json`);
  console.log(process.argv[2],`${s.a.wins}W/${s.a.losses}L`,'wk',s.mean.toFixed(2),'ci',s.ci.map(x=>x.toFixed(2)).join('…'),
    '+1c',s.c1.toFixed(2),'+2c',s.c2.toFixed(2),'dd',s.a.drawdown.toFixed(2),'low',s.a.low.toFixed(2),'losingWks',s.losing,
    'ex-top5',s.ex5.toFixed(2),'| 6.1 MR ($5 limit, no floor)',s.five.toFixed(2));
  console.log('weekly',s.a.weekly.map(x=>x.toFixed(1)).join(' '));
}
