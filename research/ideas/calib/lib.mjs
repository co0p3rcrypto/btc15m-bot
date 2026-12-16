// Shared helpers for the calibration study.
// Favourite-band trade: decide on YES mid at s, buy the favourite at its ask at s+5.
// Cost per share (ask5 + .005 + extra)/.97 + .01. Refused if either ask has < $1 depth or ask5 > 1.03 x ask(s).
export function trade(r,s,lo,hi,extra=0,lag=5){
  const p=r.pts[s];if(!p||!p.y||!p.n)return null;
  const side=p.mid>=.5?'y':'n',f=side==='y'?p.mid:1-p.mid;if(!(f>=lo&&f<hi))return null;
  const q0=p[side],q5=p[side+lag];if(!q0||!q5||q0[1]<1||q5[1]<1||q5[0]>q0[0]*1.03+1e-12)return {refused:true};
  const cost=(q5[0]+.005+extra)/.97+.01,win=(side==='y')===r.up;
  return {pnl:(win?1:0)-cost,win,cost};
}
