// Called only after primary signal evaluation. Use timestamps available at decision.
import {WEEK} from '../../books/ledger.mjs';
export function fallback(prices){
  let mean=0,side=0,n=0,last=-1;
  for(let i=0;i<60;i++)mean+=prices[i]/60;
  for(let i=61;i<=360;i++){
    const r=Math.log(prices[i]/mean);
    if(!Number.isFinite(r))throw Error('Missing spot');
    const d=r>.00015?1:r<-.00015?-1:0;
    if(d&&d!==side){if(side)n++;side=d;last=i-60;}
  }
  const delta=Math.log(prices[360]/prices[330]);
  const d=n===1&&last>=270?side:n>=3&&last<270&&side*delta<-.00015?-side:0;
  return d?{side:d>0?'yes':'no',fallback:true}:null;
}
export function canEnter(start,t,settlements,uncertain){
  const now=t+306;
  return now>=start+WEEK&&![...settlements,...uncertain].some(at=>at<=now&&now-at<WEEK);
}
