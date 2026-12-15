// UTC milliseconds. Side-relative probabilities. Quote amounts normalized to
// CASH dollars and minimum shares. Historical proxies never enter live decide().
export const WEEK = 604800000;
const tiers = ['chart_proxy','executable_quote','fill'];
const time = n => Number.isSafeInteger(n) && n >= 0;
const positive = n => Number.isFinite(n) && n > 0;
const side = s => s === 'UP' || s === 'DOWN';
const probability = n => Number.isFinite(n) && n >= 0 && n <= 1;

function evaluate(o, rule, chart) {
  if (!['lag3','edge3'].includes(rule)) throw Error('unknown rule');
  const reasons = [];
  const {observedAt:t,windowStart:w,close,quote:q} = o;
  if (typeof o.ticker!=='string' || !o.ticker.trim() || !time(t) || !time(w) || w%900000 || close !== w+900000 ||
      t<w || !side(o.side) || !probability(o.spotterProbability)) reasons.push('invalid_signal');
  if (close-t < 300000) reasons.push('under_five_minutes');
  for (const [name,now,old,age] of [
    ['btc',o.btcNow,o.btc60Ago,5000],['world',o.worldMid,o.worldMid60Ago,15000]
  ]) {
    // Chart replay alone anchors BTC to the completed minute before the hold.
    const anchor=chart && name==='btc' ? t-8000 : t;
    for (const [point,target] of [[now,anchor],[old,anchor-60000]]) {
      if (!positive(point?.value) || (name==='world' && point.value>=1) || !time(point.at))
        reasons.push('missing_'+name);
      else if (point.at>target || point.at<w || target-point.at>age) reasons.push('stale_'+name);
    }
  }
  if (!chart) {
    if (!q) reasons.push('quote_missing');
    else if (q.status!=='ok') reasons.push('quote_'+(['no_route','rejected','stale','error'].includes(q.status)?q.status:'invalid'));
    else {
      if (!time(q.quotedAt) || q.quotedAt>t || t-q.quotedAt>10000 ||
          (q.deadline!==undefined && (!time(q.deadline)||q.deadline<=t))) reasons.push('quote_stale');
      if (q.inAmount!==1 || !positive(q.outAmount) || !positive(q.impliedCents) ||
          q.impliedCents>q.worstCents || 100/q.outAmount-q.worstCents>1e-9 || q.worstCents-100/q.outAmount>.000100001)
        reasons.push('quote_invalid');
    }
  }
  const worst = chart ? o.modeledWorst : q?.worstCents/100;
  if (!positive(worst)) reasons.push('invalid_price');
  else if (worst>.70) reasons.push('above_cap');
  const eligible = reasons.length===0;
  if (eligible) {
    if (o.spotterProbability-worst < .03-1e-12) reasons.push('edge_below_3pp');
    if (rule==='lag3' && ((o.btcNow.value-o.btc60Ago.value)*(o.side==='UP'?1:-1)<=0 ||
        o.worldMid.value>o.worldMid60Ago.value)) reasons.push('lag_failed');
  }
  return {eligible, reasons:[...new Set(reasons)]};
}

export function lagGate(row) {
  if (row?.tier!=='executable_quote' || row.status!=='observed' || row.profile!=='turbo' ||
      ![2,3,4,6].includes(row.checkpoint) || !time(row.started) ||
      Math.floor((row.started-row.windowStart)/60000)!==row.checkpoint ||
      !time(row.heldSince) || row.heldSince<row.windowStart || !time(row.holdMs) ||
      row.holdMs<8000 || row.started-row.heldSince<row.holdMs ||
      row.observedAt<row.started || row.observedAt-row.started>10000 ||
      !time(row.quote?.deadline) || !positive(row.quote?.worstCents))
    return {eligible:false,reasons:['invalid_checkpoint']};
  return evaluate(row,'lag3',false);
}

export function decide(o, rule='lag3') {
  const {reasons}=evaluate(o,rule,false);
  return {decision:reasons.length?'skip':'take',reasons};
}

export function simulate(rows,{start,weeks,asOf,rule='lag3',every=false,tier}) {
  if (!tiers.includes(tier) || rows.some(o=>o.tier!==tier) || !time(start) ||
      !Number.isSafeInteger(weeks) || weeks<1 || !time(asOf)) throw Error('invalid cohort');
  const weekly=Array(weeks).fill(0), counts=weekly.slice(), pnl=[];
  const pending=[], losses=new Map(), used=new Set(), reasons={};
  let cash=23.5, peak=cash, drawdown=0, blocked=0, unfunded=0, attempts=0;
  const day=t=>Math.floor(t/86400000);
  function settle(t) {
    while (pending.length && pending[0].at<=t) {
      const {at,o,shares,index}=pending.shift();
      const win=o.label.side===o.side;
      if (!win) losses.set(day(at),(losses.get(day(at))??0)+1);
      const profit=win?shares-1:-1;
      pnl.push(profit);
      weekly[index]+=profit;
      counts[index]++;
      cash+=profit;
      peak=Math.max(peak,cash);
      drawdown=Math.max(drawdown,peak-cash);
    }
  }
  for (const o of rows.toSorted((a,b)=>a.observedAt-b.observedAt)) {
    const t=o.observedAt, index=Math.floor((t-start)/WEEK);
    if (!time(t) || t>asOf || index<0 || index>=weeks) continue;
    settle(t);
    attempts++;
    const chart=tier==='chart_proxy';
    const result=evaluate(o,rule,chart);
    for (const r of result.reasons) reasons[r]=(reasons[r]??0)+1;
    if (!result.eligible || used.has(o.windowStart)) continue;
    if (!every) used.add(o.windowStart);
    if (result.reasons.length) continue;
    const f=o.fill;
    if (tier==='fill' && !(f?.finalized===true && time(f.at) && f.at>=t && f.at<=asOf &&
        f.inAmount===1 && positive(f.outAmount))) {
      reasons.unconfirmed_fill=(reasons.unconfirmed_fill??0)+1;
      continue;
    }
    if (cash-pending.length<1) { unfunded++; continue; }
    if ((losses.get(day(t))??0)+pending.length+1>5) { blocked++; continue; }
    used.add(o.windowStart);
    const l=o.label;
    const known=l?.finalized===true && side(l.side) && time(l.settledAt) && l.settledAt>=o.close;
    const at=known?Math.max(l.settledAt,tier==='fill'?f.at:t):Infinity;
    const shares=chart?1/o.modeledWorst:tier==='fill'?f.outAmount:o.quote.outAmount;
    pending.push({at,o,shares,index});
    pending.sort((a,b)=>a.at-b.at);
  }
  settle(asOf);
  return {tier,rule,attempts,reasons,trades:pnl.length,pending:pending.length,
    available:cash-pending.length,cash,drawdown,blocked,unfunded,weekly,counts,pnl};
}

export function score(rows,options) {
  if (rows.some(o=>!tiers.includes(o.tier))) throw Error('unknown tier');
  return Object.fromEntries(tiers.map(tier=>[tier,Object.fromEntries(['lag3','edge3'].map(rule=>
    [rule,simulate(rows.filter(o=>o.tier===tier),{...options,tier,rule})]))]));
}
