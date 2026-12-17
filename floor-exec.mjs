// Two-leg payout-floor executor (pre-registrations 24, X2, X3).
// Two World markets share a close; YES at the lower strike + NO at the higher strike pays >= $1.
// When the watcher finds the pair below $1 after costs, this buys the inner (shorter, thinner) leg
// first, re-quotes the outer leg using the shares actually received, and buys it only if the pair
// still nets >= 0 at worst-case output. Otherwise the first leg is held to settlement ("orphan").
//
// Dry-run unless a `live` adapter is supplied AND enabled. Dry-run uses real quote-only reads and
// worst-case (minimum) outputs, never signs, and settles on World's final results, so the dry-run
// ledger is an honest forward record of what the executor would have done.
import {DatabaseSync} from 'node:sqlite';

const MICRO=1000000;
export const LEG_FEE_MICRO=10000; // 1 cent per transaction (protocol 9 cost model)

// Worst-case pair net in micro-dollars, given leg-1 shares actually held (or worst case in dry-run)
// and a fresh leg-2 quote. Shares are scaled by `decimals`; each share pays $1.
export function pairNet({shares1,decimals1,spent1,q2,input2}){
  if(!q2||q2.minimum==null||!Number.isInteger(q2.decimals))return null;
  const s1=Number(BigInt(shares1)*BigInt(MICRO)/10n**BigInt(decimals1));
  const s2=Number(BigInt(q2.minimum)*BigInt(MICRO)/10n**BigInt(q2.decimals));
  if(!Number.isSafeInteger(s1)||!Number.isSafeInteger(s2))return null;
  return Math.min(s1,s2)-spent1-input2-2*LEG_FEE_MICRO;
}

export function createFloorExecutor({file,quote,fetchMarket,live=null,clock=Date.now,
  dailyLimitMicro=5*MICRO,maxLegMicro=MICRO,log=()=>{}}){
  if(!file||typeof quote!=='function'||typeof fetchMarket!=='function')throw Error('Floor executor needs file, quote and fetchMarket');
  const db=new DatabaseSync(file);
  db.exec(`PRAGMA busy_timeout=2000;
    CREATE TABLE IF NOT EXISTS floor_exec(key TEXT PRIMARY KEY,at INTEGER NOT NULL,day TEXT NOT NULL,hour INTEGER,coin TEXT,pair TEXT,
      side TEXT,mode TEXT NOT NULL,status TEXT NOT NULL,outer TEXT,inner TEXT,committed INTEGER NOT NULL DEFAULT 0,
      leg1 TEXT,leg2 TEXT,netMicro INTEGER,result TEXT,pnlMicro INTEGER,settledAt INTEGER,error TEXT);
    CREATE INDEX IF NOT EXISTS floor_exec_open ON floor_exec(settledAt) WHERE settledAt IS NULL;`);
  const day=ms=>new Date(ms).toISOString().slice(0,10);
  const isLive=()=>!!(live&&live.enabled());
  // Risk = money in unsettled positions + today's realized losses. Dry-run rows count too, so the
  // dry-run ledger shows exactly which attempts the cap would have blocked.
  function riskUsed(now){
    const r=db.prepare(`SELECT coalesce(sum(CASE WHEN settledAt IS NULL THEN committed ELSE 0 END),0) open,
      coalesce(sum(CASE WHEN settledAt IS NOT NULL AND day=? AND pnlMicro<0 THEN -pnlMicro ELSE 0 END),0) lost
      FROM floor_exec WHERE mode=?`).get(day(now),isLive()?'live':'dry-run');
    return r.open+r.lost;
  }
  const put=db.prepare(`INSERT INTO floor_exec(key,at,day,hour,coin,pair,side,mode,status,outer,inner,committed,leg1,leg2,netMicro,error)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const upd=db.prepare('UPDATE floor_exec SET status=?,committed=?,leg1=?,leg2=?,netMicro=?,error=? WHERE key=?');
  let busy=false;

  // ctx: {hour,coin,pair,side,outer,inner,inputs:[outerMicro,innerMicro]} where outer/inner are the
  // World market objects the watcher just read, and side is the OUTER leg's side.
  async function attempt(ctx){
    const now=clock(),key=`${ctx.coin}:${ctx.pair}:${ctx.hour}`,mode=isLive()?'live':'dry-run';
    if(busy)return {status:'busy'};
    if(db.prepare('SELECT 1 FROM floor_exec WHERE key=?').get(key))return {status:'seen'};
    const [inOuter,inInner]=ctx.inputs;
    const legs=[
      {market:ctx.inner,side:ctx.side==='yes'?'no':'yes',input:inInner},
      {market:ctx.outer,side:ctx.side,input:inOuter}];
    const base=[key,now,day(now),ctx.hour,ctx.coin,ctx.pair,ctx.side,mode];
    const tickers=[ctx.outer?.ticker,ctx.inner?.ticker];
    if(!legs.every(l=>Number.isSafeInteger(l.input)&&l.input>0&&l.input<=maxLegMicro)){
      put.run(...base,'rejected',...tickers,0,null,null,null,'bad inputs');return {status:'rejected'};
    }
    const need=inOuter+inInner+2*LEG_FEE_MICRO;
    if(riskUsed(now)+need>dailyLimitMicro){
      put.run(...base,'risk-cap',...tickers,0,null,null,null,null);return {status:'risk-cap'};
    }
    busy=true;
    put.run(...base,'started',...tickers,need,null,null,null,null);
    let leg1=null,leg2=null;
    try{
      // Leg 1: inner market.
      const q1=await quote(legs[0]);
      if(!q1||q1.minimum==null){upd.run('no-quote-1',0,null,null,null,q1?.status||null,key);return {status:'no-quote-1'};}
      if(isLive()){
        const fill=await live.buy({...legs[0],quote:q1,key:key+':1'});
        leg1={ticker:legs[0].market.ticker,side:legs[0].side,spent:fill.spent,shares:String(fill.shares),decimals:q1.decimals,sig:fill.sig};
      } else leg1={ticker:legs[0].market.ticker,side:legs[0].side,spent:legs[0].input,shares:String(q1.minimum),decimals:q1.decimals,implied:q1.impliedCents};
      // Leg 2: outer market, re-quoted after leg 1.
      const q2=await quote(legs[1]);
      const net=pairNet({shares1:leg1.shares,decimals1:leg1.decimals,spent1:leg1.spent,q2,input2:legs[1].input});
      if(net==null||net<0){
        upd.run('orphan',leg1.spent+LEG_FEE_MICRO,JSON.stringify(leg1),q2?JSON.stringify({minimum:String(q2.minimum),decimals:q2.decimals}):null,net,net==null?'no leg-2 quote':'leg-2 too expensive',key);
        log(`[floor] ${key} leg 2 refused (net ${net}); holding leg 1 to settlement`);
        return {status:'orphan',net};
      }
      if(isLive()){
        const fill=await live.buy({...legs[1],quote:q2,key:key+':2'});
        leg2={ticker:legs[1].market.ticker,side:legs[1].side,spent:fill.spent,shares:String(fill.shares),decimals:q2.decimals,sig:fill.sig};
      } else leg2={ticker:legs[1].market.ticker,side:legs[1].side,spent:legs[1].input,shares:String(q2.minimum),decimals:q2.decimals,implied:q2.impliedCents};
      const spent=leg1.spent+leg2.spent+2*LEG_FEE_MICRO;
      upd.run('paired',spent,JSON.stringify(leg1),JSON.stringify(leg2),net,null,key);
      log(`[floor] ${mode} ${key} paired, worst-case net ${(net/MICRO).toFixed(4)}`);
      return {status:'paired',net};
    }catch(e){
      // A live failure after leg 1 leaves a held position; keep it committed so the cap counts it.
      const held=leg1?leg1.spent+LEG_FEE_MICRO:0;
      upd.run(leg1?'orphan':'failed',held,leg1&&JSON.stringify(leg1),null,null,String(e?.message||e).slice(0,300),key);
      return {status:leg1?'orphan':'failed',error:String(e?.message||e)};
    }finally{busy=false;}
  }

  // Settle on World's final results. Each share of the winning side pays $1.
  async function settle(max=6){
    const rows=db.prepare(`SELECT * FROM floor_exec WHERE settledAt IS NULL AND status IN ('paired','orphan') ORDER BY at LIMIT ?`).all(max);
    const results=new Map();
    const resultOf=async t=>{
      if(!results.has(t)){const m=await fetchMarket(t).catch(()=>null);
        results.set(t,m?.ticker===t&&m.status==='finalized'&&['yes','no'].includes(m.result)?m.result:null);}
      return results.get(t);
    };
    let done=0;
    for(const r of rows){
      const legs=[r.leg1,r.leg2].filter(Boolean).map(x=>JSON.parse(x));
      const res=await Promise.all(legs.map(l=>resultOf(l.ticker)));
      if(res.some(x=>x==null))continue;
      const payout=legs.reduce((a,l,i)=>a+(res[i]===l.side?Number(BigInt(l.shares)*BigInt(MICRO)/10n**BigInt(l.decimals)):0),0);
      const pnl=payout-r.committed;
      db.prepare('UPDATE floor_exec SET result=?,pnlMicro=?,settledAt=?,committed=0 WHERE key=?')
        .run(res.join(','),pnl,clock(),r.key);
      done++;
    }
    // Rows that never got a leg release their reservation immediately.
    db.prepare(`UPDATE floor_exec SET settledAt=?,committed=0,pnlMicro=0 WHERE settledAt IS NULL AND status NOT IN ('paired','orphan','started') AND NOT (status='interrupted' AND mode='live')`).run(clock());
    return done;
  }

  function report(){
    const now=clock();
    const by=db.prepare(`SELECT mode,status,count(*) n,sum(pnlMicro) pnl,sum(settledAt IS NOT NULL) settled FROM floor_exec GROUP BY 1,2`).all();
    const recent=db.prepare(`SELECT key,at,mode,status,netMicro,pnlMicro,result,error FROM floor_exec ORDER BY at DESC LIMIT 12`).all();
    return {live:isLive(),dailyLimitUsd:dailyLimitMicro/MICRO,riskUsedUsd:riskUsed(now)/MICRO,by,recent};
  }
  // A crash between "started" and the next write leaves no position in dry-run; in live mode the
  // ledger in bot.mjs owns the on-chain truth, so a stale "started" row is marked for review.
  db.prepare(`UPDATE floor_exec SET status='interrupted',error='process restarted mid-attempt' WHERE status='started'`).run();
  return {attempt,settle,report,close:()=>db.close()};
}
