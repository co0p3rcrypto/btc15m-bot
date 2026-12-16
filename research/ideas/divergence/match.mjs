// Step 1d: match finalized World outcomes to Polymarket outcomes. Writes data/matches.json. Prints every pair for review.
import * as L from './lib.mjs';import fs from 'fs';import {tokens} from '../../../world-diverge.mjs';
const M=JSON.parse(fs.readFileSync(L.DATA+'/markets.json'));const PE=JSON.parse(fs.readFileSync(L.DATA+'/polyevents.json'));
// Hand mappings for party / combo outcomes (World title -> Polymarket groupItemTitle), reviewed by eye.
const MANUAL={
 'WXUSCONTROL-26BOP':{'Democratic Senate & House':'Democrats Sweep','Democratic Senate, Republican House':'D Senate, R House','Republican Senate, Democratic House':'R Senate, D House','Republican Senate & House':'Republicans Sweep'},
 'WXUSCONTROL-26HOUSE':{Democrats:'Democratic Party',Republicans:'Republican Party'},'WXUSCONTROL-26SEN':{Democrats:'Democratic Party',Republicans:'Republican Party'},
 'WXMESENATE-26':{Democratic:'Troy Jackson (D)',Republican:'Susan Collins (R)'},'WXNCSENATE-26':{Democratic:'Roy Cooper (D)',Republican:'Michael Whatley (R)'},
 'WXTXSENATE-26':{Democratic:'James Talarico (D)',Republican:'Ken Paxton (R)'},
 'WXMLBCHAMP-26':{"A's":'Athletics','Chicago C':'Chicago Cubs','Chicago WS':'Chicago White Sox','Los Angeles A':'Los Angeles Angels','Los Angeles D':'Los Angeles Dodgers','New York M':'New York Mets','New York Y':'New York Yankees'},
 'WXMLSCHAMP-26':{DC:'D.C. United','Los Angeles G':'LA Galaxy','New York':'New York Red Bulls',Montreal:'CF Montréal','Salt Lake':'Real Salt Lake'},
 'WXFIFAWCW26-FINAL':{'Does Korea Republic win the World Cup 2026?':'South Korea',"Does Côte d'Ivoire win the World Cup 2026?":'Ivory Coast'}};
// Fury-Joshua excluded: Poly lists the fight as one two-sided market, and the World event opened only ~10 days out.
const EXCLUDE=new Set(['WXBOXING-26FURJOS']);
const name=m=>{const t=m.rulesPrimary?.tokens||{};return String(t.participant?.value||t.team?.value||m.title).replace(/\((D|R|I)\)/g,'').trim();};
const pname=pm=>String(pm.groupItemTitle||pm.question||'').replace(/\((D|R|I)\)/g,'').trim();
const out=[];
for(const [w,pe] of Object.entries(PE)){
  if(EXCLUDE.has(w))continue;
  const ms=M[w].markets.filter(m=>m.status==='finalized'),pms=pe.markets;
  const PT=pms.map(pm=>tokens(pname(pm))),used=new Set();
  for(const m of ms){
    const nm=name(m),wt=tokens(nm);let j=-1,how='';
    const man=MANUAL[w]?.[m.title];
    if(man){j=pms.findIndex(pm=>(pm.groupItemTitle||pm.question)===man);how='manual';}
    if(j<0&&MANUAL[w]?.[m.title]===undefined){
      const eq=PT.map((p,i)=>p.length===wt.length&&p.every(x=>wt.includes(x))?i:-1).filter(i=>i>=0);
      if(eq.length===1){j=eq[0];how='exact';}
      else{const sub=PT.map((p,i)=>wt.length&&wt.every(x=>p.includes(x))?i:-1).filter(i=>i>=0);
        const exactOthers=ms.filter(o=>o!==m&&tokens(name(o)).every(x=>wt.includes(x))).length;
        if(sub.length===1&&!exactOthers){j=sub[0];how='subset';}
        else{const last=wt.at(-1),cw=ms.filter(o=>tokens(name(o)).at(-1)===last).length,cp=PT.map((p,i)=>p.at(-1)===last?i:-1).filter(i=>i>=0);
          if(last&&last.length>3&&cw===1&&cp.length===1){j=cp[0];how='lastname';}}}
    }
    if(j>=0&&used.has(j)){console.log('DUP',w,nm);j=-1;}
    if(j>=0)used.add(j);
    const pm=j>=0?pms[j]:null;
    let pres=null;if(pm){const op=JSON.parse(pm.outcomePrices||'[]').map(Number);pres=op[0]===1?'yes':op[1]===1?'no':'?';}
    out.push({event:w,series:M[w].series,ticker:m.ticker,wname:nm,result:m.result,openTime:m.openTime,closedAt:m.closedAt||m.closeTime,
      how,polySlug:pe.slug,polyTitle:pm?pname(pm):null,polyQuestion:pm?.question||null,yesToken:pm?JSON.parse(pm.clobTokenIds||'[]')[0]:null,
      polyResult:pres,polyClosed:pm?.closed??null,polyVolume:pm?Number(pm.volume)||0:null,polyClosedTime:pm?.closedTime||null,polyUma:pm?.umaResolutionStatus||null,
      worldRule:(m.rulesPrimary?.template||'').replace(/\{(\w+)\}/g,(_,k)=>m.rulesPrimary?.tokens?.[k]?.value??k).slice(0,400),polyRule:String(pm?.description||'').slice(0,400)});
  }
}
fs.writeFileSync(L.DATA+'/matches.json',JSON.stringify(out,null,1));
const by={};for(const r of out){const b=by[r.event]??={n:0,m:0};b.n++;if(r.polyTitle)b.m++;}
for(const [e,b] of Object.entries(by))console.log(e.padEnd(22),b.m+'/'+b.n);
for(const r of out)if(r.how&&r.how!=='exact')console.log(r.how.padEnd(8),r.event.padEnd(20),JSON.stringify(r.wname),'=>',JSON.stringify(r.polyTitle),r.result,r.polyResult);
console.log('unmatched:',out.filter(r=>!r.polyTitle).map(r=>r.event.split('-')[0]+':'+r.wname).join(', '));
console.log('total',out.length,'matched',out.filter(r=>r.polyTitle).length);
