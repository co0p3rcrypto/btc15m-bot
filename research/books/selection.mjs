// A single chronological screen across the research families.
import {START,SPLIT,END,score,replay,screen,originalPass,qualifies} from './ledger.mjs';
import {saleOutcome} from './exits.mjs';

export function append(map,signals,t,label){
  for(const [key,order] of Object.entries(signals)){
    const rows=map[key]??=[];
    if(order)rows.push({t,...order,up:label.up,settled:label.settled});
  }
}
function scenario(name){
  if(name.startsWith('repricing-')&&!name.endsWith('-hold'))return {sale:saleOutcome};
  return name==='reselected'||name==='frozen'?{limit:1.25}:{sideGuard:name==='linked'};
}
export function select(rows,{all=false,control=false,stale=null,start=START,split=SPLIT}={}){
  const designs=Object.entries(rows).map(([name,x])=>({name,design:score(x,start,split,scenario(name))}));
  const eligible=designs.filter(x=>screen(x.design)).sort((a,b)=>b.design.stress.t-a.design.stress.t);
  const advance=all?designs:eligible.slice(0,3);
  const later=advance.map(({name,design})=>{
    const test=score(rows[name],split,END,scenario(name));
    const slowerFeed=stale?replay(stale[name],split,END,scenario(name)):undefined;
    return {name,test,slowerFeed,statisticalPass:!control&&screen(design)&&originalPass(test),
      paperCandidate:!control&&screen(design)&&qualifies(test)&&(!slowerFeed||slowerFeed.mean>0)};
  });
  return {designs,eligible:control?[]:eligible.map(x=>x.name),later};
}
