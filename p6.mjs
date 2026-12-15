// P6 v1. Shadow only. No wallet, trading ledger, or order callback.
import {createLab} from './p61.mjs';
import {DatabaseSync} from 'node:sqlite';
import {bookFrom,finalSide} from './world-shadow.mjs';
import {normalize} from './p5b-collector.mjs';
import {decide,WEEK} from './p5b-score.mjs';

const windowMs=900000, day=86400000;
const fresh=(at,t,age)=>Number.isSafeInteger(at)&&at<=t&&t-at<=age;
const positive=x=>Number.isFinite(x)&&x>0;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const mid=(b,side)=>{
  const {bid,ask}=side==='UP'?b.yes:b.no;
  return {at:b.at,value:(bid+ask)/2,bid,ask};
};

// Receive-time snapshots only. A late sample cannot be backdated into the reference.
export function candidate(t,ticks,books,model) {
  const start=Math.floor(t/windowMs)*windowMs;
  const skip=reason=>({reason});
  if(start+windowMs-t<300000)return skip('cutoff');
  const b=books.at(-1),old=books.findLast(x=>x.at<=t-60000);
  if(!b||b.close!==start+windowMs||!fresh(b.at,t,15000))return skip('book');
  if(!old||old.at<start||!fresh(old.at,t-60000,15000)||!same(old.identity,b.identity)||old.strike!==b.strike)return skip('book_history');
  const now=ticks.at(-1),past=ticks.findLast(x=>x.at<=t-60000);
  for(const [x,target] of [[now,t],[past,t-60000]]) {
    if(!x||x.at<start||!fresh(x.at,target,5000)||!fresh(x.cbAt,target,5000)||!fresh(x.krAt,target,5000)||
      x.cbAt>x.at||x.krAt>x.at||!positive(x.cb)||!positive(x.kr)||Math.abs(x.kr/x.cb-1)>=.01)return skip('exchange_history');
  }
  const a=model(b.strike,t);
  if(!a||a.grade!=='A'||a.gateArmed!==true||!['LONG','SHORT'].includes(a.direction)||
    !Number.isFinite(a.modelUpProb)||a.modelUpProb<0||a.modelUpProb>100||
    !positive(a.atr1m)||!Number.isFinite(a.feat?.ptbZ))return skip('model');
  const sign=a.direction==='LONG'?1:-1,side=sign===1?'UP':'DOWN';
  if([now.cb-past.cb,now.kr-past.kr,now.cb-b.strike,now.kr-b.strike].some(d=>sign*d<=0))return skip('exchange_disagreement');
  const flow=a.wsCvd;
  if(!flow||!(flow.n>=25&&flow.spanMs>=60000&&Number.isFinite(flow.cvd1m)&&flow.cvd1m*sign>0))return skip('order_flow');
  const worldMid=mid(b,side),worldMid60Ago=mid(old,side);
  if(worldMid.value>worldMid60Ago.value)return skip('repriced');
  const p=sign===1?a.modelUpProb/100:1-a.modelUpProb/100;
  if(worldMid.ask>.70||p-worldMid.ask<.03-1e-12)return skip('book_edge');
  const btc=x=>({at:x.at,value:(x.cb+x.kr)/2});
  return {tier:'executable_quote',version:'6.1',observedAt:t,windowStart:start,close:b.close,
    ticker:b.ticker,identity:b.identity,strike:b.strike,side,spotterProbability:p,
    btcNow:btc(now),btc60Ago:btc(past),worldMid,worldMid60Ago,now,past,
    regime:a.regime,z:a.feat.ptbZ,atr:a.atr1m,flow:flow.cvd1m};
}

// Separate paper accounts. Charge the assumed fee even on losses and reserve it
// with each pending stake. Order settlement by first observed finality.
export function paper(rows,start,asOf,fee=.01,limit=5) {
  const weeks=Math.max(1,Math.ceil((asOf-start)/WEEK));
  const weekly=Array(weeks).fill(0),counts=weekly.slice(),pending=[],loss=new Map(),used=new Set();
  let cash=23.5,peak=cash,dd=0,blocked=0,trades=0;
  const cost=1+fee;
  function settle(t){
    while(pending.length&&pending[0].at<=t){
      const {row,at,i}=pending.shift(),d=Math.floor(at/day);
      const win=row.side===row.label.side;
      const pnl=(win?row.quote.outAmount:0)-cost;
      loss.set(d,(loss.get(d)||0)+Math.max(0,-pnl));
      cash+=pnl;peak=Math.max(peak,cash);dd=Math.max(dd,peak-cash);
      weekly[i]+=pnl;counts[i]++;trades++;
    }
  }
  for(const row of rows.toSorted((a,b)=>a.observedAt-b.observedAt)){
    const t=row.observedAt;
    if(t<start||t>asOf||used.has(row.windowStart)||row.tier!=='executable_quote'||decide(row).decision!=='take')continue;
    settle(t);
    used.add(row.windowStart);
    const reserved=(pending.length+1)*cost;
    if(reserved>cash+1e-9||reserved+(loss.get(Math.floor(t/day))||0)>limit+1e-9){blocked++;continue;}
    const l=row.label;
    const known=l?.finalized===true&&['UP','DOWN'].includes(l.side)&&Number.isSafeInteger(l.settledAt)&&l.settledAt>=row.close;
    pending.push({row,at:known?l.settledAt:Infinity,i:Math.min(weeks-1,Math.floor((t-start)/WEEK))});
    pending.sort((a,b)=>a.at-b.at);
  }
  settle(asOf);
  return {cash,available:cash-pending.length*cost,remaining:limit-(loss.get(Math.floor(asOf/day))||0)-pending.length*cost,
    fee,trades,blocked,drawdown:dd,pending:pending.length,weekly,counts};
}

export function createP6({autoTrade,file,clock=Date.now,cash,model,quoteOnly,cap=70,minMinutes=5,limit=5}) {
  if(!positive(limit)||limit>5||autoTrade!==false||!file||!cash||!positive(cap)||!positive(minMinutes))throw Error('Dry-run settings required');
  const db=new DatabaseSync(file);
  db.exec(`CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,win INTEGER,started INTEGER,status TEXT,data TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS one_entry ON events(win) WHERE status='entry';
    CREATE TABLE IF NOT EXISTS coverage(win INTEGER PRIMARY KEY, samples INTEGER, missing INTEGER, last INTEGER);
    CREATE TABLE IF NOT EXISTS run(start INTEGER PRIMARY KEY);`);
  if(!db.prepare('SELECT start FROM run').get())db.prepare('INSERT INTO run VALUES(?)').run(clock());
  const start=db.prepare('SELECT start FROM run').get().start;
  const coverage=db.prepare(`INSERT INTO coverage VALUES(?,1,?,?) ON CONFLICT(win) DO UPDATE SET
    samples=samples+1,missing=missing+excluded.missing,last=excluded.last WHERE excluded.last>last`);
  const lab=createLab(db,clock,limit,cap,minMinutes);
  let labError=false;
  const ticks=[],books=[];
  let hold=null,busy=false,phase='warming',lastTick=null,checked=0;
  const entries=()=>db.prepare("SELECT data FROM events WHERE status='entry' ORDER BY id").all().map(r=>JSON.parse(r.data));
  function book(raw){
    const t=clock(),x=ticks.at(-1);
    if(!x||!fresh(x.cbAt,t,5000))throw Error('Missing spot');
    const b=bookFrom(raw,Math.floor(t/windowMs),cash,x.cb,t),prev=books.at(-1);
    if(prev?.close===b.close&&(!same(b.identity,prev.identity)||b.strike!==prev.strike))throw Error('Identity changed');
    books.push(b);
    while(books[0].at<t-90000)books.shift();
  }
  function evaluate(t,getModel=model){
    const row=candidate(t,ticks,books,getModel);
    if(row.reason||row.close-t<Math.max(5,minMinutes)*60000){
      hold=null;phase=row.reason||'cutoff';return null;
    }
    if(!hold||hold.side!==row.side||hold.win!==row.windowStart||!fresh(hold.last,t,2000))
      hold={side:row.side,win:row.windowStart,since:t,last:t};
    hold.last=t;
    if(t-hold.since<8000){phase='holding';return null;}
    return {...row,heldSince:hold.since};
  }
  async function tick(sample){
    const t=clock();
    lastTick=t;checked++;
    ticks.push({flow:sample.flow,cb:sample.cb,kr:sample.kr,cbAt:sample.cbAt,krAt:sample.krAt,at:t});
    while(ticks[0].at<t-130000)ticks.shift();
    const win=t-t%windowMs;
    // One heartbeat per distinct sampled second, including inactive periods.
    const missing=!fresh(sample.cbAt,t,5000)||!fresh(sample.krAt,t,5000)||
      !fresh(books.at(-1)?.at,t,15000)||books.at(-1)?.close!==win+windowMs;
    if(t-win<600000)coverage.run(win,Number(missing),Math.floor(t/1000));
    let analysis;
    const snapshot=(strike,time)=>analysis??=(model(strike,time)||false);
    try{lab.observe(t,ticks,books,snapshot);labError=false;}catch{labError=true;}
    if(db.prepare("SELECT 1 FROM events WHERE win=? AND status='entry'").get(win)){phase='window_used';return;}
    if(win<start){phase='waiting_for_full_window';return;}
    const row=evaluate(t,snapshot);
    if(!row||busy)return;
    const last=db.prepare('SELECT started FROM events ORDER BY id DESC LIMIT 1').get();
    if(last&&t-last.started<30000){phase='cooldown';return;}
    const account=paper(entries(),start,t,.01,limit);
    if(Math.min(account.available,account.remaining)<1.01-1e-9){phase='risk_block';return;}
    const request={inputMint:cash,outputMint:row.side==='UP'?row.identity.yesMint:row.identity.noMint,
      amountBaseUnits:1000000,quoteOnly:true};
    const id=db.prepare("INSERT INTO events(win,started,status,data) VALUES(?,?,'interrupted',?)").run(win,t,JSON.stringify(row)).lastInsertRowid;
    busy=true;phase='quoting';
    try{
      let raw;
      try{raw=await quoteOnly(request);}catch{raw={status:'error'};}
      const at=clock(),quote=normalize(raw,request,t,at),latest=evaluate(at);
      const valid=latest&&latest.heldSince===row.heldSince&&latest.side===row.side&&
        latest.windowStart===win&&same(latest.identity,row.identity)&&latest.strike===row.strike;
      const data={...(valid?latest:row),quote,trigger:row,receivedAt:at};
      const reason=quote.status!=='ok'?quote.status:!valid?'signal_changed':
        quote.worstCents>Math.min(cap,70)?'above_cap':decide(data).reasons[0]||
        (data.spotterProbability*quote.outAmount<=1.01?'cost':'entry');
      db.prepare('UPDATE events SET status=?,data=? WHERE id=?').run(reason,JSON.stringify(data),id);
      phase=reason;
      return reason;
    }finally{busy=false;}
  }
  function pending(){
    return db.prepare("SELECT id,data FROM events WHERE status='entry' AND json_extract(data,'$.label') IS NULL AND json_extract(data,'$.close')<=?").all(clock());
  }
  function finalize(raw){
    lab.finalize(raw);
    for(const r of pending()){
      const row=JSON.parse(r.data);
      if(row.ticker!==raw.ticker)continue;
      const side=finalSide(raw,row.windowStart/windowMs,row.identity);
      if(!side)return;
      row.label={side,finalized:true,settledAt:clock()};
      db.prepare('UPDATE events SET data=? WHERE id=?').run(JSON.stringify(row),r.id);
    }
  }
  function report(){
    const rows=entries(),at=clock();
    return {start,at,phase,checked,lastTick,lab:lab.report(),labError,account:paper(rows,Math.ceil(start/windowMs)*windowMs,at,.01,limit),
      coverage:db.prepare('SELECT win,samples,missing FROM coverage ORDER BY win DESC LIMIT 96').all(),
      counts:db.prepare('SELECT status,count(*) AS n FROM events GROUP BY status').all(),
      recent:db.prepare('SELECT started,status,data FROM events ORDER BY id DESC LIMIT 10').all().map(r=>({...r,data:JSON.parse(r.data)}))};
  }
  return {tick,book,report,finalize,entries,health64:()=>labError?'error':lab.health64(),observeAlt:(sym,t,ticks,books)=>lab.observeAlt(sym,t,ticks,books),unlabeled:()=>[...new Set([...pending().map(r=>JSON.parse(r.data).ticker),...lab.unlabeled()])],close:()=>db.close()};
}

// Retain the first affordable 5B checkpoint before testing lag, even when it fails.
export function controlRows(rows){
  const seen=new Set();
  return rows.toSorted((a,b)=>a.observedAt-b.observedAt).filter(row=>{
    if(row.tier!=='executable_quote'||seen.has(row.windowStart)||
       decide(row).reasons.some(r=>!['edge_below_3pp','lag_failed'].includes(r)))return false;
    seen.add(row.windowStart);
    return true;
  });
}
