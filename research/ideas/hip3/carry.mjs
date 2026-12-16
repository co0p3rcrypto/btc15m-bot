// H1 (PREREG.md): cross-dex funding carry on Hyperliquid. Public info API only, read-only.
// node research/ideas/hip3/carry.mjs
import {writeFileSync,mkdirSync} from 'node:fs';
const post=b=>fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}).then(async r=>{if(!r.ok)throw Error(r.status);return r.json();});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const dexes=['',...(await post({type:'perpDexs'})).filter(Boolean).map(d=>d.name)];
const by={};
for(const dex of dexes){const [meta,ctx]=await post({type:'metaAndAssetCtxs',dex});
  meta.universe.forEach((u,i)=>{const c=ctx[i];if(!c||u.isDelisted)return;const base=u.name.includes(':')?u.name.split(':')[1]:u.name;
    (by[base]??=[]).push({coin:u.name,dex:dex||'main',vol:+c.dayNtlVlm,mark:+c.markPx});});}
const pairs=[];for(const [base,v] of Object.entries(by)){const ok=v.filter(x=>x.vol>=5e5);
  for(let i=0;i<ok.length;i++)for(let j=i+1;j<ok.length;j++)if(Math.abs(ok[i].mark/ok[j].mark-1)<=.02)pairs.push([base,ok[i],ok[j]]);}
console.log('pairs',pairs.length);
const now=Date.now(),from=now-90*864e5,hist={};
async function fh(coin){if(hist[coin])return hist[coin];let out=[],t=from;
  for(let k=0;k<10&&t<now;k++){let r;for(let a=0;a<5;a++){try{r=await post({type:'fundingHistory',coin,startTime:t});break;}catch{await sleep(2000*(a+1));}}
    if(!r?.length)break;out.push(...r);const last=r.at(-1).time;if(last<=t)break;t=last+1;await sleep(300);}
  return hist[coin]=new Map(out.map(x=>[Math.floor(x.time/3600e3),+x.fundingRate]));}
const WEEK=168,COST=.0028,res=[];
for(const [base,a,b] of pairs){const A=await fh(a.coin),B=await fh(b.coin);
  const hours=[...A.keys()].filter(h=>B.has(h)).sort((x,y)=>x-y);if(hours.length<3*WEEK)continue;
  const d=new Map(hours.map(h=>[h,A.get(h)-B.get(h)]));
  // Mondays 00:00 UTC (epoch hour 0 was Thursday; Monday = (h/24 + 4) % 7 === 1... use Date)
  for(let h=hours[0]+WEEK;h+WEEK<=hours.at(-1);h++){if(h%24||new Date(h*3600e3).getUTCDay()!==1)continue;
    const past=[],next=[];for(let k=1;k<=WEEK;k++){if(d.has(h-k))past.push(d.get(h-k));if(d.has(h+k-1))next.push(d.get(h+k-1));}
    if(past.length<WEEK*.9||next.length<WEEK*.9)continue;
    const pm=past.reduce((x,y)=>x+y,0)/past.length,sign=Math.sign(pm),annual=Math.abs(pm)*24*365;
    if(annual<.20)continue;
    const realised=sign*next.reduce((x,y)=>x+y,0)*(WEEK/next.length);
    res.push({base,short:sign>0?a.coin:b.coin,long:sign>0?b.coin:a.coin,week:new Date(h*3600e3).toISOString().slice(0,10),trailingPctYr:+(annual*100).toFixed(1),realisedPctWeek:+(realised*100).toFixed(3),netPctWeek:+((realised-COST)*100).toFixed(3)});}
}
const weeks=[...new Set(res.map(r=>r.week))].sort(),wk=weeks.map(w=>{const x=res.filter(r=>r.week===w);return x.reduce((s,r)=>s+r.netPctWeek,0)/x.length;});
const m=a=>a.reduce((x,y)=>x+y,0)/a.length,sd=a=>{const u=m(a);return Math.sqrt(a.reduce((x,y)=>x+(y-u)**2,0)/(a.length-1));};
const half=Math.floor(weeks.length/2),h1=res.filter(r=>weeks.indexOf(r.week)<half),h2=res.filter(r=>weeks.indexOf(r.week)>=half);
const out={pairs:pairs.length,pairWeeks:res.length,weeks:weeks.length,firstWeek:weeks[0],meanNetPctWeek:m(res.map(r=>r.netPctWeek)),
  tWeekClustered:wk.length>1?m(wk)/(sd(wk)/Math.sqrt(wk.length)):null,half1:h1.length?m(h1.map(r=>r.netPctWeek)):null,half2:h2.length?m(h2.map(r=>r.netPctWeek)):null,
  negativeShare:res.filter(r=>r.realisedPctWeek<0).length/res.length,meanTrailingPctYr:m(res.map(r=>r.trailingPctYr)),meanRealisedPctYr:m(res.map(r=>r.realisedPctWeek))*52};
out.pass=out.pairWeeks>=20&&out.meanNetPctWeek>0&&out.tWeekClustered>2.4&&out.half1>0&&out.half2>0;
console.log(out);const top={};for(const r of res){(top[r.base]??=[]).push(r.netPctWeek);}
console.table(Object.entries(top).map(([k,v])=>({asset:k,weeks:v.length,meanNetPctWeek:+m(v).toFixed(3)})).sort((a,b)=>b.weeks-a.weeks).slice(0,15));
mkdirSync('research/ideas/hip3',{recursive:true});writeFileSync('research/ideas/hip3/result.json',JSON.stringify({...out,rows:res},null,1));
