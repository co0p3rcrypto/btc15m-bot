// Proposal 5A. Inputs are side-relative probabilities in [0, 1] and USD per share.
// The World midpoint supplies prior odds. Learn a small correction from past outcomes.
import core from './quant-core.cjs';

export const warmup = 100;
export const minimumClass = 20;
const clip = value => core.clamp(value, -3, 3);
const logit = p => Math.log(p / (1 - p));
const logistic = z => 1 / (1 + Math.exp(-core.clamp(z, -12, 12)));
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);

export function features(signal, history, quote, now) {
  const book = history.at(-1);
  if (!book || now < book.at || now - book.at > 15000) throw Error('Stale World book');
  const up = signal.side === 'UP';
  const sign = up ? 1 : -1;
  const side = row => up ? row.yes : row.no;
  const {bid, ask} = side(book);
  const mid = (bid + ask) / 2;
  const moves = {};
  for (const seconds of [30, 60, 120]) {
    const target = book.at - seconds * 1000;
    const prev = history.findLast(row => row.at <= target && row.ticker === book.ticker);
    if (!prev || target - prev.at > 15000) {
      moves[seconds] = null;
      continue;
    }
    const old = side(prev);
    moves[seconds] = {
      elapsedMs: book.at - prev.at,
      probability: mid - (old.bid + old.ask) / 2,
      btcBps: sign * 10000 * (book.spot / prev.spot - 1)
    };
  }
  const cost = quote.impliedCents / 100;
  const worst = quote.worstCents / 100;
  if (!(cost > 0 && cost <= worst && mid > 0 && mid < 1)) throw Error('Invalid quote');
  return {
    side: signal.side, regime: signal.regime, profile: signal.profile,
    spot: book.spot, strike: book.strike, observedAt: book.at, bid, ask, mid, moves,
    base: up ? signal.upProbability : 1 - signal.upProbability,
    baseEdge: (up ? signal.upProbability : 1 - signal.upProbability) - cost,
    remaining: (book.close - now) / 60000,
    distanceBps: sign * 10000 * (book.spot / book.strike - 1),
    spread: ask - bid, quotePremium: cost - ask,
    openInterest: book.openInterest, volume: book.volume, cost, worst
  };
}

function encode(row) {
  const levels = [
    1, (row.mid - 0.5) * 5, row.baseEdge * 10, row.spread * 15,
    row.quotePremium * 30, (row.remaining - 10) / 4, row.distanceBps / 10,
    Math.log1p(row.openInterest ?? 0) / 20, Math.log1p(row.volume ?? 0) / 20,
    Number(row.side === 'UP'), Number(row.regime === 'CHOP'), Number(row.regime === 'TREND')
  ];
  for (const seconds of [30, 60, 120]) {
    const move = row.moves[seconds];
    levels.push((move?.probability ?? 0) * 10, (move?.btcBps ?? 0) / 10, Number(!move));
  }
  if (!levels.every(Number.isFinite)) throw Error('Invalid feature');
  return {x: levels.map(clip), offset: logit(row.mid)};
}

// Fit ridge logistic regression with a fixed log-odds offset using Newton steps.
// The caller supplies one frozen, pre-settlement snapshot per qualifying window.
export function predict(row, settled) {
  const wins = settled.filter(s => s.win === 1).length;
  if (settled.length < warmup || Math.min(wins, settled.length - wins) < minimumClass) return null;
  const training = settled.map(s => ({...encode(s), y: s.win}));
  const sample = encode(row);
  const n = sample.x.length;
  const beta = Array(n).fill(0);
  const ridge = 24;
  for (let step = 0; step < 8; step++) {
    const gradient = beta.map(b => -ridge * b);
    const curvature = Array.from({length:n}, (_, i) => beta.map((_, j) => i === j ? ridge : 0));
    for (const {x, offset, y} of training) {
      const p = logistic(offset + dot(x, beta));
      const weight = p * (1 - p);
      for (let j = 0; j < n; j++) {
        gradient[j] += (y - p) * x[j];
        for (let k = 0; k < n; k++) curvature[j][k] += weight * x[j] * x[k];
      }
    }
    const change = core.solveLinearSystem(curvature, gradient);
    for (let j = 0; j < n; j++) beta[j] += change[j];
    if (Math.max(...change.map(Math.abs)) < 1e-6) break;
  }
  return logistic(sample.offset + dot(sample.x, beta));
}

// Replay frozen forecasts in time order. Each $1 simulated stake stays reserved
// until the timestamp when the signed-off World result was first observed.
export function compare(rows, dailyLimit) {
  const scored = rows.filter(row => row.prediction != null);
  const known = scored.filter(row => row.win != null);
  const brier = key => known.length
    ? known.reduce((sum, r) => sum + (r[key] - r.win) ** 2, 0) / known.length : null;
  function simulate(accept) {
    let cash = 23.5, peak = cash, drawdown = 0, count = 0, wins = 0, blocked = 0;
    const pending = [], loss = new Map(), weekly = {};
    function settle(at) {
      while (pending.length && pending[0].settledAt != null && pending[0].settledAt <= at) {
        const r = pending.shift();
        const day = Math.floor(r.settledAt / 86400000);
        if (!r.win) loss.set(day, (loss.get(day) || 0) + 1);
        const pnl = r.win / r.worst - 1;
        const monday = Math.floor((r.at + 3 * 86400000) / 604800000) * 604800000 - 3 * 86400000;
        const week = new Date(monday).toISOString().slice(0, 10);
        weekly[week] = (weekly[week] || 0) + pnl;
        cash += pnl;
        count++;
        wins += r.win;
        peak = Math.max(peak, cash);
        drawdown = Math.max(drawdown, peak - cash);
      }
    }
    for (const r of scored) {
      settle(r.at);
      if (!accept(r)) continue;
      const day = Math.floor(r.at / 86400000);
      if (cash < pending.length + 1 || (loss.get(day) || 0) + pending.length + 1 > Math.min(5, dailyLimit)) {
        blocked++;
        continue;
      }
      pending.push(r);
      pending.sort((a,b) => (a.settledAt ?? Infinity) - (b.settledAt ?? Infinity));
    }
    settle(Infinity);
    return {count, wins, blocked, pending: pending.length, pnlUSD: cash - 23.5, drawdownUSD: drawdown, weekly};
  }
  return {
    scored: known.length,
    brier: {world: brier('mid'), spotter: brier('base'), marketAware: brier('prediction')},
    all: simulate(() => true),
    spotter: simulate(r => r.base - r.worst >= .03),
    marketAware: simulate(r => r.prediction - r.worst >= .03)
  };
}
