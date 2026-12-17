// Shared read-only Hyperliquid info client with a per-process weight limiter.
// Weights follow https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/rate-limits-and-user-limits
// (IP limit 1200 weight/min, shared with other agents on this IP, so each process takes a slice).
// No signing, no exchange endpoint: info requests only.

export const INFO = 'https://api.hyperliquid.xyz/info';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function baseWeight(body) {
  const t = body.type;
  if (['l2Book', 'allMids', 'clearinghouseState', 'orderStatus', 'spotClearinghouseState', 'exchangeStatus'].includes(t)) return 2;
  if (t === 'userRole') return 60;
  return 20;
}

export function extraWeight(body, n) {
  const per20 = ['recentTrades', 'historicalOrders', 'userFills', 'userFillsByTime', 'fundingHistory', 'userFunding',
    'nonUserFundingUpdates', 'twapHistory'];
  if (per20.includes(body.type)) return Math.floor(n / 20);
  if (body.type === 'candleSnapshot') return Math.floor(n / 60);
  return 0;
}

// Sliding-window limiter: at most `perMin` weight in any 60 s window and at most `rps` requests per second.
export class Limiter {
  constructor({ perMin = 500, rps = 2, log = () => {} } = {}) {
    this.perMin = perMin; this.rps = rps; this.log = log;
    this.events = []; // [ts, weight]
    this.reqTimes = [];
    this.totalWeight = 0; this.totalReq = 0; this.n429 = 0;
  }
  _prune(now) {
    while (this.events.length && now - this.events[0][0] > 60000) this.events.shift();
    while (this.reqTimes.length && now - this.reqTimes[0] > 1000) this.reqTimes.shift();
  }
  used(now = Date.now()) { this._prune(now); return this.events.reduce((s, e) => s + e[1], 0); }
  async acquire(w, { burst = false } = {}) {
    for (;;) {
      const now = Date.now();
      this._prune(now);
      const used = this.events.reduce((s, e) => s + e[1], 0);
      const rpsCap = burst ? this.rps * 3 : this.rps;
      if (used + w <= this.perMin && this.reqTimes.length < rpsCap) {
        this.events.push([now, w]); this.reqTimes.push(now);
        this.totalWeight += w; this.totalReq += 1;
        return;
      }
      await sleep(100);
    }
  }
  charge(w) { if (w > 0) { this.events.push([Date.now(), w]); this.totalWeight += w; } }
}

// POST /info with limiter, timeout and 429/5xx backoff. Returns parsed JSON or throws after retries.
export async function info(lim, body, { estExtra = 0, burst = false, retries = 6, timeoutMs = 15000 } = {}) {
  const w = baseWeight(body) + estExtra;
  let attempt = 0;
  for (;;) {
    await lim.acquire(w, { burst });
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), timeoutMs);
    let status = 0;
    try {
      const res = await fetch(INFO, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: ctl.signal,
      });
      status = res.status;
      if (res.status === 200) {
        const j = await res.json();
        clearTimeout(to);
        if (Array.isArray(j)) {
          const extra = extraWeight(body, j.length) - estExtra;
          if (extra > 0) lim.charge(extra);
        }
        return j;
      }
      const txt = await res.text().catch(() => '');
      clearTimeout(to);
      if (res.status === 429) lim.n429 += 1;
      if (res.status !== 429 && res.status < 500) throw new Error(`HTTP ${res.status} ${txt.slice(0, 200)}`);
    } catch (e) {
      clearTimeout(to);
      if (String(e.message || e).startsWith('HTTP 4')) throw e;
    }
    attempt += 1;
    if (attempt > retries) throw new Error(`info failed after ${retries} retries: ${JSON.stringify(body).slice(0, 120)} status=${status}`);
    const back = status === 429 ? Math.min(120000, 15000 * attempt) : Math.min(30000, 2000 * attempt);
    lim.log(`backoff ${back}ms status=${status} attempt=${attempt} ${body.type} ${body.coin || body.dex || ''}`);
    await sleep(back);
  }
}

export { sleep };
