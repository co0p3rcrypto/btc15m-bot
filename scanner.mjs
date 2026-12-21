import { DatabaseSync } from 'node:sqlite';
import { bookFrom, tickerFor } from './world-shadow.mjs';

// One immutable call per World window. Quote refreshes never change its score.
export function createScanner({api, file, cash, signal, spot, onCall, now=Date.now}) {
  const db=new DatabaseSync(file);
  db.exec('CREATE TABLE IF NOT EXISTS calls(t INTEGER PRIMARY KEY, at INTEGER, side TEXT, mint TEXT, worst REAL, result TEXT)');
  const get=db.prepare('SELECT * FROM calls WHERE t=?');
  let book, pending, live, busy=false, next=0, status='Waiting for World';
  const windowAt=ms=>Math.floor(ms/900000)*900;
  function clear(reason) {
    pending=live=null;
    status=reason;
  }
  async function tick(){
    if(busy)return;
    busy=true;
    try {
      let ms=now();
      const t=windowAt(ms), cutoff=(t+600)*1000;
      if(book?.t!==t){
        clear('Waiting for World');
        book=null;
        if(ms<next)return;
        next=ms+5000;
        const raw=await api.market('BTC',t);
        ms=now();
        book={...bookFrom(raw,t/900,cash,spot(),ms),t};
        next=0;
      }
      if(ms>cutoff)return clear('Under five minutes left');
      const s=signal(book.strike,ms);
      const prior=get.get(t);
      if(!s||!['UP','DOWN'].includes(s.side))return clear('Waiting for Grade A');
      const side=s.side==='UP'?'yes':'no';
      if(prior&&prior.side!==side)return clear('Direction locked for this market');
      if(pending?.side!==side||ms-pending.last>5000){
        clear('Confirming Grade A');
        pending={side,start:ms};
      }
      pending.last=ms;
      if(ms-pending.start<s.holdMs||ms<next)return;
      next=ms+4000;
      const mint=book.identity[side+'Mint'];
      const q=await api.sample('BTC',t,side,mint,ms);
      const at=now();
      if(at>cutoff||signal(book.strike,at)?.side!==s.side)return clear('Signal expired');
      if(!q.valid||q.mint!==mint||q.t!==t||q.side!==side||!(q.ts*1000+5000>at)){
        live=null;status='Waiting for a fresh World quote';return;
      }
      if(!(q.ask>0&&q.ask<=.70&&q.worst>0&&q.worst<=.70)){
        live=null;status='Outside the 70¢ limit';return;
      }
      if(!prior)db.prepare('INSERT INTO calls VALUES(?,?,?,?,?,NULL)').run(t,at,side,mint,q.worst);
      live={direction:s.side,worst:q.worst,until:Math.min(cutoff,q.ts*1000+5000)};
      status='Refreshing World quote';
      if(!prior)onCall?.({...live,at});
    } catch {clear('World data unavailable');}
    finally {busy=false;}
  }
  let settling=false;
  async function settle(){
    if(settling)return;
    settling=true;
    try{
      for(const r of db.prepare('SELECT * FROM calls WHERE result IS NULL AND t+960<=? ORDER BY t DESC').all(now()/1000)){
        const m=await api.market('BTC',r.t);
        if(m.status==='finalized'&&m.ticker===tickerFor(r.t/900)&&m.openTime===r.t&&m.closeTime===r.t+900&&
          m.accounts?.[cash]?.[r.side+'Mint']===r.mint&&['yes','no'].includes(m.result))
          db.prepare('UPDATE calls SET result=? WHERE t=?').run(m.result,r.t);
      }
    }finally{settling=false;}
  }
  function snapshot(){
    const ms=now(),t=windowAt(ms);
    const stats=db.prepare('SELECT count(result) settled,coalesce(sum(result=side),0) wins,count(*) FILTER(WHERE at>=?) recent FROM calls').get(ms-86400000);
    return {...stats,status,strike:book?.t===t?book.strike:null,
      live:book?.t===t&&live?.until>ms&&signal(book.strike,ms)?.side===live.direction?live:null,
      rows:db.prepare('SELECT at,side,worst,result FROM calls ORDER BY t DESC LIMIT 20').all()};
  }
  return {tick,settle,snapshot};
}
