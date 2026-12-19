// Pure rule grammar. No generated code, external services or execution hooks.
const day=86400,bank=23500000;
const choices={
 k:[300,420],pattern:['turn','acceleration','breakout','pullback','drift'],
 look:[15,30,45,60],gap:[2,3,4,5,6,7,8],follow:[true,false],
 filter:['near even','off center','tight spread','narrowing','quiet start','any'],
 confirm:['hold','advance','pause']
};
const fields=Object.keys(choices);
export const space=Object.values(choices).reduce((n,v)=>n*v.length,1);
const key=r=>fields.map(f=>choices[f].indexOf(r[f])).join('.');
function decode(n){
 const r={};
 for(const [f,v] of Object.entries(choices)){r[f]=v[n%v.length];n=Math.floor(n/v.length)}
 return r;
}
export function describe(r){
 return 'M'+r.k/60+' · '+(r.follow?'Follow':'Fade')+' '+r.pattern+' '+r.look+'s / '+r.gap+'pt · '+r.filter+' · '+r.confirm;
}
export function direction(r,f){
 const {k,look,pattern,filter,confirm}=r,m=f.mids[k],u=f.mids[k+5],a=f.mids[k-look],b=f.mids[k-2*look];
 if(![m,u,a,b].every(Number.isFinite)||m<3000||m>7000||u<3000||u>7000)return 0;
 const d=m-a,prior=a-b,threshold=r.gap*100;
 if(filter==='near even'&&Math.abs(m-5000)>700)return 0;
 if(filter==='off center'&&Math.abs(m-5000)<=700)return 0;
 if(filter==='tight spread'&&!(Number.isFinite(f.spread)&&f.spread<=200))return 0;
 if(filter==='narrowing'&&!(Number.isFinite(f.spread)&&Number.isFinite(f.before)&&f.spread<=f.before-100))return 0;
 if(filter==='quiet start'&&!(Math.abs(f.mids[k-120]-f.mids[k-90])<=150))return 0;
 let sign=Math.sign(d);
 switch(pattern){
  case 'turn':if(!(prior*d<0&&Math.abs(prior)>=threshold&&Math.abs(d)>=threshold))return 0;break;
  case 'acceleration':if(!(prior*d>0&&Math.abs(d)-Math.abs(prior)>=threshold))return 0;break;
  case 'breakout':if(!(Math.abs(a-5000)<=200&&Math.abs(m-5000)>=threshold+200))return 0;break;
  case 'pullback':if(!(prior*d<0&&Math.abs(prior)>=threshold&&Math.abs(d)>=100&&Math.abs(d)<Math.abs(prior)))return 0;sign=-sign;break;
  case 'drift':if(!(prior*d>0&&Math.abs(m-b)>=threshold))return 0;break;
  default:return 0;
 }
 const step=sign*(u-m);
 if(confirm==='hold'&&step<0||confirm==='advance'&&step<100||confirm==='pause'&&Math.abs(step)>50)return 0;
 return sign*(r.follow?1:-1);
}
export function generate(s,now,archive=()=>{}){
 const g=s.generator??={next:0,count:0,used:{},cursor:0,parents:[],recent:[],closed:0};
 let changed=false;
 const keep=[];
 for(const r of s.rules){
  if(!r.id||s.next<r.until||r.open.length){keep.push(r);continue}
  const [a,b]=r.phases;
  const promising=a.n>=20&&b.n>=20&&a.net>0&&b.net>0&&r.dd<=5000000&&r.cash-bank>r.best.reduce((n,v)=>n+v,0);
  archive(r,promising);
  if(promising){
   g.parents.push({id:r.id,code:r.code,score:Math.min(a.net,b.net)});
   g.parents.sort((x,y)=>y.score-x.score);g.parents.length=Math.min(12,g.parents.length);
  }
  g.closed++;changed=true;
  g.recent.unshift({id:r.id,name:describe(r),promising,n:r.n,net:(r.cash-bank)/1e6});
  g.recent.length=Math.min(24,g.recent.length);
 }
 s.rules=keep;
 if(now<g.next||g.count>=space)return changed;
 const born=Math.floor(now/900000)*900+900;
 const batch=[];
 for(let i=0;i<4&&g.count<space;i++){
  let code,parent=null;
  // One slot explores one-field neighbors of rules that cleared both periods.
  if(i===0)for(const p of g.parents){
   const base=decode(p.code);
   let stride=1;
   for(const [f,v] of Object.entries(choices)){
    for(let j=0;j<v.length;j++){
     const n=p.code+stride*(j-v.indexOf(base[f]));
     if(!g.used[key(decode(n))]){code=n;parent=p.id;break}
    }
    if(code!==undefined)break;
    stride*=v.length;
   }
   if(code!==undefined)break;
  }
  // 7919 is coprime to the grammar size. Visit every code once.
  if(code===undefined)do{code=(g.cursor++*7919+181)%space}while(g.used[key(decode(code))]);
  const spec=decode(code),id='G'+(++g.count);
  g.used[key(spec)]=1;
  s.rules.push({...spec,id,code,parent,born,until:born+56*day,cash:bank,peak:bank,dd:0,wins:0,n:0,refused:0,blocked:0,loss:0,day:-1,weekly:[],open:[],best:[],phases:[{n:0,net:0},{n:0,net:0}]});
  batch.push(id);
 }
 g.next=now+day*1000;
 s.events.unshift({time:now,message:'Generated '+batch.join(', ')+' · locked until both 28-day periods finish'});
 s.events.length=Math.min(30,s.events.length);
 return true;
}
