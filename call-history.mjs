import archive from './scanner-history.json' with {type:'json'};
import results from './world-legacy-results.json' with {type:'json'};

export function callHistory(journal,live,now=Date.now()){
  const recorded=new Map();
  for(const r of journal){
    const outcome=results[r.winId],elapsed=r.armMs-r.winId*900000;
    if(r.source!=='bot'||r.grade!=='A'||!(elapsed>=0&&elapsed<=600000)||
       !(r.entryShareCents>0&&r.entryShareCents<=70)||!['yes','no'].includes(outcome)||
       !['LONG','SHORT'].includes(r.predictedDir))continue;
    const side=r.predictedDir==='LONG'?'yes':'no';
    recorded.set(r.winId,[r.armMs/1000,side,r.entryShareCents,side===outcome?'Win':'Loss','Legacy']);
  }
  const scalpCalls=[];
  for(const r of live){
    if(r.entry)scalpCalls.push([r.entry/1000,r.side,r.cost*100,r.hit?'Target hit':now<(r.t+900)*1000?'Pending':'Miss','Scanner']);
    recorded.set(r.t/900,[r.at/1000,r.side,r.worst*100,!r.result?'Pending':r.side===r.result?'Win':'Loss','Scanner']);
  }
  return {...archive,scalpCalls,recorded:[...recorded.values()].sort((a,b)=>b[0]-a[0])};
}
