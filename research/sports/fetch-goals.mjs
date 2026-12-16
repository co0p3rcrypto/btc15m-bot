// Public, read-only: World soccer in-game 1-minute books and ESPN goal wallclocks. No credential or order.
// node research/sports/fetch-goals.mjs
import {existsSync,mkdirSync,readdirSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
const W='https://markets-api-proxy.world-xyz.workers.dev/api/v1',h={Origin:'https://world.xyz',Referer:'https://world.xyz/',Accept:'application/json'};
const SRC='research/data/sports/soccer',OUT='research/data/sports/goals';mkdirSync(OUT,{recursive:true});
const LG={WXEPL:'eng.1',WXLIG:'esp.1',WXBUNDESLIGA:'ger.1',WXSERIEA:'ita.1',WXLIGUE1:'fra.1',WXUCL:'uefa.champions',WXMLS:'usa.1'};
const get=async(u,o={})=>{for(let i=0;i<6;i++){try{const r=await fetch(u,{...o,signal:AbortSignal.timeout(25000)});if(r.ok)return r.json();if(r.status===404)return null;}catch{}await new Promise(r=>setTimeout(r,1500*2**i));}throw Error(u)};
const norm=s=>s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z ]/g,' ').split(/\s+/).filter(w=>w.length>2&&!['fc','cf','afc','club','de','the'].includes(w));
const like=(a,b)=>{const x=norm(a),y=new Set(norm(b));return x.some(w=>y.has(w));};
const boards=new Map();
async function board(lg,day){const k=lg+day;if(!boards.has(k))boards.set(k,(await get(`https://site.api.espn.com/apis/site/v2/sports/soccer/${lg}/scoreboard?dates=${day}`))?.events||[]);return boards.get(k);}
const todo=readdirSync(SRC).filter(f=>f.endsWith('.json')&&!existsSync(OUT+'/'+f));console.log('todo',todo.length);let n=0,matched=0;
async function work(){while(todo.length){const f=todo.shift();const g=JSON.parse(readFileSync(SRC+'/'+f));const lg=LG[g.series];
  const [home,away]=g.title.split(/\s+(?:vs\.?|v)\s+/i);let espn=null;
  for(const dd of [0,-86400,86400]){const day=new Date((g.kickoff+dd)*1000).toISOString().slice(0,10).replace(/-/g,'');
    espn=(await board(lg,day)).find(e=>Math.abs(Date.parse(e.date)/1000-g.kickoff)<=1800&&e.competitions?.[0]?.competitors?.some(c=>c.homeAway==='home'&&like(home,c.team.displayName)));if(espn)break;}
  let goals=null,score=null;
  if(espn){const s=await get(`https://site.api.espn.com/apis/site/v2/sports/soccer/${lg}/summary?event=${espn.id}`);
    goals=(s?.keyEvents||[]).filter(x=>x.scoringPlay).map(x=>({wall:Date.parse(x.wallclock)/1000,team:x.team?.displayName,type:x.type?.text,clock:x.clock?.displayValue}));
    score=espn.competitions[0].competitors.map(c=>({side:c.homeAway,team:c.team.displayName,score:+c.score}));matched++;}
  const books=[];if(goals?.length){for(const b of g.books){const hist=await get(`${W}/market/${b.ticker}/price-history?startTs=${g.kickoff}&endTs=${g.kickoff+150*60}&resolution=60`,{headers:h});
    books.push({ticker:b.ticker,title:b.title,result:b.result,yes:hist?.yes??null});}}
  writeFileSync(OUT+'/'+f+'.part',JSON.stringify({series:g.series,event:g.event,title:g.title,kickoff:g.kickoff,espn:espn?.id??null,score,goals,books}));renameSync(OUT+'/'+f+'.part',OUT+'/'+f);
  if(++n%100===0)console.log(n,'matched',matched);}}
await Promise.all(Array.from({length:3},work));console.log('done',n,'matched',matched);
