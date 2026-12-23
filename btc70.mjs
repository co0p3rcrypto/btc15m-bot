// Bitcoin's calls while World shows 70 cents or less. The other coins are looked at once a second. Bitcoin is looked at on every Binance trade and every change of
// World's price, because most of these prices last less than a second. Reads prices only: no wallet, no order.
import {USES, SNAP, Fine, Shown, look} from './btc70-engine.mjs';
import {tickerAt} from './world-quotes.mjs';

export const LENGTHS = [300, 900, 3600], AFTER = [1, 2, 3, 5, 10];
// World's price stream reaches us about LATE ms after the fact, Binance's trades about SOON ms. Trades come in bursts: look once, GATHER ms after the first of them.
const LATE = 550, SOON = 60, GATHER = 10, QUIET = 2000, DOWN = 2500, DAY = 86400, PER_DAY = 408, LAST15 = 900, FRESH = 1400, NEAR = 3, FAR = 8;
const clip = (x, a, b) => x < a ? a : x > b ? b : x, num = x => typeof x === 'number' && Number.isFinite(x);

// How sure a call has to be. Wild days have many openings and quiet days few, so the line moves: it is the average of what the last 24 hours and the last 12 hours would have needed
// for `want` calls a day, between two limits. best: the highest chance each finished market reached, as [second it ended, chance]. Until enough markets are known it is `start`.
export function lineFrom(best, now, {want, low, high, start}) {
  const need = hours => { const x = best.filter(b => b[0] > now - hours * 3600 && b[0] <= now).map(b => b[1]); return x.length < .6 * PER_DAY * hours / 24 ? NaN : x.sort((a, b) => b - a)[Math.max(1, Math.round(want * x.length / PER_DAY)) - 1]; };
  const have = [24, 12].map(need).filter(num); return have.length ? clip(have.reduce((a, b) => a + b) / have.length, low, high) : start;
}

// tapes: Binance's closed seconds by coin. intact(second): no trade has been missed. model: from openBtc. pace: {want, low, high, start}. called(id): this market has had its call.
// onCall(call), onAfter(id, prices): where calls go. keep(market): remembers how sure each finished market got. record(id, from, to): World's own record, for when its stream is down.
export function createBtc70({tapes, intact = () => true, model, pace = model.pace, called = () => false, onCall = () => {}, onAfter = () => {}, keep = () => {}, past = [], record = null, clock = Date.now, wait = (ms, f) => setTimeout(f, ms)}) {
  const fine = Object.fromEntries(USES.map(c => [c, new Fine()])), open = new Map(), stats = {looks: 0, reads: 0, failed: 0};
  let best = past.filter(m => num(m?.end) && num(m.best)).map(m => [m.end, m.best]), line = pace.start, set = -1, heard = -Infinity, last = 0, due = false, asked = 0, asking = false;
  // Nothing that goes wrong here may reach the rest of the server.
  const safely = f => { try { return f(); } catch (e) { stats.failed++; stats.why = String(e?.message || e).slice(0, 80); } }, streaming = () => clock() - heard < QUIET;

  // ---- The markets being watched: from a few seconds before they open, one-hour markets only for their last 15 minutes.
  function watch() {
    const now = clock() / 1000;
    for (const H of LENGTHS) for (const at of [Math.floor(now / H) * H, Math.floor((now + 8) / H) * H]) {
      const {ticker} = tickerAt(`WXBTC${H / 60}M`, at * 1000), from = at + H - Math.min(H, LAST15); if (open.has(ticker) || now < from - 8 || now > at + H) continue;
      open.set(ticker, {id: ticker, H, open: at, sh: new Shown(H, at), best: 0, whole: now < from + 10, done: called(ticker), at: 0});
    }
    for (const [id, w] of open) if (now > w.open + w.H + 5) { open.delete(id); if (!w.whole) continue; const m = {id, end: w.open + w.H, best: +w.best.toFixed(4)}; best.push([m.end, m.best]); safely(() => keep(m)); }
  }
  function lineNow() { const t = Math.floor(clock() / 300000); if (t !== set) { set = t; best = best.filter(b => b[0] > clock() / 1000 - DAY); line = lineFrom(best, clock() / 1000, pace); } return line; }

  // ---- What comes in. World's stream: [up bid, up ask, down bid, down ask] of any market, as it arrives. before: the same from World's record, for the time before the stream.
  function price(id, row) { safely(() => { const now = heard = clock(); let w = open.get(id); if (!w && id.startsWith('WXBTC')) { watch(); w = open.get(id); } if (!w) return; w.sh.add(now - LATE, ...row); w.at = now; see(w, now - LATE); }); }
  function before(id, rows) { safely(() => open.get(id)?.sh.before(rows.map(([t, ...r]) => [t * 1000 + SNAP, ...r]))); }
  function trade(coin, ms, p) {
    if (!fine[coin]) return; fine[coin].trade(ms, p); if (coin !== 'BTC') return; last = Math.max(last, ms); if (due) return; due = true;
    wait(GATHER, () => { due = false; if (streaming()) for (const w of open.values()) safely(() => see(w, clock() - LATE)); });
  }
  function missed() { for (const c of USES) fine[c] = new Fine(); }                          // trades were missed: use the closed seconds for that time instead
  // World's stream is down: its public record shows the same prices once a second. Asked for about 0.4 seconds in, when the newest second is there.
  async function poll() {
    const now = clock(), t = Math.floor(now / 1000); if (!record || asking || now - heard < DOWN || now % 1000 < 380 || t === asked) return; asked = t; asking = true;
    try {
      await Promise.all([...open.values()].map(async w => {
        const from = w.open + w.sh.off; if (t < from + 5 || t > w.open + w.H - 3) return; const rows = await record(w.id, Math.max(from, now - w.at < 5000 ? t - 4 : t - 75), t + 1); if (!rows.length) return;
        for (const [s, ...r] of rows) w.sh.add(s * 1000 + SNAP, ...r); w.at = clock(); const x = rows.at(-1)[0] * 1000 + SNAP; if (clock() - x < FRESH) see(w, x);
      }));
    } catch (e) { stats.failed++; stats.why = String(e?.message || e).slice(0, 80); } finally { asking = false; }
  }

  // ---- One look at one market. x: the moment World's newest price was true. A market gets at most one call, at the first look that is sure enough.
  function see(w, x) {
    const now = clock(), d = clip((Math.max(last + 1, now - SOON) - (x - SNAP)) / 100, NEAR, FAR), r = look(tapes, fine, w.sh, x, d, model.score); stats.looks++; if (!r) return; stats.reads++; if (!intact(Math.floor(x / 1000))) return;
    const top = r.sides.reduce((a, b) => b.p > a.p ? b : a); if (top.p > w.best) w.best = top.p; if (w.done || top.p < lineNow()) return; w.done = true;
    const at = Math.floor((x - SNAP) / 1000 + 1e-9); onCall({id: w.id, coin: 'BTC', H: w.H, open: w.open, side: top.side, at, s: at - w.open, p: +top.p.toFixed(4), ask: +top.ask.toFixed(4), ms: Math.round(now - at * 1000)});
    const shown = () => AFTER.map(n => { const {U, D} = w.sh.rows(x + 1000 * n, 0), v = top.g > 0 ? U[0] : D[0]; return num(v) ? +v.toFixed(4) : null; });
    wait(1000 * AFTER.at(-1) + LATE + 100, () => { if (streaming()) onAfter(w.id, shown()); });   // otherwise World's record is asked later
  }
  // World's price for one side right now, or null.
  const askNow = (id, side) => { const w = open.get(id); if (!w || clock() - w.at > 12000) return null; const v = (side === 'UP' ? w.sh.up : w.sh.dn).at(-1); return num(v) ? +v.toFixed(3) : null; };
  return {watch: () => safely(watch), price, before, trade, missed, poll, askNow, open, snapshot: () => ({cut: +lineNow().toFixed(3), want: pace.want, known: best.length, streaming: streaming(), stats: {...stats}})};
}
