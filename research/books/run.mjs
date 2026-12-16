// Offline only, fixed chronological screens. See PROTOCOL.md, FLOW.md and TREND.md.
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {START,SPLIT,END,WEEK,FAMILY_SLOTS,serialize} from './ledger.mjs';
import {quality,loadBook,readData,tape,outcomes,priceSeries} from './archive.mjs';
import {marketSignals,fundingRanks} from './signals.mjs';
import {loadControls,controlSignals} from './controls.mjs';
import {flowState} from './flow.mjs';
import {pairStudy} from './floors.mjs';
import {append,select} from './selection.mjs';
import {saleSignals,readPredictions} from './exits.mjs';
import {forecastSignals} from './forecast.mjs';
import {controlAudit,witness} from './review.mjs';
import {positioningTape,positioningSignals} from './positioning.mjs';
import {alignFunding} from './carry.mjs';

export function run(){
  const f=readData('hl-btc.json');
  alignFunding(f);
  const rank=fundingRanks(f.funding), px=priceSeries(),labels=outcomes(),controls=loadControls();
  const memory=flowState(),floor=pairStudy(),checks=[witness(),witness()];
  const markets={},post={},grade={},flows={},models={},forecasts=readData('forecast-rows.json');
  const positions={},stale={},position=positioningTape();
  const short={},predictions=readPredictions();
  const attribution=[controlAudit(),controlAudit()];
  const byWeek=Array.from({length:26},quality);
  for(let t=START;t<END;t+=900){
    const week=Math.floor((t-START)/WEEK);
    if((t-START)%WEEK===0)console.log('Reading week',week+1);
    const book=loadBook('WXBTC15M',t,0,600,byWeek[week]), swaps=tape('WXBTC15M',t);
    const label=labels.get(t);
    const decisions=marketSignals(book,t,px,rank);
    const ref=controlSignals(book,t,label.open,controls);
    const flow=memory.decide(book,t,swaps.rows);
    memory.schedule(flow.orders,label.up,label.settled);
    append(markets,decisions,t,label);
    append(positions,positioningSignals(book,position(t)),t,label);
    append(stale,positioningSignals(book,position(t),true),t,label);
    append(short,saleSignals(book,predictions(t)),t,label);
    append(models,forecastSignals(book,forecasts[t]),t,label);
    append(post,ref.post,t,label);
    append(grade,ref.grade,t,label);
    append(flows,flow.entries,t,label);
    floor.observe(t,book,label);
    attribution[Number(t>=SPLIT)].observe(controls.frozen.get(t),book,label.up);
    checks[Number(t>=SPLIT)].observe(swaps,book,controls.frozen.get(t));
  }
  const results={tier:'historical_displayed_book',familySlots:FAMILY_SLOTS,periods:[START,SPLIT,END],weekQuality:byWeek,
    attribution:attribution.map(c=>c.report()),trades:checks.map(c=>c.report()),floors:floor.report,originalControl:controls.chart,
    control:select(grade,{all:true,control:true}),protocol9:select(markets),protocol10:select(flows),protocol11:select(post,{all:true}),protocol13:select(models),protocol14:select(short),
    protocol15:select(positions,{stale})};
  for(const [i,r] of results.attribution.entries()){
    const stage=i?results.control.later.find(x=>x.name==='frozen').test:results.control.designs.find(x=>x.name==='frozen').design;
    if(stage.base.trades!==r.matched||Math.abs(stage.base.mean-r.bookFiveSecondsMatched)>1e-8)
      throw Error('Frozen-ticket attribution differs from the account ledger');
  }
  writeFileSync('research/books/results.json',serialize(results));
  for(const id of ['control','protocol9','protocol10','protocol11','protocol13','protocol14','protocol15']){
    const {designs,eligible,later}=results[id];
    console.log(id,'rules',designs.length,'design finalists',eligible.slice(0,3));
    for(const {name,test,paperCandidate} of later)console.log(name,test.base.trades,test.base.mean,test.stress.t,paperCandidate);
  }
  console.log('Floors',results.floors);
  return results;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)run();
