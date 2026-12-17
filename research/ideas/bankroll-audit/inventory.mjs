import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';

const files=execFileSync('git',['ls-files','-z','--','backtest*.json','research'],{encoding:'utf8'})
  .split('\0').filter(f=>f.endsWith('.json')&&!f.endsWith('-signals.json'));
files.push('research/ideas/bankroll-audit/new.json');
const index=[], weekly=[];
for(const file of new Set(files)){
  const data=JSON.parse(readFileSync(file));
  let count=0;
  function visit(value,path='',name='',tier=data.tier??data.evidence??'See source'){
    if(!value||typeof value!=='object')return;
    name=value.name??value.profile??name;
    tier=value.tier??tier;
    const weeks=value.weekly;
    // Require trades and cash P&L metadata. Forecast scores and yield fractions
    // also have weekly arrays but cannot be labeled as dollar account returns.
    if(Array.isArray(weeks)&&weeks.length&&weeks.every(Number.isFinite)&&
      Number.isFinite(value.trades??(value.wins+value.losses))&&
      Number.isFinite(value.mean??value.pnl??value.net)&&Number.isFinite(value.drawdown)){
      const average=weeks.reduce((a,b)=>a+b,0)/weeks.length;
      weekly.push([file,path,name,tier,weeks.length,value.trades??value.wins+value.losses,
        average.toFixed(4),value.drawdown,weeks.filter(x=>x<0).length,weeks.filter(x=>x>=6).length,
        typeof value.c1==='number'?value.c1:typeof value.stress==='number'?value.stress:'',value.pass??'']);
      count++;
    }
    for(const [key,child] of Object.entries(value))if(child&&typeof child==='object'&&key!=='weekly')visit(child,path+'/'+key,name,tier);
  }
  visit(data);
  index.push([file,count,Object.keys(data).slice(0,25).join(', ')]);
}
function tsv(name,header,rows){
  const clean=x=>String(x==null||x===''?'NA':x).replaceAll(/[\t\r\n]/g,' ');
  writeFileSync(new URL(name,import.meta.url),[header,...rows].map(r=>r.map(clean).join('\t')).join('\n')+'\n');
}
tsv('archive.tsv',['source','weekly_cash_rows','top_level_fields'],index);
tsv('weekly.tsv',['source','json_path','rule','source_tier','weeks','trades','mean_cash_per_week','drawdown_cash','loss_weeks','weeks_at_least_6','reported_extra_cost_cash_per_week','source_pass'],weekly);
console.log(index.length,'files',weekly.length,'weekly cash rows');
