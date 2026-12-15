// Fixed exploratory hypotheses. All changes relative to 6.1 are shadow-only.
export const variants=['MR control','10–40¢','Overreaction','Slowing','No trend','MR filtered','Filtered + lag','Lower limit'];
export const dailyLimit=name=>name==='Lower limit'?2.50:5;
export const usesLag=name=>name==='Filtered + lag'||name==='Lower limit';
export function filters({move,change,priorMove,regime,mid,prob,fadePrice}){
  const fade=move>0&&change>0;
  const band=fade&&fadePrice>=.10&&fadePrice<=.40;
  const gap=fade&&Number.isFinite(mid)&&Number.isFinite(prob)&&mid-prob>=.05-1e-12;
  const slowing=fade&&Number.isFinite(priorMove)&&priorMove>move;
  const calm=fade&&['CHOP','EXPAND'].includes(regime);
  const filtered=band&&calm&&(slowing||gap);
  const lag=move>0&&Number.isFinite(change)&&change<=0;
  return {'MR control':fade,'10–40¢':band,Overreaction:gap,Slowing:slowing,
    'No trend':calm,'MR filtered':filtered,'Filtered + lag':filtered||lag,'Lower limit':filtered||lag};
}
