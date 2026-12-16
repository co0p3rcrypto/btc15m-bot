// What every payout-floor fill (at +5 s) would have made at its displayed depth, capped at $10 per leg.
// Diagnostic only: displayed quantity cannot prove a fill, and the two legs are not atomic.
// Sources: floor-events.json (BTC 60+15), floors3.json (BTC 60+5), floors2.json (alts 60+15), floors4.json (alts 60+5).
// node research/books/floor-depth.mjs
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {loadBook,readData,outcomes,indexed} from './archive.mjs';
const box=readData('world-box.json'),L=outcomes(),legCost=a=>(a+.005)/.97+.01,CAP=10,rows=[];
const read=f=>JSON.parse(readFileSync(f));
const cached=(series,t,start,n)=>indexed(JSON.parse(gunzipSync(readFileSync('research/data/history/'+series+'/'+t+'.json.gz'))).book,start,n);
// Size the valid pairing at second k: shares = min(both ask quantities, $CAP per leg).
function sized(a,b,lowIsFirst,pay,expect){
  if(!a||!b)return null;
  const l1=lowIsFirst?a.yes:b.yes,l2=lowIsFirst?b.no:a.no,c=legCost(l1.ask)+legCost(l2.ask);
  if(c>=1||(expect!=null&&Math.abs(pay-c-expect)>1e-6))return null;
  const shares=Math.min(l1.askQty,l2.askQty,CAP/l1.ask,CAP/l2.ask);
  return {shares,capital:shares*c,profit:shares*(pay-c),perShare:pay-c};
}
const add=(src,t,x)=>{if(x)rows.push({src,t,...x});};
for(const e of read('research/books/floor-events.json').events.filter(e=>e.profit5!=null)){
  const h=e.hour,t=h+2700,k=e.s+5;
  add('BTC 60+15',h,sized(loadBook('WXBTC60M',h,2700,600)[k],loadBook('WXBTC15M',t,0,600)[k],box.WXBTC60M[h].open<L.get(t).open,e.pay,e.profit5));
}
for(const e of read('research/books/floors3.json').floors.hourFloor.list.filter(e=>e.profit5!=null)){
  const h=e.t,k=e.second-3300+5;
  add('BTC 60+5',h,sized(loadBook('WXBTC60M',h,3300,300)[k],loadBook('WXBTC5M',h+3300,0,300)[k],box.WXBTC60M[h].open<box.WXBTC5M[h+3300].open,e.pay,e.profit5));
}
// Alt events record profit5 for the pairing valid from strikes; recover it as the pairing that reproduces profit5.
const alt=(file,label,outer,inner)=>{if(!existsSync(file))return;
  for(const [coin,v] of Object.entries(read(file).coins))for(const e of v.events.filter(e=>e.profit5!=null)){
    const [O,I,k]=outer(coin,e),a=O[k],b=I[k];
    add(coin+' '+label,e.hour,sized(a,b,true,e.pay,e.profit5)??sized(a,b,false,e.pay,e.profit5));
  }};
alt('research/books/floors2.json','60+15',(coin,e)=>[cached('WX'+coin+'60M',e.hour,e.hour+2730,580),cached('WX'+coin+'15M',e.hour+2700,e.hour+2730,580),e.second-30+5]);
alt('research/books/floors4.json','60+5',(coin,e)=>[cached('WX'+coin+'60M-end',e.hour,e.hour+3300,300),cached('WX'+coin+'5M',e.hour+3300,e.hour+3300,300),e.second-3300+5]);
rows.sort((a,b)=>a.t-b.t);
const by={},week={},OCT=1790812800;
for(const r of rows){by[r.src]=(by[r.src]||0)+r.profit;const w=new Date((r.t-((r.t-1785542400)%604800+604800)%604800)*1000).toISOString().slice(0,10);week[w]=(week[w]||0)+r.profit;}
const total=rows.reduce((a,r)=>a+r.profit,0),since=rows.filter(r=>r.t>=OCT);
const out={note:'Displayed depth at the +5 s fill second, capped at $'+CAP+' per leg. Not proof of fills; legs not atomic.',fills:rows.length,total,
  sinceOct:{fills:since.length,total:since.reduce((a,r)=>a+r.profit,0)},maxCapital:Math.max(...rows.map(r=>r.capital)),bySource:by,byWeek:week,last:rows.at(-1)?.t??null,rows};
writeFileSync('research/books/floor-depth.json',JSON.stringify(out,null,1));
console.log({fills:out.fills,total:+total.toFixed(2),sinceOct:{fills:since.length,total:+out.sinceOct.total.toFixed(2)},maxCapital:+out.maxCapital.toFixed(2),
  last:new Date(out.last*1000).toISOString().slice(0,10)});
console.log(Object.fromEntries(Object.entries(by).map(([k,v])=>[k,+v.toFixed(2)])));
