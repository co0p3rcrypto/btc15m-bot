// Replay of PREREG.md variants with protocol 9 economics. Design first; later only for design-screen finalists.
// node research/ideas/extdata/score.mjs
import {readFileSync,writeFileSync} from 'node:fs';
import {START,SPLIT,END,intent,score,screen,originalPass,serialize} from '../../books/ledger.mjs';
import {loadBook,outcomes,quality} from '../../books/archive.mjs';
const F=JSON.parse(readFileSync('research/data/extdata/features-all.json')),labels=outcomes(),q=quality();
const V=[
  {name:'CB premium 5% tails s60',s:60,side:(x,m)=>x.dprem15==null?null:x.dprem15>=0.501381?'yes':x.dprem15<=-0.482938?'no':null},
  {name:'CB premium quintiles s60',s:60,side:(x,m)=>x.dprem15==null?null:x.dprem15>=0.248936?'yes':x.dprem15<=-0.250606?'no':null},
  {name:'account LS fade s60',s:60,side:(x,m)=>x.dacctls60==null?null:x.dacctls60<=-0.0189768?'yes':x.dacctls60>=0.0203468?'no':null},
  {name:'DVOL rich favourite s300',s:300,side:(x,m)=>x.ivrv30==null||x.ivrv30<0.891281||m==null||m===.5?null:m>.5?'yes':'no'},
];
function rows(a,b){
  const R=Object.fromEntries(V.map(v=>[v.name,[]])),ref=Object.fromEntries(V.map(v=>[v.name,0]));
  for(let t=a;t<b;t+=900){
    const x=F[t];if(!x)continue;let bk=null;
    for(const v of V){
      bk??=loadBook('WXBTC15M',t,0,320,q);
      const side=v.side(x,bk[v.s]?.mid??null);if(!side)continue;
      const it=intent(bk,v.s,side);if(!it){ref[v.name]++;continue;}
      const l=labels.get(t);R[v.name].push({t,...it,up:l.up,settled:l.settled});
    }
  }
  return {R,ref};
}
const f=x=>(x>=0?'+':'')+x.toFixed(3);
const show=(tag,n,r)=>{const {base:b,stress:s,slow:w}=r;console.log(tag,n.padEnd(26),'fills',b.trades,'won',b.wins,'avgPx',(b.averagePrice??0).toFixed(3),'wk base',f(b.mean),'+1¢',f(s.mean),'10s',f(w.mean),'ex5',f(b.ex5),'t+1¢',s.t.toFixed(2),'p',s.signP);};
const D=rows(START,SPLIT);
const design=V.map(v=>({name:v.name,refusedIntent:D.ref[v.name],signals:D.R[v.name].length,design:score(D.R[v.name],START,SPLIT)}));
for(const x of design)show('DESIGN',x.name,x.design);
const finalists=design.filter(x=>screen(x.design)).sort((a,b)=>b.design.stress.t-a.design.stress.t).slice(0,3);
console.log('finalists',finalists.map(x=>x.name));
let later=[];
if(finalists.length){
  const L=rows(SPLIT,END);
  later=finalists.map(x=>{const test=score(L.R[x.name],SPLIT,END);const pass=originalPass(test)&&test.base.ex5>0&&test.stress.signP<=.05/4;show('LATER',x.name,test);console.log(' ->',pass?'PASS':'fail');return {name:x.name,test,pass};});
}
writeFileSync('research/ideas/extdata/results.json',serialize({prereg:'research/ideas/extdata/PREREG.md',quality:q,design,finalists:finalists.map(x=>x.name),later}));
