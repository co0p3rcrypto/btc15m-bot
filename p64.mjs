// Proposal 6.4: selective mean reversion with capital preservation.
// Exploratory, shadow/paper only. No DFlow inputs, signing or execution.
// Every rule below was chosen after inspecting the same 13 chart-proxy weeks
// used for 6.1–6.3, so results are in-sample and may be overfit.
export const rules64=['Base','Vol-normalized','Confirmed','Calm','Confirmed + calm','MR + lag'];
// Model-free rules retired from live paper on 2026-12-15: they lost on unseen 15 Jun–14 Sep data and on
// every window of 14 Sep–14 Dec (research/oos64.mjs). Only the Grade A control keeps running.
export const live64=[];
export const LIMIT64=1.25; // one $1.01 loss ends the UTC day, including open reservations
export const BAND64=[.15,.70];

// f: move/priorMove = signed BTC bp over the last and previous 60s,
// sigma = stdev (bp) of the prior 15 closed 1-minute returns, trend15 = signed bp over 15 minutes,
// change = World UP-mid change over 60s (probability units), flow/priorFlow = signed taker volume
// of the last two closed minutes, up/down = modelled all-in entry prices.
export function evaluate64({move,priorMove,sigma,trend15,change,flow,priorFlow,up,down},cap=70){
  const out={};
  const dir=Math.sign(move);
  const max=Math.min(BAND64[1],cap/100);
  const fadeSide=dir>0?'DOWN':'UP',fadePrice=dir>0?down:up;
  const lagSide=dir>0?'UP':'DOWN',lagPrice=dir>0?up:down;
  const world=Number.isFinite(change)?change*dir:NaN;
  const band=p=>p>=BAND64[0]-1e-12&&p<=max+1e-12;
  let base='';
  if(!Number.isFinite(move)||!dir)base='Waiting for BTC history';
  else if(!Number.isFinite(world))base='Waiting for World history';
  else if(Math.abs(move)<5)base='BTC move below 5 bp';
  else if(world<.05-1e-12)base='World moved less than 5 points';
  else if(!band(fadePrice))base='Outside 15–70¢';
  const z=Number.isFinite(sigma)&&sigma>0?Math.abs(move)/sigma:NaN;
  const slowing=Number.isFinite(priorMove)&&priorMove*dir>Math.abs(move);
  const fading=Number.isFinite(flow)&&Number.isFinite(priorFlow)&&flow*dir<priorFlow*dir;
  const trendZ=Number.isFinite(trend15)&&Number.isFinite(sigma)&&sigma>0?Math.abs(trend15)/(sigma*Math.sqrt(15)):NaN;
  const confirmed=base||(!slowing&&!fading?'No reversal confirmation':fadePrice>.45+1e-12?'Reversal not cheap (over 45¢)':'');
  const calm=base||(!Number.isFinite(trendZ)?'Waiting for 15m history':trendZ>=1.5?'15m trend too strong':'');
  const pick=(side,price,reason,leg='Reversal')=>({side,price,reason,leg});
  out.Base=pick(fadeSide,fadePrice,base);
  out['Vol-normalized']=pick(fadeSide,fadePrice,base||(!Number.isFinite(z)?'Waiting for 15m history':z<1.5?'Move under 1.5σ':''));
  out.Confirmed=pick(fadeSide,fadePrice,confirmed);
  out.Calm=pick(fadeSide,fadePrice,calm);
  out['Confirmed + calm']=pick(fadeSide,fadePrice,confirmed||calm);
  const lagReason=!dir||!Number.isFinite(world)?'Waiting for history':Math.abs(move)<5?'BTC move below 5 bp':
    world>0?'World already moved':!(lagPrice>0&&lagPrice<=max+1e-12)?'Price above cap':'';
  out['MR + lag']=lagReason?out.Base:pick(lagSide,lagPrice,'','Lag');
  return out;
}

// Sample stdev in bp of consecutive closes (oldest first).
export function sigmaBp(closes){
  const r=[];
  for(let i=1;i<closes.length;i++)if(closes[i-1]>0&&closes[i]>0)r.push(1e4*(closes[i]/closes[i-1]-1));
  if(r.length<10)return NaN;
  const m=r.reduce((a,b)=>a+b,0)/r.length;
  return Math.sqrt(r.reduce((a,b)=>a+(b-m)**2,0)/(r.length-1));
}

// Live paper observer. Independent of the trained model, alerts, quote adapters and wallets.
// Records at most one signal per rule per window into lab61 as '64/<rule>'.
// tag '' = BTC (with the Grade A control), 'eth'/'sol' = frozen rules on other World 15m markets.
export function create64(db,clock,cap,minMinutes,{tag='',control=true}={}){
  const T=x=>x+'64'+tag,prefix='64'+tag+'/';
  db.exec(`CREATE TABLE IF NOT EXISTS ${T('run')}(start INTEGER PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS ${T('minutes')}(end INTEGER PRIMARY KEY,close REAL,flow REAL);
    CREATE TABLE IF NOT EXISTS ${T('checks')}(win INTEGER PRIMARY KEY,data TEXT);`);
  if(!db.prepare(`SELECT start FROM ${T('run')}`).get())db.prepare(`INSERT INTO ${T('run')} VALUES(?)`).run(Math.ceil(clock()/900000)*900000);
  const start=db.prepare(`SELECT start FROM ${T('run')}`).get().start;
  const insert=db.prepare('INSERT INTO lab61(win,ticker,name,data) VALUES(?,?,?,?)');
  const saveMinute=db.prepare(`INSERT OR IGNORE INTO ${T('minutes')} VALUES(?,?,?)`);
  const save=db.prepare(`INSERT OR REPLACE INTO ${T('checks')} VALUES(?,?)`);
  const minutes=new Map(db.prepare(`SELECT * FROM ${T('minutes')} WHERE end>=?`).all(clock()-1200000).map(r=>[r.end,r]));
  let heartbeat=null,windowId=null,stats={},last=0,saved=0;
  const held=new Map();
  const flush=()=>{if(windowId!==null)save.run(windowId,JSON.stringify(stats));};
  const valid=(p,target,win)=>p&&p.at>=win&&p.at<=target&&[p.cbAt,p.krAt].every(v=>Number.isSafeInteger(v)&&v<=p.at&&target-v<=5000)&&
    p.cb>0&&p.kr>0&&Math.abs(p.cb/p.kr-1)<.01;
  function observe(t,ticks,books){
    heartbeat=t;
    if(t<=last)return;
    last=t;
    const x=ticks.at(-1),edge=t-t%60000;
    // Close each minute from the first valid sample within 5s after the boundary.
    if(t-edge<=5000&&!minutes.has(edge)&&valid(x,t,edge-60000)){
      const m={end:edge,close:(x.cb+x.kr)/2,flow:Number.isFinite(x.flow)?x.flow:null};
      minutes.set(edge,m);saveMinute.run(m.end,m.close,m.flow);
      for(const k of minutes.keys())if(k<edge-1200000)minutes.delete(k);
    }
    if(t<start)return;
    const win=t-t%900000;
    if(win!==windowId){
      flush();held.clear();windowId=win;
      const prior=db.prepare(`SELECT data FROM ${T('checks')} WHERE win=?`).get(win);
      stats=prior?JSON.parse(prior.data):Object.fromEntries(live64.map(k=>[k,{counts:{}}]));
    }
    let changed=false;
    const y=ticks.findLast(p=>p.at<=t-60000),z=ticks.findLast(p=>p.at<=t-120000);
    const b=books.at(-1),old=books.findLast(p=>p.at<=t-60000);
    const issue=t-win>900000-Math.max(5,minMinutes)*60000?'Entry closed':
      !b||b.close!==win+900000||b.at>t||t-b.at>15000?'World book stale':
      !valid(x,t,win)?'BTC feeds stale or diverging':'';
    const bp=(a,c)=>1e4*((a.cb+a.kr)/(c.cb+c.kr)-1);
    const hist=valid(y,t-60000,win),prior=hist&&z&&z.at>=win-900000&&valid(z,t-120000,z.at);
    const bookHistory=old&&old.at>=win&&t-old.at<=75000&&b&&old.strike===b.strike&&JSON.stringify(old.identity)===JSON.stringify(b.identity);
    const closes=Array.from({length:16},(_,i)=>minutes.get(edge-60000*(15-i))?.close);
    const mid=p=>(p.yes.ask+p.yes.bid)/2;
    const f=issue?null:{move:hist?bp(x,y):NaN,priorMove:prior?bp(y,z):NaN,
      sigma:closes.every(Number.isFinite)?sigmaBp(closes):NaN,
      trend15:closes[0]&&closes[15]?1e4*(closes[15]/closes[0]-1):NaN,
      change:bookHistory?mid(b)-mid(old):NaN,flow:minutes.get(edge)?.flow??NaN,priorFlow:minutes.get(edge-60000)?.flow??NaN,
      up:(b.yes.ask+.005)/.97,down:(b.no.ask+.005)/.97};
    const choices=f&&evaluate64(f,cap);
    for(const name of live64){
      const s=stats[name],v=choices?.[name];
      let reason=issue||v.reason;
      if(reason)held.delete(name);
      else{
        let h=held.get(name);
        if(!h||t-h.last>2000||h.side!==v.side||h.leg!==v.leg){h={since:t,side:v.side,leg:v.leg};held.set(name,h);}
        h.last=t;reason='Holding for 8s';
        if(t-h.since>=8000){
          if(!s.recorded){
            insert.run(win,b.ticker,prefix+name,JSON.stringify({tier:'world_book_proxy',win,at:t,side:v.side,price:v.price,
              reason:'eligible',identity:b.identity,bookAt:b.at,heldSince:h.since,...f,leg:v.leg}));
            s.recorded=true;changed=true;
          }
          reason='Signal recorded';
        }
      }
      s.last=s.recorded?'Signal recorded':reason;
      if(reason!=='Entry closed')s.counts[reason]=(s.counts[reason]||0)+1;
    }
    if(changed||t-saved>=15000){flush();saved=t;}
  }
  function report(groups,account,limit){
    const t=clock(),strategies=[];
    const lim=Math.min(limit,LIMIT64);
    for(const name of [...live64,...(control?['6.1 MR ≥15¢']:[])]){
      const isControl=name==='6.1 MR ≥15¢';
      const rows=(groups[isControl?'Mean reversion':prefix+name]||[]).map(r=>({...JSON.parse(r.data),label:JSON.parse(r.label)}))
        .filter(r=>r.win>=start&&(!isControl||r.price>=BAND64[0]-1e-12));
      const a=account(rows,start,t+1,t,lim);
      const status=a.recent[0]?.at>=windowId?a.recent[0].status:stats[name]?.last;
      strategies.push({name,signals:rows.length,status:status||(isControl?'Grade A control':'Waiting for next full window'),checks:stats[name]?.counts,...a});
    }
    return {start,last,limit:lim,history15:[...minutes.keys()].filter(k=>k>=t-t%60000-900000).length,strategies,
      history:db.prepare(`SELECT * FROM ${T('checks')} ORDER BY win DESC LIMIT 5`).all().map(r=>({win:r.win,stats:JSON.parse(r.data)}))};
  }
  function health(){
    if(heartbeat===null||clock()-heartbeat>=5000)return 'stale';
    return clock()<start?'waiting for full window':'sampling';
  }
  return {observe,report,health};
}
