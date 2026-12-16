// World vs Polymarket divergence alert (research only). Read-only: public World market pages and Polymarket's
// public search API. No wallet, no quote request, no order. Every few hours it matches World multi-outcome events
// to Polymarket events, compares each World ask (after costs) with Polymarket's price, and logs outcomes where
// World is cheaper by at least MIN_EDGE. Alerts keep both rule texts so a person can check the wording before
// anything is traded, and record World's result once the market settles.
import {DatabaseSync} from 'node:sqlite';

export const DIVERGE_SERIES=['WXNBACHAMP','WXNFLCHAMP','WXNHLCHAMP','WXMLBCHAMP','WXEPLCHAMP','WXLIGCHAMP','WXSERIEACHAMP',
  'WXBUNDESLIGACHAMP','WXLIGUE1CHAMP','WXMLSCHAMP','WXF1DC','WXF1CC','WXFIFAWCW26','WXOSCARPIC','WXPRESNOM','WXPRESWIN',
  'WXFRPRES','WXTOPLLM','WXFEDTARGET','WXUSCONTROL','WXCAGOV','WXLAMAYOR','WXLARGESTCO','WXNHLCONF','WXIRANLEADER',
  'WXVENLEADER','WXSPOTIFYTOP','WXNOBELPEACE','WXMESENATE','WXNCSENATE','WXTXSENATE','WXNO1ALBUM','WXTOPGROSS'];
// Gaps above MAX_EDGE are almost always two different questions, so they are counted, not alerted.
export const MIN_EDGE=.08,MAX_EDGE=.4,MAX_POLY_SPREAD=.05,MIN_POLY_VOLUME=10000;
const STOP=new Set(['the','will','win','and','of','in','to','for','who','end','be']);
// Words that turn a winner market into a different question (nominee, qualify, ...).
const OTHER_QUESTION=/nomin|qualif|relegat|advance|top \d|make the playoffs|podium|finalist|runner|ballot|run for|announce|enter the race|primary/i;
export const legCost=a=>(a+.005)/.97+.01;
export const tokens=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9 ]/g,' ')
  .split(/\s+/).filter(w=>w&&!STOP.has(w));
const same=(a,b)=>a.length===b.length&&a.every(w=>b.includes(w));
const overlap=(a,b)=>{const B=new Set(tokens(b));return tokens(a).filter(w=>B.has(w)).length;};

// "edm" abbreviates "edmonton", "stl" abbreviates "st louis": same first letter, remaining letters in order.
const abbrev=(short,long)=>{const a=short.join(''),b=long.join('');if(!a)return !b;if(!b||a[0]!==b[0])return false;
  let i=0;for(const ch of b)if(ch===a[i])i++;return i===a.length;};
// Outcome match: identical token sets, or the same final word when that word is unique on both sides
// and the other words abbreviate each other ("EDM Oilers" = "Edmonton Oilers"; "AC Milan" never matches "Inter Milan").
export function matchOutcomes(worldTitles,polyTitles){
  const W=worldTitles.map(tokens),P=polyTitles.map(tokens),last=t=>t.at(-1);
  const uniq=(list,w)=>list.filter(t=>last(t)===w).length===1;
  return W.map(w=>{
    if(!w.length)return -1;
    let i=P.findIndex(p=>same(w,p));
    if(i<0&&uniq(W,last(w))){const j=P.findIndex(p=>p.length&&last(p)===last(w));
      if(j>=0&&uniq(P,last(w))&&abbrev(w.slice(0,-1),P[j].slice(0,-1)))i=j;}
    return i;
  });
}
function polyPrice(m){
  const bid=Number(m.bestBid),ask=Number(m.bestAsk);
  if(bid>0&&ask>0&&ask<1&&ask>=bid)return {mid:(bid+ask)/2,spread:ask-bid};
  const p=Number(JSON.parse(m.outcomePrices||'[]')[0]);
  return p>0&&p<1?{mid:p,spread:null}:null;
}
const rule=m=>{const f=r=>r?.template?r.template.replace(/\{(\w+)\}/g,(_,k)=>r.tokens?.[k]?.value??k):'';
  return (f(m.rulesPrimary)+' '+f(m.rulesSecondary)).trim().slice(0,800);};

export function createDivergence({file,getWorld,getPoly,clock=Date.now,series=DIVERGE_SERIES}){
  if(!file||typeof getWorld!=='function'||typeof getPoly!=='function')throw Error('Divergence needs a file and fetchers');
  const db=new DatabaseSync(file);
  db.exec(`CREATE TABLE IF NOT EXISTS scans(at INTEGER,events INTEGER,matched INTEGER,alerts INTEGER,errors INTEGER);
    CREATE TABLE IF NOT EXISTS alerts(ticker TEXT PRIMARY KEY,event TEXT,title TEXT,side TEXT,first_at INTEGER,last_at INTEGER,
      scans INTEGER,poly_event TEXT,poly_slug TEXT,poly_outcome TEXT,poly_mid REAL,poly_spread REAL,poly_volume REAL,
      world_ask REAL,edge REAL,max_edge REAL,first_ask REAL,first_poly REAL,world_rule TEXT,poly_rule TEXT,close_time INTEGER,
      result TEXT,checked_at INTEGER)`);
  const upsert=db.prepare(`INSERT INTO alerts(ticker,event,title,side,first_at,last_at,scans,poly_event,poly_slug,poly_outcome,poly_mid,
      poly_spread,poly_volume,world_ask,edge,max_edge,first_ask,first_poly,world_rule,poly_rule,close_time)
    VALUES(?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(ticker) DO UPDATE SET side=excluded.side,last_at=excluded.last_at,scans=scans+1,poly_mid=excluded.poly_mid,
      poly_spread=excluded.poly_spread,poly_volume=excluded.poly_volume,world_ask=excluded.world_ask,edge=excluded.edge,
      max_edge=max(max_edge,excluded.edge)`);
  let running=false,lastScan=null;

  async function scan(){
    if(running)return lastScan;running=true;
    const now=clock();let events=0,matched=0,alerts=0,errors=0,suspect=0;const seen=[];
    try{
      for(const s of series){
        let evs;try{evs=(await getWorld(`events?seriesTicker=${s}&status=active&limit=50`))?.events||[];}catch{errors++;continue;}
        for(const e of evs){
          if(!e.mutuallyExclusive)continue;
          let ms;try{ms=((await getWorld(`markets?eventTicker=${encodeURIComponent(e.ticker)}&limit=100`))?.markets||[])
            .filter(m=>m.status==='active'&&!m.result);}catch{errors++;continue;}
          if(ms.length<2)continue;events++;
          const q=String(e.title).replace(/[—–-]/g,' ');
          let pe;try{pe=(await getPoly(q))?.events||[];}catch{errors++;continue;}
          const cands=pe.filter(x=>!x.closed&&x.markets?.length>=2&&(OTHER_QUESTION.test(x.title)===OTHER_QUESTION.test(e.title)));
          let best=null;
          for(const c of cands){
            const open=c.markets.filter(m=>!m.closed),idx=matchOutcomes(ms.map(m=>m.title),open.map(m=>m.groupItemTitle||m.question));
            const hits=idx.filter(i=>i>=0).length;
            // The event pairing must hold for most World outcomes, not just one name.
            if(overlap(q,c.title)>=1&&hits>=Math.max(2,Math.ceil(ms.length*.5))&&(!best||hits>best.hits))best={c,open,idx,hits};
          }
          if(!best)continue;matched++;
          for(let k=0;k<ms.length;k++){
            const i=best.idx[k];if(i<0)continue;
            const m=ms[k],pm=best.open[i],p=polyPrice(pm);if(!p)continue;
            const vol=Number(pm.volume)||0;if(vol<MIN_POLY_VOLUME||(p.spread!=null&&p.spread>MAX_POLY_SPREAD))continue;
            // New Polymarket listings often show a ~50c placeholder for every outcome (seen in the backtest).
            const listed=Date.parse(pm.createdAt||pm.startDate||best.c.createdAt||best.c.startDate||'');
            if(Number.isFinite(listed)&&now-listed<24*3600000)continue;
            const ya=Number(m.yesAsk),na=m.noAsk==null?null:Number(m.noAsk);
            const legs=[];
            if(ya>0&&ya<1)legs.push(['yes',ya,p.mid-legCost(ya)]);
            if(na>0&&na<1)legs.push(['no',na,(1-p.mid)-legCost(na)]);
            const top=legs.sort((a,b)=>b[2]-a[2])[0];if(!top||top[2]<MIN_EDGE)continue;
            if(top[2]>MAX_EDGE){suspect++;continue;}
            alerts++;seen.push(m.ticker);
            upsert.run(m.ticker,e.ticker,m.title,top[0],now,now,best.c.title,best.c.slug||null,pm.groupItemTitle||pm.question,
              p.mid,p.spread,vol,top[1],top[2],top[2],top[1],p.mid,rule(m),String(best.c.description||'').slice(0,800),m.closeTime??null);
          }
        }
      }
      // Record World's result for alerts whose market has closed.
      for(const a of db.prepare('SELECT ticker FROM alerts WHERE result IS NULL AND (checked_at IS NULL OR checked_at<?)').all(now-6*3600000)){
        if(seen.includes(a.ticker))continue;
        try{const m=await getWorld('market/'+encodeURIComponent(a.ticker));
          db.prepare('UPDATE alerts SET result=?,checked_at=? WHERE ticker=?').run(m?.result||null,now,a.ticker);}catch{errors++;}
      }
    }finally{running=false;}
    db.prepare('INSERT INTO scans VALUES(?,?,?,?,?)').run(now,events,matched,alerts,errors);
    return lastScan={at:now,events,matched,alerts,errors,suspect};
  }
  function report(){
    const now=clock();
    const rows=db.prepare(`SELECT * FROM alerts ORDER BY (result IS NULL) DESC,last_at DESC,edge DESC LIMIT 50`).all();
    // Confirmed = seen in at least 2 scans; one-scan gaps were Polymarket glitches in the backtest.
    for(const r of rows)r.confirmed=r.scans>=2;
    const live=rows.filter(r=>r.result==null&&now-r.last_at<12*3600000);
    const settled=db.prepare(`SELECT count(*) n,sum((side='yes' AND result='yes') OR (side='no' AND result='no')) won,
      sum(CASE WHEN (side='yes' AND result='yes') OR (side='no' AND result='no') THEN 1 ELSE 0 END - (first_ask+.005)/.97-.01) profit
      FROM alerts WHERE result IN ('yes','no')`).get();
    return {at:now,minEdge:MIN_EDGE,lastScan:lastScan||db.prepare('SELECT * FROM scans ORDER BY at DESC LIMIT 1').get()||null,
      scans:db.prepare('SELECT count(*) n FROM scans').get().n,live,history:rows.filter(r=>!live.includes(r)).slice(0,20),settled};
  }
  return {scan,report,close:()=>db.close()};
}
