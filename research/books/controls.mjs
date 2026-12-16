import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {mrRows} from '../gradeA-mr.mjs';
import {account} from '../../p61.mjs';
import {intent, worst, START, SPLIT, END} from './ledger.mjs';
import {gaussian, sd} from './signals.mjs';
import {readData} from './archive.mjs';

export function loadControls(){
  const signals=readData('um/world-signal.json');
  const triggers=Object.entries(signals).map(([name,items])=>[name,new Map(items)]);
  const closes=new Map();
  for(const path of ['research/data/coinbase-summer.json.gz','../Spotter-T3/research/audit/data/coinbase-btcusd-1m.json.gz']){
    const raw=JSON.parse(gunzipSync(readFileSync(path))).rows;
    for(const [open,,,,close] of raw)closes.set(open+60,close);
  }
  const frozen=new Map(),grade=new Map(),chart=[];
  for(const [period,a,b] of [['oos',START,SPLIT],['is',SPLIT,END]]){
    const data=readData('gradeA-'+period+'.json');
    if(data.start!==a)throw Error('Unexpected Grade A span');
    for(const c of data.calls){
      if(!grade.has(c.t))grade.set(c.t,[]);
      grade.get(c.t).push({dir:c.dir,spot:c.spot,spot60:c.spot60,minute:c.minute});
    }
    const r=account(mrRows(data.calls),a*1000,b*1000,Infinity,1.25,(x,gain)=>{
      const t=x.win/1000;
      frozen.set(t,{s:(x.at-x.win)/1000-1,side:x.side==='UP'?'yes':'no',price:x.price,gain});
    });
    chart.push({start:a,trades:r.trades,wins:r.wins,mean:r.pnl/13,weekly:r.weekly,drawdown:r.drawdown,counts:r.counts});
  }
  return {triggers,closes,grade,frozen,chart};
}

export function linkedMomentum(book,t,strike,closes){
  if(!(strike>0))return null;
  for(let minute=3;minute<=9;minute++){
    const at=t+minute*60,s=minute*60+5;
    const p=closes.get(at), earlier=closes.get(at-180);
    const move=Math.log(p/strike),d=Math.sign(move);
    if(!(Math.abs(move)>=.0012&&d*(p-earlier)>0))continue;
    const vol=Math.max(.00035,sd(Array.from({length:60},(_,i)=>Math.log(closes.get(at-i*60)/closes.get(at-(i+1)*60)))));
    if(!(vol>0))continue;
    const probability=Math.min(.999,gaussian(Math.abs(move)/(vol*Math.sqrt((900-s-1)/60))));
    const side=d>0?'yes':'no',quote=book[s]?.[side];
    if(!quote||quote.ask<.20||quote.ask-quote.bid>.05||probability<1.01*worst(quote.ask)+.03)continue;
    const r=intent(book,s,side);
    if(r)return r;
  }
  return null;
}

export function reselected(book,calls=[]){
  for(const c of calls){
    const s=c.minute*60+7,d=c.dir==='LONG'?1:-1;
    if(!(c.spot60>0&&d*(c.spot-c.spot60)>0&&d*(book[s]?.mid-book[s-60]?.mid)>0))continue;
    const r=intent(book,s,d>0?'no':'yes');
    if(r)return r;
  }
  return null;
}

export function controlSignals(book,t,strike,controls){
  const post={linked:linkedMomentum(book,t,strike,controls.closes)};
  for(const [name,triggers] of controls.triggers){
    let r=null;
    for(const s of [0,300]){
      const d=triggers.get(t+s);
      if(d)r=intent(book,s+5,d>0?'yes':'no');
      if(r)break;
    }
    post[name]=r;
  }
  const ref=controls.frozen.get(t);
  const grade={reselected:reselected(book,controls.grade.get(t)),frozen:ref?intent(book,ref.s,ref.side):null};
  return {post,grade};
}
