import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createDivergence,matchOutcomes,legCost} from './world-diverge.mjs';
const file=()=>path.join(mkdtempSync(path.join(tmpdir(),'div-')),'d.sqlite');

test('outcome matching accepts accents and nicknames but rejects the false pairs seen live',()=>{
  assert.deepEqual(matchOutcomes(['Nicolas Maduro','Delcy Rodriguez'],['Delcy Rodríguez','Nicolás Maduro']),[1,0]);
  assert.deepEqual(matchOutcomes(['EDM Oilers','BUF Sabres','STL Blues'],['Edmonton Oilers','Buffalo Sabres','St. Louis Blues']),[0,1,2]);
  assert.deepEqual(matchOutcomes(['AC Milan','Napoli'],['Inter Milan','AC Milan','Napoli']),[1,2]);
  assert.deepEqual(matchOutcomes(['Paris FC'],['Paris Saint-Germain']),[-1]);
  assert.deepEqual(matchOutcomes(['AC Milan'],['Inter Milan']),[-1]);
  assert.deepEqual(matchOutcomes(['50+ bps increase','25 bps increase'],['25 bps increase','50+ bps increase']),[1,0]);
});

const world={
  'events?seriesTicker=WXVENLEADER&status=active&limit=50':{events:[{ticker:'WXVENLEADER-26YE',title:'Venezuela — Head of State',mutuallyExclusive:true}]},
  'events?seriesTicker=WXOSCARPIC&status=active&limit=50':{events:[{ticker:'WXOSCARPIC-27',title:'Academy Awards — Best Picture',mutuallyExclusive:true}]},
  'markets?eventTicker=WXVENLEADER-26YE&limit=100':{markets:[
    {ticker:'V-MAD',title:'Nicolas Maduro',status:'active',result:'',yesAsk:'0.956',noAsk:'0.051',closeTime:1,rulesPrimary:{template:'Resolves YES if {c} is head of state.',tokens:{c:{value:'Nicolas Maduro'}}}},
    {ticker:'V-DEL',title:'Delcy Rodriguez',status:'active',result:'',yesAsk:'0.044',noAsk:'0.97',closeTime:1},
    {ticker:'V-GON',title:'Edmundo Gonzalez',status:'active',result:'',yesAsk:'0.014',noAsk:null,closeTime:1}]},
  'markets?eventTicker=WXOSCARPIC-27&limit=100':{markets:[
    {ticker:'O-ODY',title:'The Odyssey',status:'active',result:'',yesAsk:'0.44',noAsk:'0.57'},
    {ticker:'O-DUNE',title:'Dune: Part Three',status:'active',result:'',yesAsk:'0.03',noAsk:'0.99'}]},
  'market/V-MAD':{result:'no'},'market/V-DEL':{result:'yes'}
};
const poly=q=>/venezuela/i.test(q)?{events:[{title:'Venezuela leader end of 2026?',slug:'ven',description:'Officially holds the office.',markets:[
    {groupItemTitle:'Nicolás Maduro',bestBid:'0.82',bestAsk:'0.83',volume:'5000000'},
    {groupItemTitle:'Delcy Rodríguez',bestBid:'0.161',bestAsk:'0.165',volume:'4000000'},
    {groupItemTitle:'Edmundo González',bestBid:'0.0',bestAsk:'0.001',outcomePrices:'["0.0005","0.9995"]',volume:'900000'}]}]}
  :{events:[{title:'Oscars 2027: Best Picture Nominees',markets:[ // a nominee market must never pair with the winner market
    {groupItemTitle:'The Odyssey',bestBid:'0.97',bestAsk:'0.98',volume:'50000'},{groupItemTitle:'Dune: Part Three',bestBid:'0.44',bestAsk:'0.46',volume:'50000'}]}]};

test('scan logs World outcomes cheaper than Polymarket after costs, skips nominee events, then records results',async()=>{
  let now=1e12;
  const d=createDivergence({file:file(),clock:()=>now,series:['WXVENLEADER','WXOSCARPIC'],getWorld:async p=>world[p]??null,getPoly:async q=>poly(q)});
  const s=await d.scan();
  assert.equal(s.events,2);assert.equal(s.matched,1);assert.equal(s.alerts,2);
  const r=d.report();const by=Object.fromEntries(r.live.map(x=>[x.ticker,x]));
  assert.equal(by['V-MAD'].side,'no');assert.ok(Math.abs(by['V-MAD'].edge-((1-.825)-legCost(.051)))<1e-9);
  assert.equal(by['V-DEL'].side,'yes');assert.ok(by['V-DEL'].edge>=.08);
  assert.ok(!by['O-ODY']&&!by['O-DUNE']);
  assert.match(by['V-MAD'].world_rule,/Nicolas Maduro is head of state/);
  // Seen again: the scan count rises and nothing is duplicated.
  assert.equal(by['V-MAD'].confirmed,false);
  now+=3600000;await d.scan();const again=d.report().live.find(x=>x.ticker==='V-MAD');assert.equal(again.scans,2);assert.equal(again.confirmed,true);
  // Later the markets close; the next scan records World's results.
  world['markets?eventTicker=WXVENLEADER-26YE&limit=100']={markets:[]};now+=7*3600000;await d.scan();
  const done=d.report();assert.equal(done.live.length,0);assert.equal(done.settled.n,2);assert.equal(done.settled.won,2);
  d.close();
});
