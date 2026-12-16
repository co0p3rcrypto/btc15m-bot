// Live snapshot, read-only: structural consistency between World NHL conference-champion and champion markets,
// plus sum of YES asks / NO asks in mutually exclusive futures. Run from repo root.
import {writeFileSync} from 'node:fs';
const W='https://markets-api-proxy.world-xyz.workers.dev/api/v1/',headers={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const get=async u=>{await sleep(400);const r=await fetch(W+u,{headers});return r.ok?r.json():null;};
const cost=a=>(a+.005)/.97+.01;
const out={ts:Date.now()/1000,series:{}};
for(const s of ['WXNHLCONF','WXNHLCHAMP','WXNBACHAMP','WXNFLCHAMP','WXMLBCHAMP','WXEPLCHAMP','WXLIGCHAMP','WXBUNDESLIGACHAMP','WXSERIEACHAMP','WXLIGUE1CHAMP','WXMLSCHAMP','WXATP','WXWTA']){
  const ev=(await get('events?seriesTicker='+s+'&limit=200'))?.events??[];
  for(const e of ev){
    const ms=(await get('markets?eventTicker='+e.ticker+'&limit=100'))?.markets??[];
    const act=ms.filter(m=>m.status==='active');
    for(const m of act)for(const k of ["yesAsk","noAsk","yesBid","noBid"])m[k]=m[k]==null?null:Number(m[k]);const ys=act.map(m=>m.yesAsk).filter(x=>x>0),ns=act.map(m=>m.noAsk).filter(x=>x>0);
    out.series[e.ticker]={title:e.title,me:e.mutuallyExclusive,n:ms.length,active:act.length,sumYesAsk:ys.reduce((a,b)=>a+b,0),nYes:ys.length,
      markets:act.map(m=>({t:m.title,yesAsk:m.yesAsk,noAsk:m.noAsk,yesBid:m.yesBid,noBid:m.noBid}))};
    console.log(e.ticker,e.title,'ME',e.mutuallyExclusive,'active',act.length,'sum YES ask',out.series[e.ticker].sumYesAsk.toFixed(3),'(n',ys.length,')');
  }
}
// Conference ⊂ champion: P(champ) <= P(conf). Arb = buy YES conf + buy NO champ for the same team, pays >= 1 always.
const conf=Object.entries(out.series).filter(([k])=>k.startsWith('WXNHLCONF')).flatMap(([,v])=>v.markets);
const champ=Object.values(out.series).find(v=>v.title&&/NHL/i.test(v.title)&&!/Conference/i.test(v.title));
const rows=[];
for(const c of conf){const h=champ?.markets.find(m=>m.t===c.t);if(!h||!(c.yesAsk>0)||!(h.noAsk>0))continue;
  rows.push({team:c.t,confYesAsk:c.yesAsk,champNoAsk:h.noAsk,rawSum:c.yesAsk+h.noAsk,allInCost:cost(c.yesAsk)+cost(h.noAsk),confYesBid:c.yesBid,champYesBid:h.yesBid});}
rows.sort((a,b)=>a.rawSum-b.rawSum);
console.table(rows.slice(0,10));
console.log('violations where champ YES bid > conf YES ask:',rows.filter(r=>r.champYesBid>r.confYesAsk).length,'of',rows.length);
out.nhlConfVsChamp=rows;
writeFileSync('research/data/sports2/structural-snapshot.json',JSON.stringify(out,null,1));
