// Pre-registration 3: old shadow-eval short-only profiles (T1, T2, H1; T0 reference) priced at real
// World prices. node research/shortonly.mjs
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import zlib from 'node:zlib';
import {createRequire} from 'node:module';
import {account} from '../p61.mjs';
const q=createRequire(import.meta.url)('../quant-core.cjs');
const DAY=86400,WEEK=7*DAY,W=WEEK*1000,LIMIT=1.25,sum=x=>x.reduce((a,b)=>a+b,0);
const gz=f=>JSON.parse(zlib.gunzipSync(readFileSync(f))).rows;
const raw=new Map();
for(const f of ['research/data/coinbase-summer.json.gz','../Spotter-T3/research/audit/data/coinbase-btcusd-1m.json.gz'])
  if(existsSync(f))for(const [t,low,high,open,close,volume] of gz(f))raw.set(t,{time:t,open,high,low,close,volume});
const bars=[...raw.values()].sort((a,b)=>a.time-b.time);
const index=new Map(bars.map((b,i)=>[b.time,i]));
const closes=bars.map(b=>b.close);
const ema9=q.calcEMA(closes,9),ema21=q.calcEMA(closes,21),ema50=q.calcEMA(closes,50),rsi=q.calcRSISeries(closes,14);
const archive=(await import('../../Spotter-T3/research/audit/rows.mjs')).inputs;
const periods=[{key:'oos',label:'15 Jun – 14 Sep 2026 (primary, unseen)',start:Date.UTC(2026,5,15,8,30)/1000,
                 strikes:JSON.parse(readFileSync('research/data/strikes-oos.json'))},
               {key:'is',label:'14 Sep – 14 Dec 2026 (reported only)',start:1789374600,
                 strikes:Object.fromEntries(archive.contracts.map(c=>[c.t,c.strike]))}];
const profiles={T1:{timing:'turbo',minutes:[2,3,4,6],side:'short'},T2:{timing:'turbo',minutes:[2,3,4,6],side:'short',skipExpand:true},
  H1:{timing:'hyper',minutes:[3,5,8],side:'short'},T0:{timing:'turbo',minutes:[2,3,4,6],side:'both',reference:true}};
const results=[];
for(const p of periods){
  const out=JSON.parse(readFileSync(`research/data/world-${p.key}.json`)),w1raw=JSON.parse(readFileSync(`research/data/world1s-${p.key}.json`));
  const yesAt=(t,s)=>{const b64=w1raw[t];if(!b64)return NaN;const b=Buffer.from(b64,'base64'),a=new Int16Array(b.buffer,b.byteOffset,601);
    for(let k=0;k<=3;k++)if(a[s-k]>0)return a[s-k]/1e4;return NaN;};
  const replays=Object.fromEntries(Object.entries(profiles).map(([id,P])=>[id,q.createOosReplay(P.timing,{sideMode:P.side})]));
  const signals=Object.fromEntries(Object.keys(profiles).map(id=>[id,[]]));
  let gated={};
  for(let wk=0;wk<13;wk++){
    const ws=p.start+wk*WEEK,train=bars.filter(b=>b.time>=ws-28*DAY&&b.time<ws),models={};
    for(const timing of ['turbo','hyper']){
      models[timing]=q.runWalkForwardTrainOnBars(train,timing,null,{sideMode:'both',biasAlignment:false,minRemMins:5,maxShareCents:70});
      if(!models[timing])throw Error('training failed '+timing+' week '+wk);
    }
    console.log(p.key,'week',wk+1,'trained');
    for(let t=ws;t<ws+WEEK;t+=900){
      const strike=p.strikes[t],o=out[t];if(!(strike>0)||!o)continue;
      for(const m of [2,3,4,5,6,8]){
        const idx=index.get(t+m*60-60);if(idx===undefined||idx<60)continue;
        const f=q.computeSharedFeatures(bars,idx,strike,15-m,null,null,ema9,ema21,ema50,rsi);if(!f)continue;
        const sp={...f,windowTime:t,remMins:15-m,ptb:strike,close:f.cur.close,actualUp:o.up};
        for(const [id,P] of Object.entries(profiles)){
          if(!P.minutes.includes(m))continue;
          if(P.skipExpand&&sp.regime==='EXPAND')continue;
          const model=models[P.timing],prob=q.scoreFeaturesProb(f.votes,f.contFeatures,model,f.regime).prob;
          const hit=replays[id].first(sp,prob,model.calConfig);if(!hit)continue;
          gated[id]=(gated[id]||0)+1;
          const side=hit.dir==='LONG'?'UP':'DOWN',yes=yesAt(t,m*60+7);
          signals[id].push({t,m,side,yes,modeled:hit.cost,up:o.up,settled:o.settled,regime:sp.regime});
        }
      }
    }
  }
  for(const [id,P] of Object.entries(profiles)){
    const sig=signals[id];
    const make=extra=>sig.filter(s=>s.yes>0).map(s=>({at:(s.t+s.m*60+7)*1000,win:s.t*1000,side:s.side,reason:'eligible',
      price:((s.side==='UP'?s.yes:1-s.yes)+.01+extra/100)/.97,label:{side:s.up?'UP':'DOWN',finalized:true,settledAt:s.settled*1000}}))
      .filter(r=>r.price>=.15&&r.price<=.70);
    const start=p.start*1000,end=start+13*W,g=[];
    const {recent,...a}=account(make(0),start,end,Infinity,LIMIT,(r,x)=>g.push(x));
    const c1=account(make(1),start,end,Infinity,LIMIT);
    const mean=c1.pnl/13,sd=Math.sqrt(sum(c1.weekly.map(v=>(v-mean)**2))/12)||1e-9,top=g.filter(x=>x>0).sort((x,y)=>y-x);
    const priced=sig.filter(s=>s.yes>0),real=priced.map(s=>s.side==='UP'?s.yes:1-s.yes);
    const r={period:p.label,key:p.key,profile:id,reference:!!P.reference,signals:sig.length,
      winRate:priced.length?sum(priced.map(s=>+((s.side==='UP')===s.up)))/priced.length:null,
      modeledCost:priced.length?sum(priced.map(s=>s.modeled))/priced.length:null,worldPrice:real.length?sum(real)/real.length:null,
      wins:a.wins,losses:a.losses,trades:a.trades,mean:a.pnl/13,c1:mean,t1:mean/(sd/Math.sqrt(13)),drawdown:a.drawdown,
      losing:a.weekly.filter(x=>x<0).length,ex5:(a.pnl-sum(top.slice(0,5)))/13,weekly:a.weekly};
    r.pass=p.key==='oos'&&!r.reference?r.t1>2.4&&r.c1>0&&r.ex5>0:null;
    results.push(r);
    console.log(p.key,id.padEnd(3),`signals ${r.signals} hit ${(r.winRate*100).toFixed(1)}% modeled cost ${(r.modeledCost*100).toFixed(1)}¢ World price ${(r.worldPrice*100).toFixed(1)}¢ | ${r.wins}W/${r.losses}L net ${r.mean.toFixed(2)}/wk +1c ${r.c1.toFixed(2)} t ${r.t1.toFixed(2)} ex5 ${r.ex5.toFixed(2)}`,r.pass===null?'':r.pass?'PASS':'fail');
  }
}
writeFileSync('backtestshort.json',JSON.stringify({tier:'chart_proxy',prereg:'research/PREREG-EDGE.md#pre-registration-3',limit:LIMIT,
  source:'Spotter-T3/research/shadow-eval.mjs',results},(_,v)=>typeof v==='number'?+v.toFixed(5):v)+'\n');
