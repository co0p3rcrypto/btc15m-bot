// The frozen SPOTTER Sports rule: how two sets of displayed prices become a confidence, and when that is a call.
// Pure functions, no network. Research and rules: Spotter-T3/research/sports/PROTOCOL.md (study.py is the reference).
export const MODES = ['strict', 'main', 'max'];
const LOW = .001, HIGH = .999, EPS = 1e-9;

// Names. World and Kalshi spell many teams differently, so a fixed alias list, checked on past games, joins them.
export const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^reg time:\s*/, '').replace(/ø/g, 'o').replace(/ß/g, 'ss')
  .replace(/&/g, ' and ').replace(/\bstate\b/g, 'st').replace(/\bsaint\b/g, 'st').replace(/[^a-z0-9() ]+/g, ' ').replace(/\s+/g, ' ').trim();
export const isDraw = name => /^(draw|tie)$/.test(norm(name));

// Which check a moment belongs to: every 15 minutes for the day before the start (0 to 96), then every minute of
// play for five hours (97 to 396). Null outside that.
export function slotOf(now, start) {
  const m = (now - start) / 60;
  return m < -1440 || m >= 301 ? null : m < 1 ? Math.floor((m + 1440) / 15) : 96 + Math.floor(m);
}

const middle = (q, cap) => q && q[0] !== null && q[1] !== null && q[1] >= q[0] - EPS && q[1] - q[0] <= cap + EPS ? (q[0] + q[1]) / 2 : null;
// One source's [bid, ask] for each side -> one probability for each side. Null when quotes are missing or too wide.
export function reading(quotes, cap) {
  const m = quotes.map(q => middle(q, cap));
  if (m.length === 2) {
    const seen = [m[0], m[1] === null ? null : 1 - m[1]].filter(x => x !== null);
    if (!seen.length) return null;
    const p = seen.reduce((a, b) => a + b, 0) / seen.length; return [p, 1 - p];
  }
  if (m.length < 2 || m.includes(null)) return null;
  const sum = m.reduce((a, b) => a + b, 0); return sum > 0 ? m.map(x => x / sum) : null;
}
// World's reading and Kalshi's -> one confidence for each side. Two sources more than 10 points apart means one is stale: no reading.
export function blend(world, kalshi, rule) {
  if (world && kalshi && world.some((x, i) => Math.abs(x - kalshi[i]) > rule.gap)) return {p: null, from: 'apart'};
  const clip = v => v.map(x => Math.min(HIGH, Math.max(LOW, x)));
  if (rule.kind === 'world') return world ? {p: clip(world), from: 'world'} : {p: null, from: null};
  if (!world && !kalshi) return {p: null, from: null};
  if (rule.kind === 'kalshi' || !world || !kalshi) return {p: clip(kalshi ?? world), from: kalshi ? 'kalshi' : 'world'};
  const w = clip(world), k = clip(kalshi), u = w.map((x, i) => rule.bw * Math.log(x) + rule.bk * Math.log(k[i])), top = Math.max(...u), e = u.map(x => Math.exp(x - top)), sum = e.reduce((a, b) => a + b, 0);
  return {p: e.map(x => x / sum), from: 'both'};
}
// The sides at or above each setting's cut-off, and the side each setting would call at this check (null for none).
// quotes: World's [bid, ask, shares on offer] per side. Leave the shares out to ask "would this be a call if enough is on offer?"
export const hotSides = (p, rule) => Object.fromEntries(MODES.map(m => [m, p.map((x, i) => x >= rule.cuts[m] ? i : -1).filter(i => i >= 0)]));
export function decide(p, quotes, rule, before = null) {
  const out = {};
  for (const m of MODES) {
    let best = null;
    p.forEach((x, i) => {
      const [, ask, shares] = quotes[i] ?? [null, null, null];
      if (x < rule.cuts[m] || ask === null || ask > rule.maxAsk + EPS || (rule.need === 2 && !before?.[m]?.includes(i))) return;
      if (shares !== undefined && !(ask * (shares ?? 0) >= 1)) return;
      if (best === null || x > p[best]) best = i;
    });
    out[m] = best;
  }
  return out;
}
// Join World games to Kalshi games: both names match (directly or through the alias list) and the starts are within
// 100 minutes. Football dates are listed before the time is known, so there up to 36 hours is accepted when only one
// game fits. Last, one matching name is enough when it can only be that game: a team plays one game at a time.
// world: [{k, t, names}], kalshi: [{e, t, sides: [{k, n}]}] -> Map(k -> {e, sides in World's order})
export function pairGames(world, kalshi, alias = {}, wide = false) {
  const same = (w, k) => { const a = norm(w), b = norm(k); return a === b || alias[a] === b; }, out = new Map(), taken = new Set();
  const join = (g, k, need) => {
    const mine = g.names.map((n, i) => [n, i]).filter(([n]) => !isDraw(n)), theirs = k.sides.filter(s => !isDraw(s.n)); if (mine.length !== 2 || theirs.length !== 2) return null;
    const fit = [[0, 1], [1, 0]].map(o => ({o, n: o.filter((x, j) => same(mine[j][0], theirs[x].n)).length})).sort((a, b) => b.n - a.n)[0]; if (fit.n < need) return null;
    const sides = g.names.map(n => isDraw(n) ? k.sides.find(s => isDraw(s.n)) ?? null : null); mine.forEach(([, i], j) => { sides[i] = theirs[fit.o[j]]; });
    return sides.includes(null) ? null : {e: k.e, sides};
  };
  for (const [limit, need, only] of [[6000, 2, false], ...(wide ? [[36 * 3600, 2, true]] : []), [6000, 1, true]]) {
    const fits = g => kalshi.filter(k => !taken.has(k.e) && Math.abs(k.t - g.t) <= limit).map(k => ({k, pair: join(g, k, need)})).filter(x => x.pair);
    const left = world.filter(g => !out.has(g.k)), found = left.map(g => [g, fits(g).sort((a, b) => Math.abs(a.k.t - g.t) - Math.abs(b.k.t - g.t))]);
    for (const [g, all] of found) {
      const free = all.filter(x => !taken.has(x.k.e)); if (!free.length || (only && (all.length > 1 || found.some(([h, f]) => h !== g && f.some(x => x.k.e === free[0].k.e))))) continue;
      taken.add(free[0].k.e); out.set(g.k, free[0].pair);
    }
  }
  return out;
}
