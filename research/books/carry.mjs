// A sizing diagnostic, never an order. Rates use their actual publication time.
// Current tier-0 fee assumptions, not a reconstruction of a particular user's tier.
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const H=3600000, W=168*H;
const feeS=0.00070,feeP=0.00045,slip=0.00010;
const sum=xs=>xs.reduce((a,b)=>a+b,0);

export function alignFunding({start,end,spotBars,perpBars,funding}) {
  if(start%H||end%H||!(end>start)) throw Error('Expected whole-hour boundaries');
  const candles=xs=>new Map(xs.map(([s,c,high,low])=>{
    if(!Number.isSafeInteger(s)||s%H||!(low>0&&c>=low&&c<=high&&Number.isFinite(high))) throw Error('Invalid candle');
    return [s+H,{c,high,low}];
  }));
  const S=candles(spotBars),P=candles(perpBars);
  const R=new Map();
  for(const f of funding){
    const t=Math.floor(f.time/H)*H;
    if(R.has(t)||!Number.isSafeInteger(f.time)||f.coin!=='BTC'||f.time-t>=60000||
      !Number.isFinite(parseFloat(f.fundingRate))||!Number.isFinite(parseFloat(f.premium))) throw Error('Duplicate or invalid print');
    R.set(t,f);
  }
  if(S.size!==spotBars.length||P.size!==perpBars.length)throw Error('Duplicate candles');
  const rows=[];
  for(let t=start;t<=end;t+=H){
    const s=S.get(t),p=P.get(t),r=R.get(t);
    if(!s||!p||!r)throw Error('Missing hour '+new Date(t).toISOString());
    rows.push({t,spot:s.c,perp:p.c,high:p.high,rate:Number(r.fundingRate),print:r.time});
  }
  return rows;
}

// A short receives positive funding. Rate at entry is excluded. Final rate included.
// Use closes of bars ending just before each print as marks on both legs.
export function hold(rows) {
  if(rows.length<2) throw Error('No funding interval');
  const a=rows[0], b=rows.at(-1), q=1/a.spot;
  const fees=x=>q*(x.spot*feeS+x.perp*feeP), slipCost=x=>q*(x.spot+x.perp)*slip;
  const fee=fees(a)+fees(b),slippage=slipCost(a)+slipCost(b);
  let flow=0, basis=0, peak=0, dd=0, worstMargin=1, since=0;
  const weekly=[];
  for(let j=1;j<rows.length;j++){
    const x=rows[j];
    if(x.t!==a.t+j*H)throw Error('Gap in funding path');
    worstMargin=Math.min(worstMargin,1+flow+q*(a.perp-x.high)-q*a.perp*(feeP+slip));
    flow+=q*x.spot*x.rate;
    basis=q*((x.spot-a.spot)-(x.perp-a.perp));
    const net=flow+basis-fees(a)-slipCost(a)-(j===rows.length-1 ? fees(b)+slipCost(b) : 0);
    peak=Math.max(peak,net);
    dd=Math.max(dd,peak-net);
    if(j%168===0||j===rows.length-1){ weekly.push(net-since); since=net; }
  }
  const net=flow+basis-fee-slippage;
  return {funding:flow,basis,fee,slippage,net,weeklyMean:net/weekly.length,weekly,
    losingWeeks:weekly.filter(x=>x<0).length,worstWeek:Math.min(...weekly),drawdownHourly:dd,
    minShortEquityBeforeMaintenance:worstMargin};
}

export function carryReport(raw) {
  const a=alignFunding(raw), rates=a.slice(1).map(x=>x.rate);
  if(raw.end-raw.start!==26*W)throw Error('Need 26 complete weeks');
  const weekly=Array.from({length:26},(_,i)=>hold(a.slice(i*168,(i+1)*168+1)));
  const continuous=hold(a);
  const sumKey=k=>sum(weekly.map(x=>x[k]));
  const maximumRate=sum(rates.map(Math.abs));
  return {evidence:'published_hourly_rates_and_candle_proxy',start:raw.start,end:raw.end,hours:rates.length,
    assumptions:{spotPair:raw.spot,spotFee:feeS,perpFee:feeP,slip,spotUsd:1,marginUsd:1,minOrderUsd:10,
      oracleProxy:'UBTC/USDC close before print',executable:false},
    positiveHours:rates.filter(x=>x>0).length,negativeHours:rates.filter(x=>x<0).length,
    flatNotionalRateSum:sum(rates),continuous,
    reopenWeekly:{net:sumKey('net'),weeklyMean:sumKey('net')/26,losingWeeks:weekly.filter(x=>x.net<0).length,
      funding:sumKey('funding'),fee:sumKey('fee'),slippage:sumKey('slippage'),basis:sumKey('basis'),weekly:weekly.map(x=>x.net)},
    fixedNotionalIllustration:{account:23.50,maxMatchedNotional:11.75,weeklyGross:11.75*sum(rates)/26,
      perfectSignGrossWeeklyBound:11.75*maximumRate/26,
      note:'Constant USD exposure, matched 1:1 with cash collateral, no fees. Absolute rates assume perfect foresight and costless switching. Funding only.'}};
}

if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const report=carryReport(JSON.parse(readFileSync('research/data/hl-btc.json')));
  writeFileSync('research/books/carry.json',JSON.stringify(report,null,2)+'\n');
  const {weekly,...hold}=report.continuous;
  const {weekly:separate,...reopen}=report.reopenWeekly;
  console.log({...report,continuous:hold,reopenWeekly:reopen});
}
