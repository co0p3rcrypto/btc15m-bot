import { DatabaseSync } from 'node:sqlite';
import { features, predict, compare, warmup, minimumClass } from './market-aware.mjs';

const interval = 900000;
const pad = n => String(n).padStart(2, '0');
const months = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');

export const SERIES = ['WXBTC15M','WXETH15M','WXSOL15M'];
export function tickerFor(win, series = 'WXBTC15M') {
  check(SERIES.includes(series), 'Unsupported World series');
  const start = new Date(win * interval);
  const date = pad(start.getUTCFullYear() % 100) + months[start.getUTCMonth()] + pad(start.getUTCDate());
  return series + '-' + date + pad(start.getUTCHours()) + pad(start.getUTCMinutes()) + '-15';
}

function check(ok, message) {
  if (!ok) throw Error(message);
}

function marketIdentity(raw, win, cash, series = 'WXBTC15M') {
  const ticker = tickerFor(win, series);
  const accounts = raw?.accounts?.[cash];
  check(raw?.ticker === ticker && raw.openTime * 1000 === win * interval &&
    raw.closeTime * 1000 === (win + 1) * interval, 'Wrong World contract');
  check(accounts?.isInitialized === true && accounts.marketLedger && accounts.yesMint &&
    accounts.noMint && new Set([cash, accounts.yesMint, accounts.noMint, accounts.marketLedger]).size === 4,
    'Missing World CASH market accounts');
  return {ticker, cash, ledger:accounts.marketLedger, yesMint:accounts.yesMint, noMint:accounts.noMint};
}

function sameMarket(a,b) {
  return Object.keys(a).every(k => a[k] === b[k]);
}

function pricePair(bidValue, askValue) {
  const bid = Number(bidValue), ask = Number(askValue);
  if (!(bid > 0 && ask >= bid && ask < 1)) return null;
  return {bid,ask};
}

export function bookFrom(raw, win, cash, spot, at, series = 'WXBTC15M') {
  const identity = marketIdentity(raw, win, cash, series);
  check(raw.status === 'active' && !raw.result && Math.floor(at / interval) === win, 'World market inactive');
  const yes = pricePair(raw.yesBid, raw.yesAsk);
  const no = pricePair(raw.noBid, raw.noAsk);
  check(yes && no, 'Incomplete World book');
  const display = /price to beat:\s*\$([\d,.]+)/i.exec(raw.yesSubTitle || '');
  const strike = Number(raw.metadata?.open_price) / 1e11;
  check(display && strike>0 && Number.isFinite(strike), 'Waiting for World opening strike and display price');
  check(Math.abs(strike-Number(display[1].replaceAll(',', '')))<.011,'World display and metadata strikes disagree');
  check(Number.isFinite(spot)&&spot>0,'Waiting for a fresh BTC reference price');
  check(Math.abs(spot/strike-1)<.05,'World strike differs from BTC by at least 5%');
  const amount = value => value != null && Number.isFinite(+value) && +value >= 0 ? +value : null;
  return {identity, ticker:identity.ticker, at, close:raw.closeTime*1000, strike, spot, yes, no,
    openInterest:amount(raw.openInterest), volume:amount(raw.volume)};
}

export function finalSide(raw, win, identity) {
  const resolved = marketIdentity(raw, win, identity.cash, String(identity.ticker).split('-')[0]);
  check(sameMarket(identity, resolved), 'Settlement identity changed');
  if (raw.status !== 'finalized') return null;
  check(['yes','no'].includes(raw.result), 'No binary World outcome');
  const up = raw.result === 'yes';
  check(raw.yesRedemptionValue != null && Number(raw.yesRedemptionValue) === (up ? 10000 : 0),
    'Ambiguous World payout');
  return up ? 'UP' : 'DOWN';
}

export function createShadow({file, cash, fetchMarket, fetchQuote, getSignal, getSpot,
  minMinutes, capCents, dailyLimit, hasKey, clock = Date.now}) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout=500;
    CREATE TABLE IF NOT EXISTS samples(
      win INTEGER PRIMARY KEY, at INTEGER NOT NULL, payload TEXT NOT NULL,
      result TEXT, settledAt INTEGER, checkedAt INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS observations(
      win INTEGER, at INTEGER, payload TEXT NOT NULL, PRIMARY KEY(win,at)
    );
  `);
  const rows = db.prepare('SELECT * FROM samples ORDER BY win');
  const training = db.prepare('SELECT * FROM samples WHERE settledAt < ? AND win < ? ORDER BY win DESC LIMIT 500');
  const decode = r => {
    const sample = JSON.parse(r.payload);
    return {...sample, settledAt:r.settledAt, result:r.result, win:r.result ? Number(sample.side === r.result) : null};
  };
  let history = [], activeWin = -1, captured = false, held = null;
  let nextBook = 0, nextQuote = 0, nextSettlement = 0, busy = false, cached;
  let phase = 'Starting', sampleError = null, settlementError = null;
  let quoteError = null;
  const minimum = Math.max(5,minMinutes) * 60000;
  const cap = Math.min(70,capCents);

  async function settle(now) {
    const pending = db.prepare(`SELECT win,payload FROM samples WHERE settledAt IS NULL
      AND win < ? AND checkedAt <= ? ORDER BY checkedAt,win LIMIT 1`)
      .get(Math.floor(now / interval), now - 60000);
    if (!pending) return;
    db.prepare('UPDATE samples SET checkedAt=? WHERE win=?').run(now,pending.win);
    const {identity} = JSON.parse(pending.payload);
    const raw = await fetchMarket(identity.ticker);
    const side = finalSide(raw,pending.win,identity);
    settlementError = null;
    if (!side) return;
    db.prepare('UPDATE samples SET result=?,settledAt=? WHERE win=? AND result IS NULL')
      .run(side,clock(),pending.win);
    cached = null;
  }

  function info() {
    if (!cached) {
      const samples = rows.all().map(decode);
      const labels = samples.filter(s=>s.win != null).slice(-500);
      const wins = labels.filter(s=>s.win === 1).length;
      cached = {sampleCount:samples.length, settled:labels.length, wins, warmup, minimumClass,
        pending:samples.filter(s=>s.win == null).length,
        ready:labels.length >= warmup && Math.min(wins,labels.length-wins) >= minimumClass,
        latest:samples.at(-1) ?? null, comparison:compare(samples,dailyLimit)};
    }
    return {...cached,phase,sampleError:sampleError || quoteError,settlementError,hasKey};
  }

  function exportData(before = Infinity) {
    const cutoff = Number.isSafeInteger(before) ? before : Number.MAX_SAFE_INTEGER;
    const page = db.prepare('SELECT * FROM observations WHERE at < ? ORDER BY at DESC LIMIT 500').all(cutoff);
    const attempts = page.map(r=>JSON.parse(r.payload));
    const decisions = db.prepare('SELECT * FROM samples WHERE at = ? AND win = ?');
    const samples = attempts.filter(x=>x.accepted).map(x=>decode(decisions.get(x.at,x.windowId)));
    return {version:1, attempts, samples, before:page.length===500 ? page.at(-1).at : null};
  }

  function store(sample) {
    const {windowId, at, accepted} = sample;
    const json = JSON.stringify(sample);
    db.exec('BEGIN IMMEDIATE');
    try {
      if (accepted) db.prepare('INSERT INTO samples(win,at,payload) VALUES(?,?,?)').run(windowId,at,json);
      db.prepare('INSERT INTO observations VALUES(?,?,?)').run(windowId,at,json);
      db.exec('COMMIT');
    } catch(error) {
      db.exec('ROLLBACK');
      throw error;
    }
    cached = null;
  }

  async function sample() {
    const now = clock(), win = Math.floor(now / interval), close = (win+1)*interval;
    if (win !== activeWin) {
      history = [];
      held = null;
      activeWin = win;
      captured = !!db.prepare('SELECT 1 FROM samples WHERE win=?').get(win);
      nextQuote = nextBook = 0;
      sampleError = null;
      quoteError = null;
    }
    if (captured) { phase = 'Window recorded'; return; }
    if (close - now < minimum) { phase = 'Waiting for next window'; return; }
    if (now >= nextBook) {
      nextBook = now + 10000;
      const raw = await fetchMarket(tickerFor(win));
      const book = bookFrom(raw,win,cash,getSpot(),clock());
      check(book.at-now <= 5000, 'World response too slow');
      const prev = history.at(-1);
      if (prev) check(sameMarket(prev.identity,book.identity) && prev.strike === book.strike, 'World market changed');
      history = history.filter(x=>book.at-x.at<=150000);
      history.push(book);
      sampleError = null;
    }
    const book = history.at(-1), started = clock();
    if (!book || started-book.at > 15000) { held = null; return; }
    if (!hasKey) { phase = 'Waiting for DFLOW_API_KEY'; return; }
    const signal = getSignal(book.strike,started);
    if (!signal || started-win*interval < 120000) {
      held = null;
      phase = 'Monitoring World';
      return;
    }
    if (!held || held.side !== signal.side || started-held.last > 5000) {
      held = {side:signal.side,since:started,last:started};
    }
    held.last = started;
    if (started-held.since < signal.holdMs || started < nextQuote || close-started < minimum) return;
    nextQuote = started+30000;
    phase = 'Checking DFlow';
    const mint = signal.side === 'UP' ? book.identity.yesMint : book.identity.noMint;
    let quote;
    try {
      quote = await fetchQuote(mint);
    } catch (error) {
      quoteError = failure(error);
      store({windowId:win, identity:book.identity, started, at:clock(), accepted:false,
        side:signal.side, regime:signal.regime, error:quoteError});
      phase = 'Quote unavailable';
      held = null;
      return;
    }
    quoteError = null;
    const at = clock();
    check(at >= started && at < quote.deadline && at-started <= 10000 && close-at >= minimum,
      'Expired or late quote');
    check(quote.output === mint && quote.input === cash && quote.debit === 1000000,
      'Quote identity changed');
    const latest = getSignal(book.strike,at);
    check(latest && latest.side === signal.side && latest.regime === signal.regime &&
      latest.profile === signal.profile, 'Signal changed during quote');
    const row = features(latest, history, quote, at);
    const accepted = quote.withinCap === true && quote.worstCents <= cap;
    const prior = accepted ? training.all(started,win).map(decode) : [];
    const prediction = accepted ? predict(row,prior) : null;
    store({...row, windowId:win, identity:book.identity, at, started, accepted,
      quote:{mint, quoted:quote.quoted, minimum:quote.minimum, decimals:quote.decimals, deadline:quote.deadline},
      trainingCount:prior.length, prediction, edge:prediction == null ? null : prediction-row.worst});
    captured = accepted;
    phase = accepted ? 'Window recorded' : 'Above cap';
    sampleError = null;
  }

  function failure(error) {
    if (error.status === 400 && /route_not_found/.test(error.message)) return 'DFlow route unavailable';
    if (error.status) return 'HTTP '+error.status;
    return error.name === 'TimeoutError' ? 'Request timed out' : error.message.slice(0,100);
  }

  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const now = clock();
      if (now >= nextSettlement) {
        nextSettlement = now+15000;
        try { await settle(now); } catch(error) { settlementError = failure(error); }
      }
      try { await sample(); } catch(error) {
        held = null;
        sampleError = failure(error);
        phase = 'Retrying';
      }
    } finally {
      busy = false;
    }
  }
  return {tick,info,exportData,close:()=>db.close()};
}
