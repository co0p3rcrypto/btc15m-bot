// Historical Grade A calls rebuilt from the bot's own code (quant-core features, walk-forward
// trainer, regime gate and computeGradeForSignal logic), retrained every week on the previous
// 28 days of closed Coinbase BTC-USD minute bars. Bars only: live order-book and websocket
// flow inputs do not exist historically, as in the original archive.
// node research/gradeA-hist.mjs <oos|is>   → research/data/gradeA-<period>.json
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import zlib from 'node:zlib';
import {createRequire} from 'node:module';
const q=createRequire(import.meta.url)('../quant-core.cjs');
const period=process.argv[2]||'oos';
const MINUTES=(process.env.MINUTES||'2,3,4,6').split(',').map(Number),SUFFIX=process.env.MINUTES?'-all':'';
const START={oos:Date.UTC(2026,5,15,8,30)/1000,is:1789374600}[period];
const DAY=86400,WEEK=7*DAY;
const gz=f=>JSON.parse(zlib.gunzipSync(readFileSync(f))).rows;
const raw=new Map();
for(const f of ['research/data/coinbase-summer.json.gz','../Spotter-T3/research/audit/data/coinbase-btcusd-1m.json.gz'])
  if(existsSync(f))for(const [t,low,high,open,close,volume] of gz(f))raw.set(t,{time:t,open,high,low,close,volume});
const bars=[...raw.values()].sort((a,b)=>a.time-b.time);
const index=new Map(bars.map((b,i)=>[b.time,i]));
const closes=bars.map(b=>b.close);
const ema9=q.calcEMA(closes,9),ema21=q.calcEMA(closes,21),ema50=q.calcEMA(closes,50),rsi=q.calcRSISeries(closes,14);
const strikes=period==='oos'?JSON.parse(readFileSync('research/data/strikes-oos.json')):
  Object.fromEntries((await import('../../Spotter-T3/research/audit/rows.mjs')).inputs.contracts.map(c=>[c.t,c.strike]));
const world=JSON.parse(readFileSync(`research/data/world-${period}.json`));
const prof='turbo';
// computeGradeForSignal from bot.mjs with state replaced by the weekly model and replayed loss memory.
function grade(model,losses,feat,remMins,ptb,nowMs){
  const {prob}=q.scoreFeaturesProb(feat.votes,feat.contFeatures,model,feat.regime);
  const modelUpProb=q.clamp(Math.round(prob*100),6,94),direction=modelUpProb>=50?'LONG':'SHORT';
  let bull=0,bear=0;for(const x of feat.confluences){if(x.vote===1)bull++;else if(x.vote===-1)bear++;}
  const dominantHits=Math.max(bull,bear),netMargin=dominantHits-Math.min(bull,bear);
  const cfg=(model.calConfig&&(direction==='LONG'?model.calConfig.up:model.calConfig.dn))||{p:.54,margin:1,ema:'any',ptbZ:.35};
  const rAdj=q.regimeGateAdjust(model.calConfig,feat,direction);
  const lossDz=q.regimeLossDz(losses,feat.regime,direction,nowMs);
  const dynPtbZ=Math.max(.02,(cfg.ptbZ||.14)+rAdj.dz+lossDz)+q.gateDynamicZ(prof,feat.timeProgress);
  const ptbDirOk=direction==='LONG'?(feat.ptbZ>=dynPtbZ&&feat.cur.close>ptb):(feat.ptbZ<=-dynPtbZ&&feat.cur.close<ptb);
  const emaOk=cfg.ema==='any'?true:cfg.ema==='trend'?(direction==='LONG'?feat.cur.close>feat.e50:feat.cur.close<feat.e50)
    :(direction==='LONG'?feat.cur.close<feat.e50:feat.cur.close>feat.e50);
  const gate0=q.computeRegimeGate(feat,direction,prof);
  const armed=!(rAdj.blocked&&gate0.armed)&&gate0.armed;
  const A=dominantHits>=4&&netMargin>=1&&Math.abs(modelUpProb-50)>=q.gateProbConvictionFloor(prof,feat.timeProgress,rAdj.dp)*100&&
    feat.reversals<6&&emaOk&&ptbDirOk&&armed;
  return {A,direction,modelUpProb,regime:feat.regime};
}
const OFF=[2,3,4,6].flatMap(m=>[m*60+7,m*60+7-60]);
const calls=[],weeks=[];
let losses=null;const pending=[];
for(let w=0;w<13;w++){
  const ws=START+w*WEEK;
  const train=bars.filter(b=>b.time>=ws-28*DAY&&b.time<ws);
  const t0=Date.now();
  const res=q.runWalkForwardTrainOnBars(train,prof,null,{sideMode:'both'});
  if(!res)throw Error('training failed week '+w);
  const model={...res};
  weeks.push({start:ws,bars:train.length,oosWinPct:res.oosWinPct,seconds:(Date.now()-t0)/1000});
  console.log(period,'week',w+1,'trained on',train.length,'bars in',((Date.now()-t0)/1000).toFixed(0)+'s','oos',res.oosWinPct);
  for(let t=ws;t<ws+WEEK;t+=900){
    const strike=strikes[t],wd=world[t];
    if(!(strike>0)||!wd)continue;
    let armedCall=null;
    for(const m of MINUTES){
      const now=t+m*60;
      while(pending.length&&pending[0].settled<=now){const p=pending.shift();losses=q.updateRegimeLossAdj(losses,p.regime,p.win,p.dir,p.settled*1000);}
      const idx=index.get(now-60);
      if(idx===undefined||idx<60)continue;
      const feat=q.computeSharedFeatures(bars,idx,strike,15-m,null,null,ema9,ema21,ema50,rsi);
      if(!feat)continue;
      const g=grade(model,losses,feat,15-m,strike,(now+8)*1000);
      if(!g.A)continue;
      const i60=index.get(now-120);
      calls.push({t,minute:m,dir:g.direction,prob:g.modelUpProb,regime:g.regime,
        spot:bars[idx].close,spot60:i60===undefined?null:bars[i60].close,
        yes:wd.p[OFF.indexOf(m*60+7)],prev:wd.p[OFF.indexOf(m*60+7-60)],up:wd.up,settled:wd.settled});
      armedCall??={regime:g.regime,dir:g.direction,win:(g.direction==='LONG')===wd.up,settled:wd.settled};
    }
    if(armedCall){pending.push(armedCall);pending.sort((a,b)=>a.settled-b.settled);}
  }
}
writeFileSync(`research/data/gradeA-${period}${SUFFIX}.json`,JSON.stringify({period,start:START,weeks,calls}));
console.log(period,'Grade A checkpoints',calls.length,'windows',new Set(calls.map(c=>c.t)).size);
