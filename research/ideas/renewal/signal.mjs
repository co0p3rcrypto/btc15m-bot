export function signal(t,px,flow){
  let opening=0;
  for(let s=-60;s<0;s++)opening+=px(t+s)/60;
  let side=0,changes=0,last=-1,peak=0,prior=0,r=0;
  for(let s=1;s<=300;s++){
    r=Math.log(px(t+s)/opening);
    if(!Number.isFinite(r))throw Error('Missing price');
    const next=r>.00015?1:r<-.00015?-1:0;
    if(next&&next!==side){if(side)changes++;side=next;last=s;peak=0;}
    peak=Math.max(peak,side*r);
    if(s<=270)prior=Math.max(prior,Math.abs(r));
  }
  if(changes<3||last<270)return null;
  let volume=0;
  for(let s=271;s<=300;s++)volume+=flow(t+s);
  if(!Number.isFinite(volume))throw Error('Missing flow');
  return {side:side>0?'no':'yes',flow:side*volume<0,reversal:side*r<=peak/2,inside:peak<=prior};
}
