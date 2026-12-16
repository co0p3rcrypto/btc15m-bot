// Pre-registration 22, stage C: composite Binance predictor on World's recorded books. Offline only.
// Signals come from research/books/composite.py, fitted on pre-World data only. node research/books/composite.mjs
import {readFileSync,writeFileSync} from 'node:fs';
import {START,SPLIT,END,intent,score,serialize} from './ledger.mjs';
import {loadBook,outcomes,quality} from './archive.mjs';

const S=300,labels=outcomes(),q=quality(),src=JSON.parse(readFileSync('research/books/composite-signals.json'));
const out={tier:'historical_displayed_book',prereg:'research/books/composite.py',stageB:src.stageB,variants:[]};
const f=x=>(x>=0?'+':'')+x.toFixed(2);
for(const [name,list] of Object.entries(src.signals)){
  const rows=[];let refusedAtSignal=0,outside=0;
  for(const {t,side} of list){
    if(t<START||t>=END||t%900){outside++;continue;}
    const l=labels.get(t),b=loadBook('WXBTC15M',t,0,320,q),it=intent(b,S,side);
    if(!it){refusedAtSignal++;continue;}
    rows.push({t,...it,up:l.up,settled:l.settled});
  }
  const all=score(rows,START,END),design=score(rows,START,SPLIT),later=score(rows,SPLIT,END);
  const pass=all.base.trades>=60&&all.stress.mean>0&&all.slow.mean>0&&all.base.ex5>0&&all.stress.t>2.4&&
    design.stress.mean>0&&later.stress.mean>0&&later.stress.signP!=null&&later.stress.signP<=.05/2&&
    [all.base,all.stress,all.slow].every(r=>r.blocks.funding===0);
  out.variants.push({name,signals:list.length,refusedAtSignal,outside,all,design,later,pass});
  for(const [k,r] of Object.entries({all,design,later}))
    console.log(name.padEnd(8),k.padEnd(6),'n',r.base.trades,'won',r.base.wins,'avg',(r.base.averagePrice??0).toFixed(3),'wk',f(r.base.mean),'+1¢',f(r.stress.mean),'10s',f(r.slow.mean),'ex5',f(r.base.ex5),'t',r.stress.t.toFixed(2),'p',r.stress.signP);
  console.log(name,'refused at signal',refusedAtSignal,'→',pass?'PASS':'fail');
}
writeFileSync('research/books/composite.json',serialize(out));
