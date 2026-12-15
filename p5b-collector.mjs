// Proposal 5B two-sided quote-only collector (promoted from research/p5b/collector.mjs).
import {DatabaseSync} from 'node:sqlite';
import {bookFrom, finalSide} from './world-shadow.mjs';

const time = x => Number.isSafeInteger(x) && x >= 0;
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const sides = ['UP','DOWN'];
const validSignal = s => sides.includes(s?.side) && s.eligible === true &&
  typeof s.regime === 'string' && s.profile === 'turbo' &&
  Number.isFinite(s.upProbability) && s.upProbability >= 0 && s.upProbability <= 1 &&
  time(s.holdMs) && s.holdMs>=8000;
function point(history,target,age) {
  return history.findLast(p=>p.receivedAt<=target && p.at<=target && target-p.at<=age);
}

export function normalize(q,request,started,received) {
  if (['no_route','rejected','error','stale'].includes(q?.status))
    return {status:q.status,reason:q.status};
  if (!q || q.transaction || q.input!==request.inputMint || q.output!==request.outputMint ||
      q.debit!==1000000 || !time(q.deadline) || !time(q.decimals) || q.decimals>12 ||
      ![q.minimum,q.quoted].every(x=>typeof x==='string' && /^[1-9]\d{0,19}$/.test(x)) ||
      BigInt(q.minimum)>BigInt(q.quoted)) return {status:'rejected',reason:'invalid_response'};
  const price = units => Number((1000000n*10n**BigInt(q.decimals)+BigInt(units)-1n)/BigInt(units))/10000;
  const worstCents=price(q.minimum);
  const stale=received<started || received-started>10000 || received>=q.deadline;
  return {status:stale?'stale':'ok',reason:stale?'expired':worstCents>70?'above_cap':null,
    quotedAt:started,deadline:q.deadline,debit:q.debit,quoted:q.quoted,minimum:q.minimum,
    decimals:q.decimals,inAmount:1,outAmount:Number(q.minimum)/10**q.decimals,
    impliedCents:price(q.quoted),worstCents};
}

export function createCollector({file,cash,autoTrade,fetchQuote,getSignal,clock=Date.now}) {
  if (autoTrade!==false || !cash || !file || typeof fetchQuote!=='function' ||
      typeof getSignal!=='function') throw Error('Requires isolated dry-run configuration');
  const db=new DatabaseSync(file);
  db.exec(`CREATE TABLE IF NOT EXISTS p5b_attempts(id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS p5b_labels(ticker TEXT PRIMARY KEY, data TEXT NOT NULL)`);
  const btc=[], books=[];
  function append(history,p) {
    if (!time(p.at) || !time(p.receivedAt) || p.at>p.receivedAt ||
        p.receivedAt<(history.at(-1)?.receivedAt??0)) throw Error('Invalid feed time');
    history.push(p);
    while (history[0].receivedAt<p.receivedAt-180000) history.shift();
  }
  function tick(value,at) {
    if (!(Number.isFinite(value)&&value>0)) throw Error('Invalid BTC');
    append(btc,{value,at,receivedAt:clock()});
  }
  function book(raw,eventAt) {
    const receivedAt=clock(), win=Math.floor(receivedAt/900000);
    const b=bookFrom(raw,win,cash,point(btc,receivedAt,5000)?.value,receivedAt);
    const prev=books.at(-1);
    if (prev?.close===b.close && (!same(prev.identity,b.identity)||prev.strike!==b.strike))
      throw Error('Market changed');
    append(books,{...b,at:eventAt??receivedAt,receivedAt,eventAt:eventAt??null});
  }
  async function quote(identity,side) {
    const started=clock(), outputMint=side==='UP'?identity.yesMint:identity.noMint;
    const request={inputMint:cash,outputMint,amountBaseUnits:1000000,quoteOnly:true};
    let timer;
    const controller=new AbortController();
    try {
      const timeout=new Promise(resolve=>{
        timer=setTimeout(()=>{resolve({status:'stale'}); controller.abort();},10000);
      });
      const q=await Promise.race([fetchQuote({...request,signal:controller.signal}),timeout]);
      const receivedAt=clock();
      return {started,receivedAt,outputMint,...normalize(q,request,started,receivedAt)};
    } catch {
      return {started,receivedAt:clock(),outputMint,status:'error',reason:'adapter_error'};
    } finally { clearTimeout(timer); }
  }
  function signal(strike,t) {
    try { return getSignal(strike,t); } catch { return null; }
  }
  async function checkpoint(minute) {
    const started=clock(), windowStart=started-started%900000;
    if (![2,3,4,6].includes(minute) || Math.floor((started-windowStart)/60000)!==minute)
      throw Error('Wrong checkpoint');
    const id=windowStart+'/'+minute;
    const row={id,version:'5b.1',profile:'turbo',checkpoint:minute,windowStart,
      close:windowStart+900000,started,status:'interrupted'};
    if (!db.prepare('INSERT OR IGNORE INTO p5b_attempts VALUES (?,?)').run(id,JSON.stringify(row)).changes)
      return null;
    function save(status) {
      row.status=status;
      db.prepare('UPDATE p5b_attempts SET data=? WHERE id=?').run(JSON.stringify(row),id);
      return row;
    }
    const b=point(books,started,15000);
    if (!b || b.close!==row.close) return save('missing_book');
    const previous=db.prepare("SELECT data FROM p5b_attempts WHERE json_extract(data,'$.ticker')=? LIMIT 1").get(b.ticker);
    if (previous) {
      const saved=JSON.parse(previous.data);
      if (!same(saved.identity,b.identity) || saved.strike!==b.strike) return save('identity_changed');
    }
    Object.assign(row,{identity:b.identity,ticker:b.ticker,strike:b.strike});
    save('interrupted');
    const initial=signal(b.strike,started);
    const pair=await Promise.all(sides.map(side=>quote(b.identity,side)));
    const t=clock();
    row.observedAt=t;
    row.quotes=Object.fromEntries(sides.map((side,i)=>[side,pair[i]]));
    for (const q of pair) if (q.status==='ok' && (q.deadline<=t || t-q.started>10000 ||
        q.receivedAt>t || q.started<started)) Object.assign(q,{status:'stale',reason:'expired'});
    const current=point(books,t,15000), prior=point(books,t-60000,15000);
    row.btcNow=point(btc,t,5000);
    row.btc60Ago=point(btc,t-60000,5000);
    row.books={current,prior};
    if (!current || !prior || ![current,prior].every(p=>same(p.identity,b.identity)) ||
        !row.btcNow || !row.btc60Ago) return save('missing_history');
    const s=signal(b.strike,t);
    if (!validSignal(initial) || !validSignal(s) || initial.side!==s.side ||
        initial.heldSince!==s.heldSince || !time(s.heldSince) || s.heldSince<windowStart ||
        started-s.heldSince<initial.holdMs || t-s.heldSince<s.holdMs ||
        t<started || t-started>10000 || row.close-t<300000) return save('ineligible');
    const up=s.side==='UP';
    function mid(p) {
      const {bid,ask}=up?p.yes:p.no;
      return {value:(bid+ask)/2,at:p.at,receivedAt:p.receivedAt};
    }
    Object.assign(row,{tier:'executable_quote',side:s.side,regime:s.regime,
      holdMs:s.holdMs,heldSince:s.heldSince,spotterProbability:up?s.upProbability:1-s.upProbability,
      worldMid:mid(current),worldMid60Ago:mid(prior),quote:row.quotes[s.side]});
    return save('observed');
  }
  function finalize(raw) {
    const win=Number(raw.openTime)/900, settledAt=clock();
    if (!Number.isSafeInteger(win) || settledAt<(win+1)*900000) throw Error('Invalid settlement time');
    const found=db.prepare("SELECT data FROM p5b_attempts WHERE json_extract(data,'$.ticker')=? LIMIT 1").get(raw.ticker);
    if (!found) throw Error('Unknown contract');
    const {identity}=JSON.parse(found.data);
    const side=finalSide(raw,win,identity);
    if (!side) return;
    const label={identity,side,settledAt,finalized:true,yesRedemptionValue:Number(raw.yesRedemptionValue)};
    db.prepare('INSERT OR IGNORE INTO p5b_labels VALUES (?,?)').run(raw.ticker,JSON.stringify(label));
    if (JSON.parse(db.prepare('SELECT data FROM p5b_labels WHERE ticker=?').get(raw.ticker).data).side!==side)
      throw Error('Conflicting finality');
  }
  function attempts() {
    return db.prepare(`SELECT a.data,l.data AS outcome FROM p5b_attempts a LEFT JOIN p5b_labels l
      ON json_extract(a.data,'$.ticker')=l.ticker ORDER BY a.rowid`).all().map(x=>{
      const row=JSON.parse(x.data), label=JSON.parse(x.outcome);
      if (label && same(row.identity,label.identity)) row.label=label;
      return row;
    });
  }
  // Tickers with attempts whose window closed before `before` and that have no label yet.
  function unlabeled(before,limit=5) {
    return db.prepare(`SELECT DISTINCT json_extract(a.data,'$.ticker') AS ticker FROM p5b_attempts a
      LEFT JOIN p5b_labels l ON l.ticker=json_extract(a.data,'$.ticker')
      WHERE l.ticker IS NULL AND json_extract(a.data,'$.ticker') IS NOT NULL
      AND json_extract(a.data,'$.close')<? LIMIT ?`).all(before,limit).map(r=>r.ticker);
  }
  function recent(limit=40) {
    return db.prepare('SELECT data FROM p5b_attempts ORDER BY rowid DESC LIMIT ?').all(limit).map(r=>JSON.parse(r.data));
  }
  function counts() {
    return Object.fromEntries(db.prepare(`SELECT json_extract(data,'$.status') AS s,count(*) AS n FROM p5b_attempts GROUP BY s`).all().map(r=>[r.s,r.n]));
  }
  return {tick,book,checkpoint,finalize,attempts,unlabeled,recent,counts,rows:()=>attempts().filter(r=>r.status==='observed'),close:()=>db.close()};
}
