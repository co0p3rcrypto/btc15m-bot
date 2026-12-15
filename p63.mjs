// Independent of trained model, alerts, quote adapters and wallets.
export const engines=['Momentum','Reversal','Flow','Lag','Mix'];
export const policies=['Standard','Half limit','Loss cooldown','Drawdown pause'];
export function evaluate63({move,change,flow,up,down},cap=70){
  const dir=Math.sign(move),trend=Math.abs(move)>=5,world=change*dir;
  const out={};
  function choose(name,sign,reason){
    const side=sign>0?'UP':'DOWN',price=sign>0?up:down;
    out[name]={side,price,reason:reason||(!(price>0&&price<=Math.min(70,cap)/100)?'Price above cap':'')};
  }
  choose('Momentum',dir,trend?'':'BTC move below 5 bp');
  choose('Reversal',-dir,!trend?'BTC move below 5 bp':!(world>=.05-1e-12)?'World moved less than 5 points':'');
  choose('Flow',Math.sign(flow),!Number.isFinite(flow)?'Flow unavailable':flow===0?'Balanced flow':'');
  choose('Lag',dir,!trend?'BTC move below 5 bp':!(world<=0)?'World already moved':'');
  const leg=world<=0?'Lag':'Reversal';
  const pick=out[leg];
  out.Mix={...pick,leg};
  if(leg==='Reversal'&&!pick.reason&&(pick.price<.10||pick.price>.40))out.Mix.reason='Outside 10–40¢';
  return out;
}

export function create63(db,clock,cap,minMinutes){
  db.exec(`CREATE TABLE IF NOT EXISTS run63(start INTEGER PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS checks63(win INTEGER PRIMARY KEY,data TEXT);`);
  if(!db.prepare('SELECT start FROM run63').get())db.prepare('INSERT INTO run63 VALUES(?)').run(Math.ceil(clock()/900000)*900000);
  const start=db.prepare('SELECT start FROM run63').get().start;
  const save=db.prepare('INSERT OR REPLACE INTO checks63 VALUES(?,?)');
  const insert=db.prepare('INSERT INTO lab61(win,ticker,name,data) VALUES(?,?,?,?)');
  let heartbeat=null,windowId=null,stats={},last=0,saved=0;
  const held=new Map();
  const flush=()=>{if(windowId!==null)save.run(windowId,JSON.stringify(stats));};
  function observe(t,ticks,books){
    heartbeat=t;
    if(t<start||t<=last)return;
    const win=t-t%900000;
    if(win!==windowId){
      flush();held.clear();windowId=win;
      const prior=db.prepare('SELECT data FROM checks63 WHERE win=?').get(win);
      stats=prior?JSON.parse(prior.data):Object.fromEntries(engines.map(k=>[k,{counts:{}}]));
    }
    last=t;
    let changed=false;
    const x=ticks.at(-1),y=ticks.findLast(p=>p.at<=t-60000);
    const b=books.at(-1),old=books.findLast(p=>p.at<=t-60000);
    const valid=(p,target)=>p&&p.at>=win&&p.at<=target&&[p.cbAt,p.krAt].every(v=>Number.isSafeInteger(v)&&v<=p.at&&target-v<=5000)&&
      p.cb>0&&p.kr>0&&Math.abs(p.cb/p.kr-1)<.01;
    const issue=t-win>900000-Math.max(5,minMinutes)*60000?'Entry closed':
      !b||b.close!==win+900000||b.at>t||t-b.at>15000?'World book stale':
      !valid(x,t)?'BTC feeds stale or diverging':'';
    const history=valid(y,t-60000);
    const bookHistory=old&&old.at>=win&&t-old.at<=75000&&b&&old.strike===b.strike&&JSON.stringify(old.identity)===JSON.stringify(b.identity);
    const mid=p=>(p.yes.ask+p.yes.bid)/2;
    const f=issue?null:{move:history?1e4*((x.cb+x.kr)/(y.cb+y.kr)-1):null,
      change:bookHistory?mid(b)-mid(old):null,flow:x.flow,up:(b.yes.ask+.005)/.97,down:(b.no.ask+.005)/.97};
    const choices=f&&evaluate63(f,cap);
    for(const name of engines){
      const s=stats[name],v=choices?.[name];
      let reason=issue||(name!=='Flow'&&!history?'Waiting for BTC history':
        !['Momentum','Flow'].includes(name)&&!bookHistory?'Waiting for World history':v.reason);
      if(reason)held.delete(name);
      else{
        let h=held.get(name);
        if(!h||t-h.last>2000||h.side!==v.side||h.leg!==v.leg){
          h={since:t,side:v.side,leg:v.leg};held.set(name,h);
        }
        h.last=t;
        reason='Holding for 8s';
        if(t-h.since>=8000){
          if(!s.recorded){
            const row={tier:'world_book_proxy',win,at:t,side:v.side,price:v.price,reason:'eligible',
              identity:b.identity,bookAt:b.at,heldSince:h.since,...f,leg:v.leg};
            insert.run(win,b.ticker,'63/'+name,JSON.stringify(row));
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
    for(const name of [...engines,'6.1 MR']){
      const rows=(groups[name==='6.1 MR'?'Mean reversion':'63/'+name]||[]).map(r=>({...JSON.parse(r.data),label:JSON.parse(r.label)})).filter(r=>r.win>=start);
      for(const policy of name==='Mix'||name==='6.1 MR'?policies:['Standard']){
        const a=account(rows,start,t+1,t,limit,null,{policy});
        const status=a.recent[0]?.at>=windowId?a.recent[0].status:stats[name]?.last;
        strategies.push({name:policy==='Standard'?name:name+' / '+policy,signals:rows.length,status:status||(name==='6.1 MR'?'6.1 Grade A control':'Waiting for next full window'),checks:stats[name]?.counts,...a});
      }
    }
    return {start,last,strategies,history:db.prepare('SELECT * FROM checks63 ORDER BY win DESC LIMIT 5').all().map(r=>({win:r.win,stats:JSON.parse(r.data)}))};
  }
  function health(){
    if(heartbeat===null||clock()-heartbeat>=5000)return 'stale';
    if(clock()<start)return 'waiting for full window';
    return last&&clock()-last<5000?'sampling':'stale';
  }
  return {observe,report,health};
}
