// Forward paper experiments only. No wallet, orders, or write access to the paper ledger.
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {tickerAt} from '../../world-quotes.mjs';
import {generate,direction,describe,space} from './generator.mjs';
import history from './history.json' with {type:'json'};
const risk=1010000,initial=23500000,day=86400000,week=7*day;
export function fresh(start){
 const rules=[];
 for(const k of [300,420])for(const look of [15,30,60])for(const gap of [3,6])for(const follow of [true,false]){
  rules.push({k,look,gap,follow,cash:initial,peak:initial,dd:0,wins:0,n:0,refused:0,blocked:0,loss:0,day:-1,weekly:[],open:[]});
 }
 return {start,next:start,k:300,rules,events:[],checks:0,missing:0,eligible:0};
}
export function features(book,t,k,h){
 const mids={};
 for(const s of [k-120,k-90,k-60,k-45,k-30,k-15,k,k+5]){
  const b=book(t,s);
  if(b&&b.spread>=0&&b.spread<=.06&&b.mid>0&&b.mid<1)mids[s]=Math.round(b.mid*10000);
 }
 return {mids,spread:Math.round(book(t,k)?.spread*10000),before:Math.round(book(t,k-15)?.spread*10000),yes:h.yesMint,no:h.noMint};
}
function event(s,time,message){
 s.events.unshift({time,message});s.events.length=Math.min(30,s.events.length);
}
function advanceDay(r,at){
 const today=Math.floor(at/day);
 if(today!==r.day){r.day=today;r.loss=0}
}
export function observe(s,get,now){
 const {next:t,k}=s,step='BTC/'+t+'/'+k;
 if(now<(t+k+35)*1000)return false;
 const signal=get('signal/'+step),f=signal?.research;
 let intents=0,accepted=0;
 s.checks++;
 const usable=f&&(!signal.reason||signal.reason==='missing inputs')&&!signal.o;
 if(!usable&&!signal?.o&&signal?.reason!=='already attempted')s.missing++;
 if(usable&&Number.isSafeInteger(signal.ready)&&signal.ready>=(t+k+6)*1000&&signal.ready<=(t+k+11)*1000){
  s.eligible++;
  const m=f.mids[k],u=f.mids[k+5];
  for(const r of s.rules){
   if(r.k!==k||!(m>=3000&&m<=7000&&u>=3000&&u<=7000))continue;
   if(r.id&&(t<r.born||t>=r.until))continue;
   const d=r.id?direction(r,f):m-f.mids[k-r.look];
   if(r.id?!d:(!(Math.abs(d)>=100*r.gap)||d*(u-m)<0))continue;
   intents++;
   const side=(r.id?d>0:(d>0)===r.follow)?'yes':'no',q=get('quote/'+step+'/'+side),target=(t+k+11)*1000;
   if(!q||q.control!==true||q.accepted!==false||q.captureVersion!==2||!q.valid||q.a!=='BTC'||q.t!==t||q.side!==side||
    !q.mint||q.mint!==f[side]||q.target!==target||!(q.begin>=target&&q.begin<=target+4000&&q.received>=q.begin&&q.received<=target+4000&&q.received<=(t+600)*1000)||
    !(q.ts>=t+k+5&&q.received-q.ts*1000<=4000&&q.ts*1000<=q.bookAt+250&&q.ask*q.qty>=1&&q.ask<=.70)||
    !Number.isSafeInteger(q.min)||q.worst!==1e6/q.min||!(q.worst>=.15&&q.worst<=.70)){r.refused++;continue}
   advanceDay(r,q.received);
   const reserved=(r.open.length+1)*risk;
   if(r.cash<reserved||r.loss+reserved>5000000){r.blocked++;continue}
   r.open.push({t,side,mint:q.mint,min:q.min});accepted++;
  }
 }
 event(s,now,'BTC minute '+k/60+' · '+(!signal?'missing checkpoint':(!usable&&signal.reason)|| (signal.o?'reserved by paper strategy':intents+' signals · '+accepted+' qualifying quotes')));
 s.next+=k===420?900:0;s.k=k===300?420:300;
 return true;
}
export function settle(s,t,m,now){
 if(now<(t+960)*1000||m?.status!=='finalized'||m.ticker!==tickerAt('WXBTC15M',t*1000).ticker||m.openTime!==t||m.closeTime!==t+900||!['yes','no'].includes(m.result))return false;
 const rows=s.rules.filter(r=>r.open.some(o=>o.t===t));
 if(!rows.length)return false;
 for(const r of rows){
  const o=r.open.find(x=>x.t===t);
  if(m.accounts?.[cashMint]?.[o.side+'Mint']!==o.mint)return false;
 }
 for(const r of rows){
  const o=r.open.find(x=>x.t===t),win=m.result===o.side;
  advanceDay(r,now);
  const delta=(win?o.min:0)-risk;
  if(win)r.wins++;else r.loss+=risk;
  r.n++;r.cash+=delta;r.peak=Math.max(r.peak,r.cash);r.dd=Math.max(r.dd,r.peak-r.cash);
  if(r.id){
   const phase=r.phases[Number(t>=r.born+28*86400)];
   phase.n++;phase.net+=delta;
   if(delta>0){r.best.push(delta);r.best.sort((a,b)=>b-a);r.best.length=Math.min(5,r.best.length)}
  }
  const i=Math.floor((now-(r.born??s.start)*1000)/week);
  r.weekly[i]=(r.weekly[i]||0)+delta;
  r.open=r.open.filter(x=>x.t!==t);
 }
 event(s,now,'BTC finalized · '+rows.length+' rule outcomes scored');return true;
}
const cashMint='CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH';
export function startSearch(dir,get,market){
 const db=new DatabaseSync(join(dir,'research-forward.sqlite'));
 db.exec('CREATE TABLE IF NOT EXISTS search (id INTEGER PRIMARY KEY, body TEXT NOT NULL)');
 db.exec('CREATE TABLE IF NOT EXISTS experiments (id TEXT PRIMARY KEY, body TEXT NOT NULL)');
 const archive=db.prepare('INSERT OR IGNORE INTO experiments VALUES(?,?)');
 const save=db.prepare('INSERT OR REPLACE INTO search VALUES(1,?)');
 const s=JSON.parse(db.prepare('SELECT body FROM search WHERE id=1').get()?.body??'null')??fresh(Math.ceil((Date.now()/1000-299)/900)*900);
 let busy=false,dirty=true,last=0,failed=false,attempted=0,cursor=0;
 async function tick(){
  if(busy)return;
  busy=true;
  try{
   const now=Date.now();
   if(generate(s,now,(rule,promising)=>archive.run(rule.id,JSON.stringify({rule,promising}))))dirty=true;
   for(let i=0;i<48&&observe(s,get,now);i++)dirty=true;
   const due=[...new Set(s.rules.flatMap(r=>r.open.map(o=>o.t)))].filter(t=>now>=(t+960)*1000);
   if(due.length&&now-attempted>=60000){
    attempted=now;dirty=true;
    const t=due[cursor++%due.length];
    try{if(!settle(s,t,await market('BTC',t),Date.now()))event(s,now,'Waiting for verified settlement')}
    catch{event(s,now,'Settlement unavailable · retry pending')}
   }
   if(dirty){save.run(JSON.stringify(s));dirty=false}
   last=Date.now();failed=false;
  }catch{failed=true}finally{busy=false}
 }
 const timer=setInterval(tick,15000);void tick();
 return {stop:()=>{clearInterval(timer);db.close()},snapshot(){
  const weeks=Math.max(0,Math.floor((Date.now()-s.start*1000)/week));
  const g=s.generator;
  const generator=g&&{count:g.count,closed:g.closed,next:g.count<space?g.next:null,space,recent:g.recent,parents:g.parents.map(p=>p.id)};
  return {generator,start:s.start,next:s.next+s.k+35,last,failed,checks:s.checks,missing:s.missing,eligible:s.eligible,events:s.events,history,weeks,
   rules:s.rules.map(r=>{
    const {k,look,gap,follow,n,wins,refused,blocked,cash,dd,open,weekly,id,parent,born,until}=r;
    const complete=id?Math.max(0,Math.floor((Date.now()-born*1000)/week)):weeks;
    return {k,look,gap,follow,n,wins,refused,blocked,net:(cash-initial)/1e6,dd:dd/1e6,pending:open.length,
     id,parent,born,until,name:id?describe(r):undefined,phases:r.phases?.map(p=>({n:p.n,net:p.net/1e6})),
     weekly:Array.from({length:complete},(_,i)=>(weekly[i]||0)/1e6)};
   })};
 }};
}
