// World quote recorder (Pre-registration 7, section C). Research only.
// Saves top of book (YES/NO bid and ask) for every up-or-down series and each
// market's settlement. Read-only: it only GETs public market pages. No wallet, no quotes, no orders.
import {DatabaseSync} from 'node:sqlite';

const MON=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
const pad=n=>String(n).padStart(2,'0');
export const DEFAULT_SERIES=['WXBTC15M','WXBTC5M','WXBTC60M','WXETH15M','WXETH5M','WXETH60M','WXSOL15M','WXSOL5M','WXSOL60M',
  'WXXRP15M','WXXRP5M','WXXRP60M','WXHYPE15M','WXHYPE5M','WXHYPE60M','WXANT5M','WXNVDA5M','WXZEC5M'];
export const PRIMARY='WXBTC15M';
export const minutesOf=series=>{const m=/(\d+)M$/.exec(series);return m?+m[1]:null;};
export function tickerAt(series,ms){
  const len=minutesOf(series),t=Math.floor(ms/(len*60000))*len*60000,d=new Date(t);
  return {ticker:`${series}-${pad(d.getUTCFullYear()%100)}${MON[d.getUTCMonth()]}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}-${len}`,open:t,close:t+len*60000};
}
const prob=v=>{const x=Number(v);return v!=null&&v!==''&&Number.isFinite(x)&&x>=0&&x<=1?x:null;};
const KEEP_MS=180*86400000,HEARTBEAT_MS=60000;

export function createQuoteRecorder({file,fetchMarket,clock=Date.now,series=DEFAULT_SERIES,quoteLeg=null,onFloor=null}){
  if(!file||typeof fetchMarket!=='function')throw Error('Recorder needs a file and a market fetcher');
  const db=new DatabaseSync(file);
  db.exec(`CREATE TABLE IF NOT EXISTS quotes(ticker TEXT,at INTEGER,yb REAL,ya REAL,nb REAL,na REAL);
    CREATE INDEX IF NOT EXISTS quotes_ticker ON quotes(ticker,at);
    CREATE INDEX IF NOT EXISTS quotes_at ON quotes(at);
    CREATE TABLE IF NOT EXISTS markets(ticker TEXT PRIMARY KEY,series TEXT,open INTEGER,close INTEGER,strike REAL,
      settle REAL,result TEXT,tries INTEGER DEFAULT 0);
    CREATE INDEX IF NOT EXISTS markets_series ON markets(series,open);
    CREATE TABLE IF NOT EXISTS run(start INTEGER PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS floors(at INTEGER,hour INTEGER,s INTEGER,side TEXT,a1 REAL,a2 REAL,gross REAL,total REAL);
    CREATE INDEX IF NOT EXISTS floors_at ON floors(at);
    CREATE TABLE IF NOT EXISTS floor_quotes(at INTEGER,hour INTEGER,coin TEXT,pair TEXT,s INTEGER,side TEXT,a1 REAL,a2 REAL,
      p1 REAL,p2 REAL,total REAL,ms INTEGER,status TEXT,UNIQUE(hour,coin,pair));`);
  if(!db.prepare('PRAGMA table_info(floor_quotes)').all().some(c=>c.name==='minNetMicro'))
    db.exec('ALTER TABLE floor_quotes ADD COLUMN minNetMicro INTEGER');
  // Older files predate the coin column; their rows are BTC.
  const floorCols=db.prepare('PRAGMA table_info(floors)').all().map(c=>c.name);
  if(!floorCols.includes('coin'))db.exec('ALTER TABLE floors ADD COLUMN coin TEXT');
  // Older rows are the 60m + final 15m pair.
  if(!floorCols.includes('pair'))db.exec('ALTER TABLE floors ADD COLUMN pair TEXT');
  if(!db.prepare('SELECT start FROM run').get())db.prepare('INSERT INTO run VALUES(?)').run(clock());
  const start=db.prepare('SELECT start FROM run').get().start;
  const insQuote=db.prepare('INSERT INTO quotes VALUES(?,?,?,?,?,?)');
  const insMarket=db.prepare('INSERT OR IGNORE INTO markets(ticker,series,open,close,strike) VALUES(?,?,?,?,?)');
  const setStrike=db.prepare('UPDATE markets SET strike=? WHERE ticker=? AND strike IS NULL');
  const list=[...new Set(series)].filter(s=>minutesOf(s));
  const last=new Map(),errors=new Map();
  let turn=0,ticks=0,lastPrune=0;

  async function sample(s){
    const now=clock(),{ticker,open,close}=tickerAt(s,now);
    let raw;
    try{raw=await fetchMarket(ticker);}catch{errors.set(s,(errors.get(s)||0)+1);return false;}
    if(!raw||raw.ticker!==ticker||raw.status!=='active'||raw.result)return false;
    const q=[prob(raw.yesBid),prob(raw.yesAsk),prob(raw.noBid),prob(raw.noAsk)];
    const strike=Number(raw.metadata?.open_price)/1e11;
    insMarket.run(ticker,s,open,close,strike>0?strike:null);
    if(strike>0)setStrike.run(strike,ticker);
    if(q[0]==null&&q[1]==null)return false;
    const key=q.join(','),prev=last.get(ticker);
    if(prev&&prev.key===key&&now-prev.at<HEARTBEAT_MS)return true;
    insQuote.run(ticker,now,...q);
    last.set(ticker,{key,at:now});
    return true;
  }
  // Hourly payout floor (research only). In the 15-minute window that ends with the hour, the
  // {coin}60M and {coin}15M markets settle on the same price. Buying 60m YES + 15m NO when the hourly
  // strike is lower (mirror when higher) pays at least $1. Logs seconds where both asks sum below $1.
  // One pair per call (2 requests): BTC every other call, then ETH, SOL, XRP and HYPE in turn
  // (pre-registration X2), so the request rate stays what the BTC-only watcher used.
  // Pre-registration 24 adds the hour-end pair: BTC60M with the final BTC5M (5m seconds 10-280),
  // checked in minutes 55-60, after the 15m window, so the request rate is unchanged. X3 (FLOORS4.md)
  // adds the alt 60m + final 5m pairs there with the same rotation: BTC every other call, alts in turn.
  let floorErrors=0,floorChecks=0,floorTurn=0,endTurn=0;
  async function floorTick(){
    const now=clock(),intoHour=now%3600000;
    let coin,inner,pair,s;
    if(intoHour>=2700000+30000&&intoHour<=2700000+594000){
      const turn=floorTurn++;coin=turn%2===0?'BTC':FLOOR_ALTS[(turn>>1)%FLOOR_ALTS.length];
      inner=`WX${coin}15M`;pair='15m';s=Math.floor((intoHour-2700000)/1000);
    }else if(intoHour>=3300000+10000&&intoHour<=3300000+280000){
      const turn=endTurn++;coin=turn%2===0?'BTC':FLOOR_ALTS[(turn>>1)%FLOOR_ALTS.length];
      inner=`WX${coin}5M`;pair='5m';s=Math.floor((intoHour-3300000)/1000);
    }else return null;
    const outerT=tickerAt(`WX${coin}60M`,now),innerT=tickerAt(inner,now);
    let a,b;
    try{[a,b]=await Promise.all([fetchMarket(outerT.ticker),fetchMarket(innerT.ticker)]);}catch{floorErrors++;return null;}
    floorChecks++;
    const f=floorCheck(a,b,outerT.ticker,innerT.ticker);
    if(f){f.coin=coin;f.pair=pair;}
    if(!f||f.gross>=1)return f;
    db.prepare('INSERT INTO floors(at,hour,s,side,a1,a2,gross,total,coin,pair) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(now,outerT.open,s,f.side,f.a1,f.a2,f.gross,f.total,coin,pair);
    if(f.total<1&&quoteLeg)await quoteFloor(f,a,b,outerT.open,s,now);
    return f;
  }
  // Use one dollar total across the two instruments in the 15-minute study.
  // Keep older fixed-input records and the final-five-minute study separate.
  async function quoteFloor(f,outer,inner,hour,s,now){
    const split=f.pair==='15m';
    const pair=split?'15m-split':f.pair;
    const inputs=split?splitInputs(f.a1,f.a2):[1000000,1000000];
    if(!inputs)return;
    const seen=db.prepare('SELECT 1 FROM floor_quotes WHERE hour=? AND coin=? AND pair=?').get(hour,f.coin,pair);
    if(seen)return;
    const legs=[[outer,f.side],[inner,f.side==='yes'?'no':'yes']];
    let p=[null,null],status='ok',minNetMicro=null;
    try{
      const q=await Promise.all(legs.map(([market,side],i)=>quoteLeg({market,side,amountBaseUnits:inputs[i]})));
      // fetchDflowOrder returns validated quoteBounds. Raw amounts are also
      // supported for stand-alone recorder callers.
      const amounts=q.map(x=>x?.debit==null?x:{
        inAmount:x.debit,outAmount:x.quoted,outputDecimals:x.decimals,minOutAmount:x.minimum
      });
      if(q.some(x=>x?.deadline!=null&&x.deadline<=clock()))status='expired';
      else if(!outer.metadata?.feed_id_hex||outer.metadata.feed_id_hex!==inner.metadata?.feed_id_hex)
        status='unverified_feed';
      else if(f.pair==='15m'&&clock()>hour+3300000)status='late';
      else {
        minNetMicro=minimumPairNet(amounts,inputs);
        if(minNetMicro!=null&&amounts.some((x,i)=>inputs[i]*10**x.outputDecimals/1e6 > .7*Number(x.minOutAmount??x.otherAmountThreshold))){
          status='above_cap';
          minNetMicro=null;
        }
      }
      p=amounts.map(x=>{const i=Number(x?.inAmount)/10**(x?.inputDecimals??6),o=Number(x?.outAmount)/10**(x?.outputDecimals??6);
        return i>0&&o>0?i/o:null;});
      if(status==='ok'&&p.some(v=>v==null))status=q.find(x=>x?.status&&x.status!=='ok')?.status||'no_quote';
    }catch{status='error';}
    const total=p.every(v=>v!=null)?p[0]+p[1]:null;
    db.prepare('INSERT OR IGNORE INTO floor_quotes(at,hour,coin,pair,s,side,a1,a2,p1,p2,total,ms,status,minNetMicro) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(now,hour,f.coin,pair,s,f.side,f.a1,f.a2,p[0],p[1],total,clock()-now,status,minNetMicro);
    // Hand a confirmed quote-level floor to the executor (dry-run unless live is enabled there).
    if(onFloor&&status==='ok'&&minNetMicro>0)
      void Promise.resolve(onFloor({hour,coin:f.coin,pair,side:f.side,outer,inner,inputs})).catch(()=>{});
  }
  // One call per second: the primary series every 5th call, the others in turn.
  async function tick(){
    ticks++;
    if(ticks%5===0)return sample(PRIMARY);
    const others=list.filter(s=>s!==PRIMARY);
    if(!others.length)return sample(PRIMARY);
    return sample(others[turn++%others.length]);
  }
  async function settle(max=10){
    const now=clock();
    const due=db.prepare('SELECT ticker FROM markets WHERE result IS NULL AND close<? AND tries<30 ORDER BY close LIMIT ?').all(now-120000,max);
    let done=0;
    for(const {ticker} of due){
      try{
        const raw=await fetchMarket(ticker);
        if(raw?.ticker===ticker&&raw.status==='finalized'&&['yes','no'].includes(raw.result)){
          const c=Number(raw.metadata?.close_price)/1e11;
          db.prepare('UPDATE markets SET result=?,settle=? WHERE ticker=?').run(raw.result,c>0?c:null,ticker);done++;continue;
        }
      }catch{}
      db.prepare('UPDATE markets SET tries=tries+1 WHERE ticker=?').run(ticker);
    }
    if(now-lastPrune>86400000){
      lastPrune=now;
      db.prepare('DELETE FROM quotes WHERE at<?').run(now-KEEP_MS);
      for(const [t,v] of last)if(now-v.at>3600000)last.delete(t);
    }
    return done;
  }
  function report(){
    const now=clock(),day=now-86400000;
    const rows=list.map(s=>{
      const q=db.prepare(`SELECT count(*) n,max(q.at) lastAt FROM quotes q JOIN markets m ON m.ticker=q.ticker WHERE m.series=? AND q.at>=?`).get(s,day);
      const spreads=db.prepare(`SELECT q.ya-q.yb d FROM quotes q JOIN markets m ON m.ticker=q.ticker
        WHERE m.series=? AND q.at>=? AND q.yb>0 AND q.ya<1 AND q.ya>=q.yb ORDER BY d`).all(s,day).map(r=>r.d);
      const mk=db.prepare(`SELECT count(*) n,sum(result IS NOT NULL) settled FROM markets WHERE series=?`).get(s);
      return {series:s,samples24h:q.n,lastAt:q.lastAt,medianSpread:spreads.length?spreads[spreads.length>>1]:null,
        markets:mk.n,settled:mk.settled||0,errors:errors.get(s)||0};
    });
    const total=db.prepare('SELECT count(*) n,min(at) first FROM quotes').get();
    const fl=since=>db.prepare(`SELECT count(*) seconds,count(DISTINCT COALESCE(coin,'BTC')||':'||COALESCE(pair,'15m')||':'||hour) hours,min(total) best
      FROM floors WHERE total<1 AND at>=?`).get(since);
    const floors={checks:floorChecks,errors:floorErrors,day:fl(day),all:fl(0),
      gross:db.prepare('SELECT count(*) n FROM floors').get().n,
      coins:db.prepare(`SELECT COALESCE(coin,'BTC') coin,COALESCE(pair,'15m') pair,count(*) seconds,count(DISTINCT hour) hours,min(total) best
        FROM floors WHERE total<1 GROUP BY 1,2 ORDER BY 1,2`).all(),
      recent:db.prepare(`SELECT at,COALESCE(coin,'BTC') coin,COALESCE(pair,'15m') pair,s,side,a1,a2,gross,total FROM floors ORDER BY at DESC LIMIT 10`).all(),
      quotes:{enabled:!!quoteLeg,...db.prepare(`SELECT count(*) n,sum(pair='15m-split' AND minNetMicro>0) covered,count(CASE WHEN pair='15m-split' THEN minNetMicro END) measured,sum(total<1) real,min(total) best,avg(total-a1-a2) slip FROM floor_quotes`).get(),
        recent:db.prepare('SELECT at,coin,pair,s,side,a1,a2,p1,p2,total,ms,status,minNetMicro FROM floor_quotes ORDER BY at DESC LIMIT 10').all()}};
    return {start,at:now,series:rows,quotes:total.n,firstQuote:total.first,floors,
      markets:db.prepare('SELECT count(*) n FROM markets').get().n};
  }
  // Research export. Bounded so one request cannot dump the whole file.
  function exportRows({series:s,from=0,to=clock()+1,limit=50000}={}){
    const n=Math.max(1,Math.min(200000,Number(limit)||50000));
    const where=s?'m.series=? AND ':'',args=s?[s]:[];
    const quotes=db.prepare(`SELECT q.ticker,q.at,q.yb,q.ya,q.nb,q.na FROM quotes q JOIN markets m ON m.ticker=q.ticker
      WHERE ${where}q.at>=? AND q.at<? ORDER BY q.at LIMIT ?`).all(...args,Number(from)||0,Number(to)||clock()+1,n);
    const markets=db.prepare(`SELECT ticker,series,open,close,strike,settle,result FROM markets m
      WHERE ${where}m.close>=? AND m.open<? ORDER BY m.open`).all(...args,Number(from)||0,Number(to)||clock()+1);
    return {quotes,markets,truncated:quotes.length===n};
  }
  return {tick,floorTick,sample,settle,report,exportRows,series:list,close:()=>db.close()};
}

// Two-leg cost per protocol 9: (ask + 0.5¢)/0.97 per leg plus 1¢ per transaction.
export const FLOOR_ALTS=['ETH','SOL','XRP','HYPE'];
export const legCost=ask=>(ask+.005)/.97+.01;
export function floorCheck(outer,inner,outerTicker,innerTicker){
  const ok=(m,t)=>m&&m.ticker===t&&m.status==='active'&&!m.result;
  if(!ok(outer,outerTicker)||!ok(inner,innerTicker))return null;
  const ko=Number(outer.metadata?.open_price)/1e11,ki=Number(inner.metadata?.open_price)/1e11;
  if(!(ko>0&&ki>0)||ko===ki)return null;
  const lower=ko<ki,a1=prob(lower?outer.yesAsk:outer.noAsk),a2=prob(lower?inner.noAsk:inner.yesAsk);
  if(!(a1>0&&a2>0))return null;
  return {side:lower?'yes':'no',a1,a2,gross:a1+a2,total:legCost(a1)+legCost(a2)};
}


export function splitInputs(a,b){
  const prices=[a,b].map(ask=>(ask+.005)/.97);
  if(!prices.every(p=>p>=.15&&p<=.70))return null;
  const first=Math.floor(1000000*prices[0]/(prices[0]+prices[1]));
  const inputs=[first,1000000-first];
  if(inputs.some((amount,i)=>Math.floor(amount/prices[i])<=1020000))return null;
  return inputs;
}

// Conditional on both fills and common settlement. Fees are one cent per leg.
export function minimumPairNet(quotes,inputs=[1000000,1000000]){
  if(quotes.length!==2||inputs.length!==2||
     !inputs.every(n=>Number.isSafeInteger(n)&&n>0&&n<=1000000))return null;
  let payout=Infinity;
  for(const [i,q] of quotes.entries()){
    const decimals=q?.outputDecimals;
    const minimum=q?.minOutAmount??q?.otherAmountThreshold;
    if(!Number.isInteger(decimals)||decimals<0||decimals>12||(q.inputDecimals??6)!==6||
       String(q.inAmount)!==String(inputs[i])||!/^\d+$/.test(minimum)||!/^\d+$/.test(q.outAmount)||
       BigInt(minimum)<=0n||BigInt(minimum)>BigInt(q.outAmount)||
       (q.otherAmountThreshold!=null&&String(q.otherAmountThreshold)!==String(minimum)))return null;
    const micro=Number(BigInt(minimum)*1000000n/(10n**BigInt(decimals)));
    if(!Number.isSafeInteger(micro))return null;
    payout=Math.min(payout,micro);
  }
  return payout-inputs[0]-inputs[1]-20000;
}
