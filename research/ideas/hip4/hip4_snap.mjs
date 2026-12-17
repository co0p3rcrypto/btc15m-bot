// Read-only snapshot of every Hyperliquid HIP-4 outcome book.
// Public info API only; nothing is signed or sent. ~3 requests/second.
// Usage: node hip4_snap.mjs [outfile]
import { writeFileSync } from 'node:fs';

const API = 'https://api.hyperliquid.xyz/info';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function post(body, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (r.status === 429) { await sleep(2000 * (i + 1)); continue; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) { if (i === tries - 1) throw e; await sleep(1000 * (i + 1)); }
  }
}
export function parseDesc(s = '') {
  const d = {};
  for (const part of s.split('|')) { const i = part.indexOf(':'); if (i > 0) d[part.slice(0, i).trim()] = part.slice(i + 1).trim(); }
  return d;
}
export function utcStamp(s) { // 20261217-0600 -> ms
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})$/.exec(s || ''); if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
}

async function main() {
  const out = process.argv[2] || `data/snap-${Date.now()}.json`;
  const meta = await post({ type: 'outcomeMeta' });
  const mids = await post({ type: 'allMids' });
  const books = {};
  let n = 0;
  for (const o of meta.outcomes) {
    for (const side of [0, 1]) {
      const coin = '#' + (o.outcome * 10 + side);
      try {
        const b = await post({ type: 'l2Book', coin });
        books[coin] = { t: b.time, bids: b.levels[0].slice(0, 6).map((l) => [+l.px, +l.sz]), asks: b.levels[1].slice(0, 6).map((l) => [+l.px, +l.sz]) };
      } catch (e) { books[coin] = { err: String(e) }; }
      if (++n % 50 === 0) process.stderr.write(`${n} books\n`);
      await sleep(340);
    }
  }
  writeFileSync(out, JSON.stringify({ at: Date.now(), meta, perpMids: Object.fromEntries(Object.entries(mids).filter(([k]) => !k.startsWith('#') && !k.startsWith('@'))), books }));
  process.stderr.write(`wrote ${out}\n`);
}
if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
