// Copy of p61.mjs account() for research only (Pre-registration 4): identical except the entry
// price cap (95¢ instead of 70¢) and the latest entry (second 895 instead of 600). Live code is unchanged.
const W=604800000,D=86400000;
export function account(rows,start,end,asOf,limit=5,onSettle=null,{policy='Standard',unlimited=false}={}){
  if(policy==='Half limit')limit=Math.min(limit,2.5);
  let pauseUntil=0,streak=0,anchor=23500000;
  const blocks={funding:0,daily:0,pause:0};
  const n=Math.max(1,Math.ceil((end-start)/W)),weekly=Array(n).fill(0),counts=weekly.slice(),weeklyWins=weekly.slice();
  const open=[],loss=new Map(),used=new Set(),statuses=new Map();
  let best=0,low=23500000,cash=23500000,peak=cash,dd=0,wins=0,trades=0,blocked=0;
  const stake=1010000;
  function settle(t){
    while(open.length&&open[0].at<=t){
      const {r,i,at}=open.shift(),day=Math.floor(at/D),win=r.side===r.label.side;
      const profit=(win?Math.floor(1000000/r.price):0)-stake;
      if(profit<0)loss.set(day,(loss.get(day)||0)-profit);
      if(onSettle)onSettle(r,profit/1e6);
      weekly[i]+=profit;counts[i]++;cash+=profit;peak=Math.max(peak,cash);dd=Math.max(dd,peak-cash);
      streak=win?0:streak+1;
      anchor=Math.max(anchor,cash);
      if(policy==='Loss cooldown'&&streak>=2){pauseUntil=at+3600000;streak=0;}
      if(policy==='Drawdown pause'&&anchor-cash>=4000000){pauseUntil=at+D;anchor=cash;}
      best=Math.max(best,profit);low=Math.min(low,cash);trades++;if(win){wins++;weeklyWins[i]++;}
    }
  }
  for(const r of rows.toSorted((a,b)=>a.at-b.at)){
    if(r.at<start||r.at>=end||r.at>asOf||r.reason!=='eligible'||!['UP','DOWN'].includes(r.side)||
       !(r.price>0&&r.price<=.95)||r.at<r.win||r.at>r.win+895000)continue;
    settle(r.at);
    if(used.has(r.win)){statuses.set(r,'window used');continue;}
    used.add(r.win);
    const reserved=(open.length+1)*stake;
    const block=r.at<pauseUntil?'pause':!unlimited&&cash<reserved?'funding':
      (loss.get(Math.floor(r.at/D))||0)+reserved>Math.min(5,limit)*1e6?'daily':null;
    if(block){blocks[block]++;blocked++;statuses.set(r,block+' blocked');continue;}
    statuses.set(r,'paper entry');
    const l=r.label,known=l?.finalized===true&&['UP','DOWN'].includes(l.side)&&Number.isSafeInteger(l.settledAt)&&l.settledAt>=r.win+900000;
    open.push({at:known?l.settledAt:Infinity,r,i:Math.floor((r.at-start)/W)});
    open.sort((a,b)=>a.at-b.at);
  }
  settle(asOf);
  const pnl=(cash-23500000)/1e6;
  return {blocks,weeklyWins,losses:trades-wins,best:best/1e6,low:low/1e6,trades,wins,blocked,pending:open.length,available:(cash-open.length*stake)/1e6,pnl,
    weekly:weekly.map(x=>x/1e6),counts,drawdown:dd/1e6,ev:trades?pnl/trades:null,
    recent:rows.slice(-4).reverse().map(r=>({at:r.at,side:r.side,status:statuses.get(r)||r.reason,
      outcome:r.label?.settledAt<=asOf?r.label.side:null}))};
}

