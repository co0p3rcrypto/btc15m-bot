// Site summary of protocols 9–16 (historical displayed books). node research/books/summary.mjs
import {readFileSync,writeFileSync} from 'node:fs';
const J=f=>JSON.parse(readFileSync('research/books/'+f));
const r=J('results.json'),maturity=J('maturity.json'),consensus=J('consensus.json'),carry=J('carry.json'),floor=J('floor-events.json');
const money=x=>(x<0?'−$':'$')+Math.abs(x).toFixed(2);
const fam=(name,sel,fixed=false)=>{
  const best=[...sel.designs].sort((a,b)=>b.design.stress.mean-a.design.stress.mean)[0];
  const later=fixed?[]:sel.later;
  return {name,variants:sel.designs.length,
    best:best?`${best.name}: ${money(best.design.base.mean)} (${money(best.design.stress.mean)}), ${best.design.base.trades} trades`:'—',
    finalists:later.length?later.map(l=>`${l.name} later ${money(l.test.base.mean)}/wk, t ${l.test.stress.t.toFixed(2)}`).join('; '):'none',
    result:sel.later.some(l=>l.paperCandidate)?'Candidate':'Fail'};
};
const families=[
  fam('9 · Book signals: funding rank, depth, outside fair value, recovery, stalls',r.protocol9),
  fam('10 · On-chain flow: large prints, crowd, absorption, repeat buyers',r.protocol10),
  fam('11 · Reddit pullback and GitHub momentum on World',r.protocol11,true),
  fam('12 · Polymarket (same Chainlink settlement) as a signal',consensus),
  fam('13 · Models of what World missed',r.protocol13),
  fam('14 · Short repricing with a sale before expiry',r.protocol14),
  fam('15 · Futures open interest, positioning, peer coins',r.protocol15),
  fam('16 · BTC 5m and 60m prices as a signal for 15m',maturity)];
const ctl=r.control.later,re=ctl.find(x=>x.name==='reselected'),fr=ctl.find(x=>x.name==='frozen');
const iso=t=>t?new Date(t*1000).toISOString().slice(0,10):'never';
const c=carry.continuous;
writeFileSync('backtestbooks.json',JSON.stringify({tier:'historical_displayed_book',prereg:'research/books/*.md',
  total:families.reduce((a,f)=>a+f.variants,0),finalists:[r.protocol9,r.protocol10,consensus,r.protocol13,r.protocol14,r.protocol15,maturity].reduce((a,s)=>a+s.later.length,0),
  families,
  control:`re-selected from the book each window ${money(re.test.base.mean)}/wk later (t ${re.test.stress.t.toFixed(2)}); the original chart-picked tickets repriced at real asks ${money(fr.test.base.mean)}/wk later (t ${fr.test.stress.t.toFixed(2)}, p ${fr.test.stress.signP.toFixed(3)}). Not significant`,
  floor:{events:floor.summary.hours,at5:floor.summary.at5,profit5:floor.summary.profit5,lastEvent:iso(floor.summary.lastAt5),sameClose:floor.sameClose,pairs:floor.pairs},
  carry:`Long BTC spot + short BTC perp on Hyperliquid, held 26 weeks: funding ${(c.funding*100).toFixed(1)}¢, fees and slippage ${((c.fee+c.slippage)*100).toFixed(1)}¢, net ${(c.net*100).toFixed(1)}¢ per $1 hedged (about ${(c.net*200).toFixed(0)}% a year), ${c.losingWeeks} losing weeks. Reopening weekly lost ${(Math.abs(carry.reopenWeekly.net)*100).toFixed(1)}¢. Hyperliquid's $10 minimum order is above this account's stake, and on $23.50 it would earn about ${money(carry.fixedNotionalIllustration.weeklyGross)} a week.`},null,1)+'\n');
console.log(JSON.parse(readFileSync('backtestbooks.json')).families.map(f=>f.name+' | '+f.best+' | '+f.finalists+' | '+f.result).join('\n'));
