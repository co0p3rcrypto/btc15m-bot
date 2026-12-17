// A timestamped quote is usable only after its second closes and it arrives.
// The caller supplies a clock snapshot, never a future quote or a nearest tick.
export function receivedBook(rows,t,now){
 const byTime=new Map();
 for(const {received,book} of rows){
  if(!Number.isSafeInteger(received)||received>now)continue;
  const y=book?.yes,n=book?.no;
  if(!Number.isSafeInteger(y?.ts)||y.ts!==n?.ts||y.ts<t||y.ts>=t+900||
     received<(y.ts+1)*1000||!Number.isSafeInteger(y.slotId)||y.slotId!==n.slotId)continue;
  if(![y,n].every(q=>q.bid>0&&q.bid<=q.ask&&q.ask<1&&Number.isFinite(q.ask)&&Number.isFinite(q.bid)))continue;
  const prev=byTime.get(y.ts);
  if(prev&&prev.received<received)continue;
  byTime.set(y.ts,{received,yes:y,no:n,mid:(y.bid+y.ask+2-n.bid-n.ask)/4,spread:y.ask+n.ask-1});
 }
 return s=>byTime.get(t+s);
}
export function schedule(o,received){
 if(!Number.isSafeInteger(o.wait)||o.wait<=0||!Number.isSafeInteger(o.s)||o.s<0||
    !Number.isSafeInteger(o.t)||!Number.isSafeInteger(o.q?.ts)||o.q.ts<o.t||
    !Number.isFinite(o.limit)||!(o.limit>0&&o.limit<1))return;
 // Compare on the eight-decimal grid only when the original ask and
 // exact cent discount establish that grid price. Never lift a raw ask.
 const discount=Math.round((o.q.ask-o.limit)*100);
 const grid=(Math.round(o.q.ask*1e8)-discount*1e6)/1e8;
 const limit=discount>=0&&Math.abs(grid-o.limit)<1e-14?Math.min(grid,o.q.ask):o.limit;
 const close=(o.t+o.s+1)*1000;
 if(!Number.isSafeInteger(received)||received<close||received>close+5000||
    o.trigger?.ts!==o.t+o.s||o.q?.ts>o.trigger.ts||!(o.trigger.ask<=limit&&limit<=o.q.ask))return;
 const arrival=Math.ceil(received/1000)+o.wait;
 if(arrival>o.t+600)return;
 return {...o,limit,wait:arrival-close/1000};
}
