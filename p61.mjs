// Chart and World book proxies only. No DFlow inputs, signing or execution.
import {variants,filters,dailyLimit,usesLag} from './p62.mjs';
import {create63} from './p63.mjs';
import {create64} from './p64.mjs';
import {finalSide} from './world-shadow.mjs';
const W=604800000,D=86400000;
export const names=['Momentum','Mean reversion','Order flow','Market lag','Combined'];
export function rules({move,change,flow,confirm}){
  const trend=Number.isFinite(move)&&move>0;
  const valid=Number.isFinite(change);
  return {
    Momentum:trend,
    'Mean reversion':trend&&valid&&change>0,
    'Order flow':Number.isFinite(flow)&&flow>0,
    'Market lag':trend&&valid&&change<=0,
    Combined:trend&&valid&&change<=0&&confirm===true&&Number.isFinite(flow)&&flow>0
  };
}
export function priceReason(name,price,p,cap=70){
  if(!Number.isFinite(price)||price<=0||price>Math.min(70,cap)/100)return 'price cap';
  if(['Market lag','Combined','5B lag3','Spotter edge','5A edge'].includes(name)&&
      (!Number.isFinite(p)||p-price<.03-1e-12))return 'edge below 3 pp';
  return 'eligible';
}

// Integer micro-CASH. Labels release reservations only at first observed finality.
export function account(rows,start,end,asOf,limit=5,onSettle=null,{policy='Standard',unlimited=false}={}){
  if(policy==='Half limit')limit=Math.min(limit,2.5);
  let pauseUntil=0,streak=0,anchor=23500000;
  const blocks={funding:0,daily:0,pause:0};
  const n=Math.max(1,Math.ceil((end-start)/W)),weekly=Array(n).fill(0),counts=weekly.slice(),weeklyWins=weekly.slice();
  const open=[],loss=new Map(),used=new Set(),statuses=new Map();
  let best=0,low=23500000,cash=23500000,peak=cash,dd=0,wins=0,trades=0,blocked=0;
  const stake=1010000;
  function settle(t){
    while(open.length&&open[0].at<=t){
      const {r,i,at}=open.shift(),day=Math.floor(at/D),win=r.side===r.label.side;
      const profit=(win?Math.floor(1000000/r.price):0)-stake;
      if(profit<0)loss.set(day,(loss.get(day)||0)-profit);
      if(onSettle)onSettle(r,profit/1e6);
      weekly[i]+=profit;counts[i]++;cash+=profit;peak=Math.max(peak,cash);dd=Math.max(dd,peak-cash);
      streak=win?0:streak+1;
      anchor=Math.max(anchor,cash);
      if(policy==='Loss cooldown'&&streak>=2){pauseUntil=at+3600000;streak=0;}
      if(policy==='Drawdown pause'&&anchor-cash>=4000000){pauseUntil=at+D;anchor=cash;}
      best=Math.max(best,profit);low=Math.min(low,cash);trades++;if(win){wins++;weeklyWins[i]++;}
    }
  }
  for(const r of rows.toSorted((a,b)=>a.at-b.at)){
    if(r.at<start||r.at>=end||r.at>asOf||r.reason!=='eligible'||!['UP','DOWN'].includes(r.side)||
       !(r.price>0&&r.price<=.70)||r.at<r.win||r.at>r.win+600000)continue;
    settle(r.at);
    if(used.has(r.win)){statuses.set(r,'window used');continue;}
    used.add(r.win);
    const reserved=(open.length+1)*stake;
    const block=r.at<pauseUntil?'pause':!unlimited&&cash<reserved?'funding':
      (loss.get(Math.floor(r.at/D))||0)+reserved>Math.min(5,limit)*1e6?'daily':null;
    if(block){blocks[block]++;blocked++;statuses.set(r,block+' blocked');continue;}
    statuses.set(r,'paper entry');
    const l=r.label,known=l?.finalized===true&&['UP','DOWN'].includes(l.side)&&Number.isSafeInteger(l.settledAt)&&l.settledAt>=r.win+900000;
    open.push({at:known?l.settledAt:Infinity,r,i:Math.floor((r.at-start)/W)});
    open.sort((a,b)=>a.at-b.at);
  }
  settle(asOf);
  const pnl=(cash-23500000)/1e6;
  return {blocks,weeklyWins,losses:trades-wins,best:best/1e6,low:low/1e6,trades,wins,blocked,pending:open.length,available:(cash-open.length*stake)/1e6,pnl,
    weekly:weekly.map(x=>x/1e6),counts,drawdown:dd/1e6,ev:trades?pnl/trades:null,
    recent:rows.slice(-4).reverse().map(r=>({at:r.at,side:r.side,status:statuses.get(r)||r.reason,
      outcome:r.label?.settledAt<=asOf?r.label.side:null}))};
}

export function createLab(db,clock,limit,cap,minMinutes){
  db.exec(`CREATE TABLE IF NOT EXISTS lab61(id INTEGER PRIMARY KEY,win INTEGER,ticker TEXT,name TEXT,data TEXT);
    CREATE INDEX IF NOT EXISTS lab61_win ON lab61(win);
    CREATE TABLE IF NOT EXISTS final61(ticker TEXT PRIMARY KEY,label TEXT);
    CREATE TABLE IF NOT EXISTS start61(t INTEGER PRIMARY KEY);`);
  if(!db.prepare('SELECT t FROM start61').get())db.prepare('INSERT INTO start61 VALUES(?)').run(Math.ceil(clock()/900000)*900000);
  const start=db.prepare('SELECT t FROM start61').get().t;
  db.exec('CREATE TABLE IF NOT EXISTS start62(t INTEGER PRIMARY KEY)');
  if(!db.prepare('SELECT t FROM start62').get())db.prepare('INSERT INTO start62 VALUES(?)').run(Math.ceil(clock()/900000)*900000);
  const start62=db.prepare('SELECT t FROM start62').get().t;
  const independent=create63(db,clock,cap,minMinutes);
  const selective=create64(db,clock,cap,minMinutes);
  const held=new Map();
  let last=0;
  function observe(t,ticks,books,model){
    independent.observe(t,ticks,books);
    selective.observe(t,ticks,books);
    const win=t-t%900000,b=books.at(-1),x=ticks.at(-1);
    if(win<start||t-win>900000-Math.max(5,minMinutes)*60000||t<=last)return;
    last=t;
    const old=books.findLast(v=>v.at<=t-60000),y=ticks.findLast(v=>v.at<=t-60000);
    const fresh=(v,at)=>v&&v.at<=at&&at-v.at<=5000&&v.at>=win&&
      [v.cbAt,v.krAt].every(z=>Number.isSafeInteger(z)&&z<=v.at&&at-z<=5000)&&
      v.cb>0&&v.kr>0&&Math.abs(v.cb/v.kr-1)<.01;
    if(!fresh(x,t)||!fresh(y,t-60000)||!b||!old||old.at<win||t-b.at>15000||b.at>t||t-old.at>75000||
       b.close!==win+900000||old.strike!==b.strike||JSON.stringify(b.identity)!==JSON.stringify(old.identity)){
      held.clear();return;
    }
    const a=model(b.strike,t);
    if(a?.grade!=='A'||!a.gateArmed||!['LONG','SHORT'].includes(a.direction)||!Number.isFinite(a.modelUpProb)){
      held.clear();return;
    }
    const sign=a.direction==='LONG'?1:-1,book=sign>0?b.yes:b.no,prior=sign>0?old.yes:old.no;
    const f={move:sign*((x.cb-y.cb)+(x.kr-y.kr))/2,change:((book.bid+book.ask)-(prior.bid+prior.ask))/2,
      flow:a.wsCvd?.n>=25&&a.wsCvd.spanMs>=60000?sign*a.wsCvd.cvd1m:null,
      confirm:[x.cb-y.cb,x.kr-y.kr,x.cb-b.strike,x.kr-b.strike].every(d=>sign*d>0)};
    const z=ticks.findLast(v=>v.at<=t-120000);
    const fadeBook=sign>0?b.no:b.yes;
    const inputs={...f,priorMove:fresh(z,t-120000)?sign*((y.cb-z.cb)+(y.kr-z.kr))/2:null,
      regime:a.regime,mid:(book.bid+book.ask)/2,prob:sign>0?a.modelUpProb/100:1-a.modelUpProb/100,
      fadePrice:(fadeBook.ask+.005)/.97};
    const extra=win>=start62?filters(inputs):{};
    for(const [name,active] of Object.entries({...rules(f),...extra})){
      if(!active){held.delete(name);continue;}
      const lagLeg=usesLag(name)&&f.change<=0;
      const fade=name==='Mean reversion'||(variants.includes(name)&&!lagLeg);
      const up=(sign>0)!==fade,side=up?'UP':'DOWN';
      const q=up?b.yes:b.no,price=(q.ask+.005)/.97,p=up?a.modelUpProb/100:1-a.modelUpProb/100;
      const reason=priceReason(lagLeg?'Market lag':name,price,p,cap);
      let h=held.get(name);
      if(!h||h.win!==win||h.side!==side||h.lagLeg!==lagLeg||t-h.last>2000){
        h={win,side,lagLeg,since:t,last:t};held.set(name,h);
      }
      h.last=t;
      if(t-h.since<8000||h.reason===reason)continue;
      const r={tier:'world_book_proxy',win,at:t,side,price,p,reason,identity:b.identity,bookAt:b.at,
        strike:b.strike,bid:q.bid,ask:q.ask,heldSince:h.since,...inputs};
      db.prepare('INSERT INTO lab61(win,ticker,name,data) VALUES(?,?,?,?)').run(win,b.ticker,name,JSON.stringify(r));
      h.reason=reason;
    }
  }
  const unlabeled=()=>db.prepare(`SELECT DISTINCT ticker FROM lab61 LEFT JOIN final61 USING(ticker)
    WHERE label IS NULL AND win+900000<=? ORDER BY win LIMIT 12`).all(clock()).map(r=>r.ticker);
  function finalize(raw){
    const rows=db.prepare('SELECT win,data FROM lab61 WHERE ticker=? AND win+900000<=?').all(raw.ticker,clock());
    if(!rows.length)return;
    let side;
    for(const r of rows)side=finalSide(raw,r.win/900000,JSON.parse(r.data).identity);
    if(side)db.prepare('INSERT OR IGNORE INTO final61 VALUES(?,?)').run(raw.ticker,JSON.stringify({side,settledAt:clock(),finalized:true}));
  }
  function report(){
    const t=clock();
    const groups=Object.groupBy(db.prepare('SELECT name,data,label FROM lab61 LEFT JOIN final61 USING(ticker) ORDER BY id').all(),r=>r.name);
    const summaries=(list,from)=>list.map(name=>{
      const rows=(groups[name]||[]).map(r=>({...JSON.parse(r.data),label:JSON.parse(r.label)}));
      return {name,signals:rows.length,...account(rows,from,t+1,t,Math.min(limit,dailyLimit(name)))};
    });
    return {start,independent:independent.report(groups,account,limit),selective:selective.report(groups,account,limit),strategies:summaries(names,start),study:{start:start62,strategies:summaries(variants,start62)}};
  }
  return {observe,finalize,unlabeled,report,health63:independent.health};
}
