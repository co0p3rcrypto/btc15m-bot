// CAUTION: evaluates pairs mid-batch -> false hits. HL pushes all HIP-4 l2Books as one batch every ~18.4s; use replay.mjs (batch-consistent).
// Riskless-consistency scan of recorded HIP-4 books (no model, no stats).
// Pairs that pay >= $1 in every outcome when both legs are bought at the ask:
//  L1 ladder: YES(>K1) + NO(>K2), K1<K2, same asset/expiry/venue/source
//  R1 range:  NO(range L,H) + YES(>L')   with L' <= L
//  R2 range:  NO(range L,H) + NO(>H')    with H' >= H
// Counts only opportunities where both legs clear $10 notional at equal quantity.
// usage: node scan.mjs ws1.jsonl ws2.jsonl ws3.jsonl
import fs from 'node:fs'; import readline from 'node:readline';
const FEE = 0.0014, MINN = 10, DEDUPE = 60e3;
const spec = new Map(), book = new Map(), last = new Map(), hits = [];
const CROSS = process.env.CROSS === '1';
const grp = s => CROSS ? s.asset + '|' + s.t : [s.venue, s.asset, s.t, s.src.replace(/ 90s$/, '')].join('|');
const groups = new Map();
function legs(s) { // candidate pairs [yesOrNoCoinA, coinB, label]
  const out = [], g = groups.get(grp(s)) || [];
  for (const o of g) {
    if (o.id === s.id) continue;
    for (const [x, y] of [[s, o], [o, s]]) {
      if (x.kind === 'digital' && y.kind === 'digital' && x.K < y.K) out.push([`#${10*x.id}`, `#${10*y.id+1}`, 'L1', x, y]);
      if (x.kind === 'scalar' && y.kind === 'digital' && y.K <= x.L) out.push([`#${10*x.id+1}`, `#${10*y.id}`, 'R1', x, y]);
      if (x.kind === 'scalar' && y.kind === 'digital' && y.K >= x.H) out.push([`#${10*x.id+1}`, `#${10*y.id+1}`, 'R2', x, y]);
    }
  }
  return out;
}
for (const f of process.argv.slice(2)) {
  const rl = readline.createInterface({ input: fs.createReadStream(f) });
  for await (const l of rl) {
    const r = JSON.parse(l);
    if (r.spec) { const s = r.spec; if (s.kind !== 'digital' && s.kind !== 'scalar') continue;
      if (!spec.has(s.id)) { spec.set(s.id, s); const k = grp(s); groups.set(k, [...(groups.get(k) || []), s]); } continue; }
    if (!r.c || !r.c.startsWith('#')) continue;
    book.set(r.c, r);
    const id = Math.floor(+r.c.slice(1) / 10), s = spec.get(id); if (!s || r.t > s.t) continue;
    for (const [ca, cb, kind, x, y] of legs(s)) {
      const A = book.get(ca), B = book.get(cb); if (!A || !B || !A.a || !B.a) continue;
      const cost = A.a + B.a, q = Math.min(A.as, B.as);
      if (cost >= 1 - 2 * FEE) continue;
      const key = ca + cb; if (last.get(key) > r.t - DEDUPE) continue;
      const ok = q * Math.min(A.a, B.a) >= MINN;
      last.set(key, r.t);
      hits.push({ t: new Date(r.t).toISOString(), kind, venue: s.venue, asset: s.asset, exp: new Date(s.t).toISOString(),
        a: x.K ?? `${x.L}-${x.H}`, b: y.K ?? `${y.L}-${y.H}`, pa: A.a, pb: B.a, edge: +(1 - cost).toFixed(4), q, tradable: ok,
        ageA: r.t - A.t, ageB: r.t - B.t, profit$: ok ? +((1 - cost - 2 * FEE) * q).toFixed(2) : 0 });
    }
  }
}
const tr = hits.filter(h => h.tradable);
console.log(`specs ${spec.size}, hits ${hits.length}, tradable(>= $10/leg) ${tr.length}, sum profit at displayed size $${tr.reduce((a, h) => a + h.profit$, 0).toFixed(2)}`);
console.table(tr.slice(0, 40));
fs.writeFileSync(new URL('scan_out.json', import.meta.url), JSON.stringify(hits, null, 1));
