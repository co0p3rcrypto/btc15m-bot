import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const quant = require('./quant-core.cjs');
const {
  clamp, fmtNZ, computeSharedFeatures, computeRegimeGate, scoreFeaturesProb,
  regimeGateAdjust, diagnoseCallLoss, onlineLearnUpdate, updateRegimeLossAdj,
  rebuildLossAutopsies, replayJournalLearning, runWalkForwardTrainOnBars
} = quant;

// Load .env if present (no external dotenv dependency needed)
function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const k = line.slice(0, eq).trim();
    const v = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    if (!(k in process.env)) process.env[k] = v;
  }
}
loadDotEnv();

const WebSocketImpl = globalThis.WebSocket || (await import('ws')).default;

const CONFIG = {
  tgToken: (process.env.TELEGRAM_BOT_TOKEN || '').trim(),
  tgChatId: (process.env.TELEGRAM_CHAT_ID || '').trim(),
  entryTiming: (process.env.ENTRY_TIMING || 'hyper').trim(),
  minGrade: (process.env.MIN_GRADE || 'A').trim(),
  sideMode: (process.env.SIDE_MODE || 'both').trim(),
  notifyPreAlert: process.env.NOTIFY_PRE_ALERT === 'true',
  tgCommands: process.env.TELEGRAM_COMMANDS !== 'false',
  port: Number(process.env.PORT || 3000),
  dataDir: path.resolve(process.cwd(), process.env.DATA_DIR || './data'),
};

fs.mkdirSync(CONFIG.dataDir, { recursive: true });
const STATE_FILE = path.join(CONFIG.dataDir, 'state.json');
const JOURNAL_FILE = path.join(CONFIG.dataDir, 'journal.json');

const state = {
  candles1m: [],
  priceToBeat: 0,
  ptbWindowId: -1,
  currentWindowId: Math.floor(Date.now() / 900000),
  kalshiCloseMs: 0,
  kalshiStrikeCloseMs: 0,
  kalshiTicker: '',
  kalshiEventTicker: '',
  kalshiLiveBrti: 0,
  kalshiLiveBrtiMs: 0,
  kalshiYesAsk: null,
  kalshiNoAsk: null,
  cbSpot: 0,
  cbSpotMs: 0,
  krakenSpot: 0,
  krakenSpotMs: 0,
  usdSpot: 0,
  usdSpotMs: 0,
  usdAdj: 0,
  obRatio: 1.0,
  wsTrades: [],
  lastTickMs: 0,
  isStale: true,
  entryTiming: CONFIG.entryTiming,
  minGrade: CONFIG.minGrade,
  sideMode: CONFIG.sideMode,
  weights: new Array(19).fill(0.5),
  anchorWeights: new Array(19).fill(0.5),
  contWeights: [],
  anchorContWeights: [],
  featMean: [],
  featStd: [],
  plattA: 1.0,
  plattB: 0.0,
  plattChop: null,
  gbdt: null,
  blendAlpha: 0.8,
  calConfig: null,
  regimeLossAdj: null,
  lossAutopsies: [],
  windowHistory: [],
  learnStats: { windows: 0, wins: 0, aTotal: 0, aWins: 0, upTotal: 0, upWins: 0, dnTotal: 0, dnWins: 0 },
  learnedTs: new Set(),
  lastTrainMs: 0,
  oosWinPct: 0,
  oosBreakEven: 0,
  oosEv: 0,
  activeWindowCall: null,
  pendingSignalHold: null,
  preAlertKey: '',
  lastPred: null,
};

function readJsonSafe(file, fallback) {
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    console.error(`[disk] failed reading ${file}:`, e.message);
  }
  return fallback;
}

function writeJsonSafe(file, data) {
  try {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
  } catch (e) {
    console.error(`[disk] failed writing ${file}:`, e.message);
  }
}

function loadPersistedState() {
  const saved = readJsonSafe(STATE_FILE, null);
  if (saved) {
    for (const k of [
      'weights', 'anchorWeights', 'contWeights', 'anchorContWeights',
      'featMean', 'featStd', 'plattA', 'plattB', 'plattChop', 'gbdt',
      'blendAlpha', 'calConfig', 'regimeLossAdj', 'lossAutopsies',
      'windowHistory', 'learnStats', 'lastTrainMs', 'oosWinPct', 'oosBreakEven', 'oosEv'
    ]) {
      if (saved[k] !== undefined) state[k] = saved[k];
    }
    if (Array.isArray(saved.learnedTs)) state.learnedTs = new Set(saved.learnedTs);
  } else {
    const seed = readJsonSafe(path.resolve(process.cwd(), 'seed_log.json'), null);
    if (seed && Array.isArray(seed.windowHistory)) {
      state.windowHistory = seed.windowHistory.slice(0, 100);
      if (Array.isArray(seed.lossAutopsies)) state.lossAutopsies = seed.lossAutopsies.slice(0, 20);
      if (seed.regimeLossAdj) state.regimeLossAdj = seed.regimeLossAdj;
      state.learnStats.windows = state.windowHistory.length;
      state.learnStats.wins = state.windowHistory.filter(x => x.win).length;
      const aRows = state.windowHistory.filter(x => x.grade === 'A');
      state.learnStats.aTotal = aRows.length;
      state.learnStats.aWins = aRows.filter(x => x.win).length;
      const upRows = state.windowHistory.filter(x => x.call === 'UP');
      state.learnStats.upTotal = upRows.length;
      state.learnStats.upWins = upRows.filter(x => x.win).length;
      const dnRows = state.windowHistory.filter(x => x.call === 'DOWN');
      state.learnStats.dnTotal = dnRows.length;
      state.learnStats.dnWins = dnRows.filter(x => x.win).length;
      console.log(`[seed] loaded ${state.windowHistory.length} calls from seed_log.json`);
    }
  }
  const journal = readJsonSafe(JOURNAL_FILE, []);
  return Array.isArray(journal) ? journal : [];
}

function savePersistedState() {
  const tsList = Array.from(state.learnedTs).sort((a, b) => b - a).slice(0, 200);
  state.learnedTs = new Set(tsList);
  writeJsonSafe(STATE_FILE, {
    weights: state.weights,
    anchorWeights: state.anchorWeights,
    contWeights: state.contWeights,
    anchorContWeights: state.anchorContWeights,
    featMean: state.featMean,
    featStd: state.featStd,
    plattA: state.plattA,
    plattB: state.plattB,
    plattChop: state.plattChop,
    gbdt: state.gbdt,
    blendAlpha: state.blendAlpha,
    calConfig: state.calConfig,
    regimeLossAdj: state.regimeLossAdj,
    lossAutopsies: (state.lossAutopsies || []).slice(0, 20),
    windowHistory: (state.windowHistory || []).slice(0, 100),
    learnStats: state.learnStats,
    learnedTs: tsList,
    lastTrainMs: state.lastTrainMs,
    oosWinPct: state.oosWinPct,
    oosBreakEven: state.oosBreakEven,
    oosEv: state.oosEv,
  });
}

function appendJournalRow(row) {
  const rows = readJsonSafe(JOURNAL_FILE, []);
  const next = Array.isArray(rows) ? rows : [];
  next.unshift(row);
  writeJsonSafe(JOURNAL_FILE, next.slice(0, 500));
}

// =========================================================================
// TELEGRAM MESSAGING & COMMANDS
// =========================================================================
async function sendTelegram(text) {
  if (!CONFIG.tgToken || !CONFIG.tgChatId) {
    console.log('[tg-dry]', text.replace(/\n/g, ' | '));
    return;
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${CONFIG.tgToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: CONFIG.tgChatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      console.error('[tg] send error:', res.status, errText);
    }
  } catch (e) {
    console.error('[tg] send exception:', e.message);
  }
}

function fmtUsd(n) {
  return Number.isFinite(n) ? '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '--';
}

function getRecordSummary() {
  const hist = state.windowHistory || [];
  const w = hist.filter(x => x.win).length;
  const l = hist.length - w;
  const wr = hist.length ? ((w / hist.length) * 100).toFixed(1) : '0.0';
  return { w, l, wr, total: hist.length };
}

async function handleTelegramCommand(text) {
  const cmd = (text || '').trim().split(/\s+/)[0].toLowerCase();
  if (cmd === '/status') {
    const nowSec = Math.floor(Date.now() / 1000);
    const rem = 900 - (nowSec % 900);
    const mm = String(Math.floor(rem / 60)).padStart(2, '0');
    const ss = String(rem % 60).padStart(2, '0');
    const lastC = state.candles1m[state.candles1m.length - 1]?.close || state.usdSpot;
    const rec = getRecordSummary();
    const ac = state.activeWindowCall;
    const callLine = ac && ac.windowId === state.currentWindowId
      ? `<b>ARMED:</b> ${ac.direction === 'LONG' ? 'UP' : 'DOWN'} (${ac.grade}) @ ${fmtUsd(ac.entryPrice)} · MFE $${(ac.mfeUsd || 0).toFixed(0)} / MAE $${(ac.maeUsd || 0).toFixed(0)}`
      : (state.lastPred?.blockReason ? `<b>Gate:</b> ${state.lastPred.blockReason}` : 'Waiting for A-call...');
    await sendTelegram(
      `<b>BTC 15m Bot Status</b>\n` +
      `BTC: <code>${fmtUsd(lastC)}</code> | PTB: <code>${fmtUsd(state.priceToBeat)}</code>\n` +
      `Window: <code>${mm}:${ss}</code> left | Feed: ${state.isStale ? 'STALE' : 'LIVE'}\n` +
      `${callLine}\n` +
      `Record: <b>${rec.w}W-${rec.l}L (${rec.wr}%)</b>`
    );
  } else if (cmd === '/stats') {
    const rec = getRecordSummary();
    const recent = (state.windowHistory || []).slice(0, 6).map(r =>
      `${r.win ? '✅' : '❌'} ${r.label} ${r.call} (${r.grade}) ${r.regime || ''} · MFE$${Math.round(r.mfeUsd || 0)}/MAE$${Math.round(r.maeUsd || 0)}`
    ).join('\n') || 'No settled calls yet.';
    await sendTelegram(`<b>BTC 15m Journal (${rec.w}W-${rec.l}L · ${rec.wr}%)</b>\n${recent}`);
  } else if (cmd === '/train') {
    await sendTelegram('Starting Deep-Train + journal replay...');
    const ok = await runDeepTrainAndReplay('manual');
    await sendTelegram(ok
      ? `Deep-Train complete · OOS ${state.oosWinPct.toFixed(1)}% (BE ${(state.oosBreakEven * 100).toFixed(1)}%) · EV ${(state.oosEv * 100).toFixed(1)}¢`
      : 'Deep-Train skipped (insufficient 1m history).');
  } else if (cmd === '/help' || cmd === '/start') {
    await sendTelegram('<b>Commands:</b>\n/status — Live price, PTB & active call\n/stats — Win/loss record & recent calls\n/train — Run Deep-Train + journal replay');
  }
}

async function startTelegramPolling() {
  if (!CONFIG.tgToken || !CONFIG.tgChatId || !CONFIG.tgCommands) return;
  let offset = 0;
  const poll = async () => {
    try {
      const res = await fetch(`https://api.telegram.org/bot${CONFIG.tgToken}/getUpdates?timeout=25&offset=${offset}`);
      if (res.ok) {
        const j = await res.json();
        for (const upd of (j.result || [])) {
          offset = upd.update_id + 1;
          const msg = upd.message;
          if (msg && String(msg.chat?.id) === CONFIG.tgChatId && msg.text?.startsWith('/')) {
            await handleTelegramCommand(msg.text);
          }
        }
      }
    } catch (_) {}
    setTimeout(poll, 1500);
  };
  poll();
}

// =========================================================================
// HISTORICAL BARS, DEEP-TRAIN & JOURNAL REPLAY
// =========================================================================
async function fetchHistorical1mBars(totalBars = 3600) {
  const out = [];
  let endTime = Date.now();
  const chunks = Math.ceil(totalBars / 1000);
  for (let i = 0; i < chunks; i++) {
    const url = `https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=1000&endTime=${endTime}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) break;
    const raw = await res.json();
    if (!Array.isArray(raw) || !raw.length) break;
    const parsed = raw.map(k => ({
      time: Math.floor(Number(k[0]) / 1000),
      open: Number(k[1]),
      high: Number(k[2]),
      low: Number(k[3]),
      close: Number(k[4]),
      volume: Number(k[5]),
      takerBuyVol: Number(k[9]) || 0,
    }));
    out.unshift(...parsed);
    endTime = Number(raw[0][0]) - 60000;
    if (raw.length < 1000) break;
  }
  const dedup = new Map();
  for (const b of out) dedup.set(b.time, b);
  return Array.from(dedup.values()).sort((a, b) => a.time - b.time);
}

function applyJournalReplay(journalRows, fromAnchors = true) {
  const all = (journalRows || []).filter(r => r && Number.isFinite(r.ts));
  state.lossAutopsies = rebuildLossAutopsies(all).slice(0, 20);
  const liveRows = all.filter(r => Array.isArray(r.votes) && r.votes.length);
  const anchorsMatch = Array.isArray(state.anchorWeights) && state.anchorWeights.length === state.weights.length
    && Array.isArray(state.anchorContWeights) && state.anchorContWeights.length === state.contWeights.length;

  let res = null;
  if (fromAnchors && anchorsMatch) {
    const newest = liveRows.slice().sort((a, b) => b.ts - a.ts).slice(0, 40);
    if (newest.length) {
      res = replayJournalLearning({
        weights: state.weights, contWeights: state.contWeights,
        anchorWeights: state.anchorWeights, anchorContWeights: state.anchorContWeights,
        featMean: state.featMean, featStd: state.featStd, regimeLossAdj: null
      }, newest, Date.now());
    }
    all.forEach(r => state.learnedTs.add(r.ts));
  } else {
    const unlearned = liveRows.filter(r => !state.learnedTs.has(r.ts));
    if (unlearned.length) {
      res = replayJournalLearning({
        weights: state.weights, contWeights: state.contWeights,
        anchorWeights: state.anchorWeights, anchorContWeights: state.anchorContWeights,
        featMean: state.featMean, featStd: state.featStd, regimeLossAdj: state.regimeLossAdj
      }, unlearned, Date.now(), { fromAnchors: false });
      unlearned.forEach(r => state.learnedTs.add(r.ts));
    }
  }
  if (res && res.appliedCount) {
    state.weights = res.weights;
    state.contWeights = res.contWeights;
    state.regimeLossAdj = res.regimeLossAdj;
    console.log(`[journal] replayed ${res.appliedCount} calls onto anchors`);
  }
}

async function runDeepTrainAndReplay(reason = 'auto') {
  try {
    const bars = await fetchHistorical1mBars(3600);
    if (bars.length < 400) return false;
    state.candles1m = bars.slice(-900);
    const res = runWalkForwardTrainOnBars(bars, state.entryTiming);
    if (!res) return false;

    state.weights = res.weights;
    state.anchorWeights = res.anchorWeights;
    state.contWeights = res.contWeights;
    state.anchorContWeights = res.anchorContWeights;
    state.featMean = res.featMean;
    state.featStd = res.featStd;
    state.plattA = res.plattA;
    state.plattB = res.plattB;
    state.plattChop = res.plattChop || null;
    state.gbdt = res.gbdt || null;
    state.blendAlpha = Number.isFinite(res.blendAlpha) ? res.blendAlpha : 0.8;
    state.calConfig = res.calConfig;
    state.oosWinPct = res.lateWinPct || 0;
    state.oosBreakEven = res.oosBreakEven || 0;
    state.oosEv = res.oosEv || 0;
    state.lastTrainMs = Date.now();

    const journal = readJsonSafe(JOURNAL_FILE, []);
    applyJournalReplay(journal, true);
    savePersistedState();
    console.log(`[train:${reason}] bars=${bars.length} OOS=${state.oosWinPct.toFixed(1)}% EV=${(state.oosEv * 100).toFixed(1)}c`);
    return true;
  } catch (e) {
    console.error('[train] error:', e.message);
    return false;
  }
}

// =========================================================================
// LIVE FEEDS (KALSHI PTB + COINBASE + KRAKEN + BINANCE)
// =========================================================================
function hasActiveKalshiPtb() {
  return state.kalshiStrikeCloseMs > Date.now() && state.priceToBeat > 0;
}

function getCompositeUsdSpot() {
  const now = Date.now();
  const cbOk = state.cbSpot > 0 && (now - state.cbSpotMs) < 15000;
  const krOk = state.krakenSpot > 0 && (now - state.krakenSpotMs) < 15000;
  if (cbOk && krOk) return (state.cbSpot + state.krakenSpot) * 0.5;
  return cbOk ? state.cbSpot : (krOk ? state.krakenSpot : state.usdSpot);
}

function blendUsdIndexTick(src, price) {
  if (!Number.isFinite(price) || price <= 0) return;
  const now = Date.now();
  if (src === 'coinbase') { state.cbSpot = price; state.cbSpotMs = now; }
  else if (src === 'kraken') { state.krakenSpot = price; state.krakenSpotMs = now; }
  const spot = getCompositeUsdSpot();
  if (!spot) return;
  state.usdSpot = spot;
  state.usdSpotMs = now;
  const lastC = state.candles1m[state.candles1m.length - 1];
  if (lastC && lastC.close > 0) {
    const rawBin = lastC.close - state.usdAdj;
    if (Math.abs(spot - rawBin) < spot * 0.02) {
      state.usdAdj = state.usdAdj ? (state.usdAdj * 0.7 + (spot - rawBin) * 0.3) : (spot - rawBin);
    }
  }
}

async function pollKalshiPtb() {
  try {
    const res = await fetch('https://api.elections.kalshi.com/trade-api/v2/markets?series_ticker=KXBTC15M&status=open&limit=5', {
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return;
    const j = await res.json();
    const list = Array.isArray(j.markets) ? j.markets : [];
    const nowMs = Date.now();
    const active = list
      .filter(m => m.close_time && Date.parse(m.close_time) > nowMs)
      .sort((a, b) => Date.parse(a.close_time) - Date.parse(b.close_time))[0];
    if (!active) return;

    state.kalshiTicker = active.ticker || '';
    state.kalshiEventTicker = active.event_ticker || '';
    state.kalshiCloseMs = Date.parse(active.close_time);
    state.kalshiYesAsk = Number.isFinite(Number(active.yes_ask)) ? Number(active.yes_ask) : null;
    state.kalshiNoAsk = Number.isFinite(Number(active.no_ask)) ? Number(active.no_ask) : null;

    const strike = Number(active.floor_strike);
    const refSpot = getCompositeUsdSpot() || state.candles1m[state.candles1m.length - 1]?.close || 0;
    if (Number.isFinite(strike) && strike > 0 && (!refSpot || Math.abs(strike - refSpot) < refSpot * 0.08)) {
      state.priceToBeat = strike;
      state.ptbWindowId = state.currentWindowId;
      state.kalshiStrikeCloseMs = state.kalshiCloseMs;
    }
    if (state.kalshiEventTicker) {
      fetch(`https://api.elections.kalshi.com/trade-api/v2/live_data/events/${encodeURIComponent(state.kalshiEventTicker)}`, {
        signal: AbortSignal.timeout(2000),
      }).then(r => r.ok ? r.json() : null).then(ld => {
        const val = Number(ld?.live_data?.value ?? ld?.value);
        if (Number.isFinite(val) && val > 1000 && (!refSpot || Math.abs(val - refSpot) < refSpot * 0.08)) {
          state.kalshiLiveBrti = val;
          state.kalshiLiveBrtiMs = Date.now();
        }
      }).catch(() => {});
    }
  } catch (_) {}
}

function connectKrakenWs() {
  const ws = new WebSocketImpl('wss://ws.kraken.com/v2');
  ws.onopen = () => {
    ws.send(JSON.stringify({ method: 'subscribe', params: { channel: 'ticker', symbol: ['BTC/USD'] } }));
  };
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(String(ev.data));
      if (msg.channel === 'ticker' && Array.isArray(msg.data) && msg.data[0]?.last) {
        blendUsdIndexTick('kraken', Number(msg.data[0].last));
      }
    } catch (_) {}
  };
  ws.onclose = () => setTimeout(connectKrakenWs, 4000);
  ws.onerror = () => { try { ws.close(); } catch (_) {} };
}

function connectCoinbaseWs() {
  const ws = new WebSocketImpl('wss://ws-feed.exchange.coinbase.com');
  ws.onopen = () => {
    ws.send(JSON.stringify({ type: 'subscribe', product_ids: ['BTC-USD'], channels: ['ticker', 'matches'] }));
  };
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(String(ev.data));
      if (msg.type === 'ticker' && msg.price) {
        blendUsdIndexTick('coinbase', Number(msg.price));
      } else if (msg.type === 'match' && msg.size && msg.price) {
        const now = Date.now();
        const qty = Number(msg.size);
        const signed = msg.side === 'sell' ? qty : -qty; // Coinbase 'sell' = taker buy
        state.wsTrades.push({ t: now, q: signed });
        if (state.wsTrades.length > 4000) state.wsTrades = state.wsTrades.filter(x => now - x.t <= 920000);
        blendUsdIndexTick('coinbase', Number(msg.price));
      }
    } catch (_) {}
  };
  ws.onclose = () => setTimeout(connectCoinbaseWs, 2500);
  ws.onerror = () => { try { ws.close(); } catch (_) {} };
}

function connectBinanceWs() {
  const ws = new WebSocketImpl('wss://stream.binance.com:9443/stream?streams=btcusdt@kline_1m/btcusdt@trade/btcusdt@depth20@1000ms');
  ws.onmessage = (ev) => {
    try {
      const payload = JSON.parse(String(ev.data));
      const stream = payload.stream || '';
      const d = payload.data;
      if (!d) return;

      if (stream.includes('@depth20')) {
        const bidV = (d.bids || []).reduce((s, x) => s + Number(x[1]), 0);
        const askV = (d.asks || []).reduce((s, x) => s + Number(x[1]), 0);
        if (askV > 0) state.obRatio = clamp(bidV / askV, 0.2, 5.0);
        return;
      }

      if (stream.includes('@trade')) {
        const p = Number(d.p) + state.usdAdj;
        state.lastTickMs = Date.now();
        state.isStale = false;
        const last = state.candles1m[state.candles1m.length - 1];
        if (last) {
          last.close = p;
          if (p > last.high) last.high = p;
          if (p < last.low) last.low = p;
        }
        return;
      }

      if (stream.includes('@kline_1m') && d.k) {
        const k = d.k;
        const t = Math.floor(Number(k.t) / 1000);
        const bar = {
          time: t,
          open: Number(k.o) + state.usdAdj,
          high: Number(k.h) + state.usdAdj,
          low: Number(k.l) + state.usdAdj,
          close: Number(k.c) + state.usdAdj,
          volume: Number(k.v),
          takerBuyVol: Number(k.V) || 0,
        };
        const arr = state.candles1m;
        const last = arr[arr.length - 1];
        if (last && last.time === t) arr[arr.length - 1] = bar;
        else if (!last || t > last.time) {
          arr.push(bar);
          if (arr.length > 900) arr.shift();
        }
        state.lastTickMs = Date.now();
        state.isStale = false;
      }
    } catch (_) {}
  };
  ws.onclose = () => setTimeout(connectBinanceWs, 2500);
  ws.onerror = () => { try { ws.close(); } catch (_) {} };
}

// =========================================================================
// LIVE SIGNAL EVALUATION & SETTLEMENT LOOP
// =========================================================================
function computeGradeForSignal({ feat, remMins, ptb, direction, modelUpProb, dominantHits, netMargin, dominantScore, isStale }) {
  const upWinRate = (state.learnStats.upTotal || 0) >= 15 ? (state.learnStats.upWins / state.learnStats.upTotal) : 0.55;
  const dnWinRate = (state.learnStats.dnTotal || 0) >= 15 ? (state.learnStats.dnWins / state.learnStats.dnTotal) : 0.55;
  const sideAllowed = state.sideMode === 'both' ? true
    : state.sideMode === 'short' ? (direction === 'SHORT')
    : (direction === 'LONG' ? upWinRate >= 0.52 : dnWinRate >= 0.52);

  const cfg = (state.calConfig && (direction === 'LONG' ? state.calConfig.up : state.calConfig.dn)) || { p: 0.54, margin: 1, ema: 'any', ptbZ: 0.35 };
  const prof = state.entryTiming || 'hyper';
  const rAdj = regimeGateAdjust(state.calConfig, feat, direction);
  const lossDz = (state.regimeLossAdj && state.regimeLossAdj[feat.regime] && Number.isFinite(state.regimeLossAdj[feat.regime].dz)) ? state.regimeLossAdj[feat.regime].dz : 0;
  const baseZ = Math.max(0.02, (cfg.ptbZ || (prof === 'turbo' ? 0.14 : 0.35)) + rAdj.dz + lossDz);
  const dynPtbZ = baseZ + feat.timeProgress * (prof === 'turbo' ? 0.12 : prof === 'hyper' ? 0.25 : 0.55);
  const ptbDirOk = direction === 'LONG' ? (feat.ptbZ >= dynPtbZ && feat.cur.close > ptb) : (feat.ptbZ <= -dynPtbZ && feat.cur.close < ptb);
  const emaOk = cfg.ema === 'any' ? true
    : cfg.ema === 'trend' ? (direction === 'LONG' ? feat.cur.close > feat.e50 : feat.cur.close < feat.e50)
    : (direction === 'LONG' ? feat.cur.close < feat.e50 : feat.cur.close > feat.e50);
  const macroAligned = emaOk && ptbDirOk;
  const gate0 = computeRegimeGate(feat, direction, prof);
  const gate = (rAdj.blocked && gate0.armed) ? { armed: false, reason: rAdj.reason, regime: gate0.regime } : gate0;
  const probAdj = (prof === 'turbo' || prof === 'hyper') ? -3 : prof === 'aggro' ? 0 : prof === 'early' ? 1 : 3;
  const probConviction = Math.abs(modelUpProb - 50);
  const minProbConv = Math.max(3, Math.round((prof === 'turbo' ? 5 : 6) + feat.timeProgress * (prof === 'turbo' ? 4 : 10)) + probAdj) + rAdj.dp * 100;
  const minDomHits = (prof === 'turbo' || prof === 'hyper') ? 4 : (remMins <= 6 ? 6 : 5) + (prof === 'late' ? 1 : 0);

  let grade = 'C';
  if (!isStale && dominantHits >= minDomHits && netMargin >= 1 && probConviction >= minProbConv && feat.reversals < 6 && macroAligned && sideAllowed && gate.armed) {
    grade = 'A';
  } else if (!isStale && dominantHits >= 5 && netMargin >= 1 && (probConviction >= 5 || dominantScore >= 2.0)) {
    grade = 'B';
  }
  return { grade, macroAligned, gateArmed: gate.armed, blockReason: gate.reason, regime: gate.regime, zReq: dynPtbZ };
}

function getWsCvdStats() {
  const now = Date.now();
  const valid = state.wsTrades.filter(x => now - x.t <= 900000);
  if (valid.length < 25) return null;
  const spanMs = now - valid[0].t;
  let cvd1m = 0, cvd5m = 0, cvd15m = 0;
  for (const x of valid) {
    const age = now - x.t;
    cvd15m += x.q;
    if (age <= 300000) cvd5m += x.q;
    if (age <= 60000) cvd1m += x.q;
  }
  return { n: valid.length, spanMs, cvd1m, cvd5m, cvd15m };
}

async function settlePreviousWindow(winId) {
  const callToSettle = state.activeWindowCall;
  if (!callToSettle || callToSettle.windowId >= winId || callToSettle.ptb <= 0) return;
  const lastC = state.candles1m[state.candles1m.length - 1]?.close || state.usdSpot;
  if (!lastC) return;

  const actualUp = lastC > callToSettle.ptb;
  const isWin = (callToSettle.direction === 'LONG') === actualUp;
  const predUp = callToSettle.direction === 'LONG';

  state.learnStats.windows += 1;
  if (isWin) state.learnStats.wins += 1;
  if (callToSettle.grade === 'A') {
    state.learnStats.aTotal += 1;
    if (isWin) state.learnStats.aWins += 1;
  }
  if (predUp) { state.learnStats.upTotal += 1; if (isWin) state.learnStats.upWins += 1; }
  else { state.learnStats.dnTotal += 1; if (isWin) state.learnStats.dnWins += 1; }

  let autopsy = null;
  if (!isWin && callToSettle.grade === 'A' && callToSettle.snap) {
    try {
      const armBucket = Math.floor(callToSettle.snap.armTime / 60) * 60;
      const pathBars = state.candles1m.filter(b => b.time >= armBucket && b.time <= winId * 900 - 60);
      autopsy = diagnoseCallLoss(callToSettle.snap, pathBars, actualUp, state);
    } catch (_) {}
  }

  let learnInfo = null;
  if (callToSettle.snap) {
    const upd = onlineLearnUpdate(state, callToSettle.snap, actualUp, {
      wrongVoteIdx: autopsy ? autopsy.wrongVotes.map(x => x.i) : [],
      wrongFeatIdx: autopsy ? autopsy.wrongFeatures.map(x => x.j) : []
    });
    state.weights = upd.weights;
    state.contWeights = upd.contWeights;
    learnInfo = { surprise: +upd.surprise.toFixed(3), maxDelta: +upd.maxDelta.toFixed(4) };
  }
  if (callToSettle.grade === 'A') {
    state.regimeLossAdj = updateRegimeLossAdj(state.regimeLossAdj, callToSettle.regime || 'CHOP', isWin);
  }

  const atrRef = Math.max(1, callToSettle.atrAtArm || 1);
  const ts = Date.now();
  state.learnedTs.add(ts);

  const settleMeta = {
    regime: callToSettle.regime || '--',
    profile: callToSettle.profile || state.entryTiming,
    cvdAlign: callToSettle.cvdAlign || '--',
    distPtbAtr: Number.isFinite(callToSettle.distPtbAtr) ? +callToSettle.distPtbAtr.toFixed(2) : null,
    mfeUsd: +(callToSettle.mfeUsd || 0).toFixed(1),
    maeUsd: +(callToSettle.maeUsd || 0).toFixed(1),
    mfeAtr: +((callToSettle.mfeUsd || 0) / atrRef).toFixed(2),
    maeAtr: +((callToSettle.maeUsd || 0) / atrRef).toFixed(2),
    prob: Number.isFinite(callToSettle.prob) ? callToSettle.prob : null,
  };

  appendJournalRow({
    ts,
    ptb: callToSettle.ptb,
    closePrice: lastC,
    predictedDir: callToSettle.direction,
    grade: callToSettle.grade,
    actualUp,
    win: isWin,
    votes: callToSettle.votes,
    contFeatures: callToSettle.snap?.contFeatures ? callToSettle.snap.contFeatures.map(v => +Number(v || 0).toFixed(4)) : null,
    ...settleMeta,
    learn: learnInfo,
    autopsy: autopsy ? {
      mode: autopsy.mode, line: autopsy.line, suggestion: autopsy.suggestion,
      secondary: autopsy.secondary, wrongVotes: autopsy.wrongVotes,
      wrongFeatures: autopsy.wrongFeatures, stats: autopsy.stats
    } : null,
  });

  if (autopsy) {
    state.lossAutopsies.unshift({
      label: fmtNZ((winId - 1) * 900000),
      call: predUp ? 'UP' : 'DOWN',
      regime: callToSettle.regime || '--',
      mode: autopsy.mode,
      line: autopsy.line,
    });
    state.lossAutopsies = state.lossAutopsies.slice(0, 20);
  }

  state.windowHistory.unshift({
    live: true,
    ts,
    label: fmtNZ((winId - 1) * 900000),
    call: predUp ? 'UP' : 'DOWN',
    grade: callToSettle.grade === 'B' ? 'B+' : callToSettle.grade,
    actual: actualUp ? 'UP' : 'DOWN',
    win: isWin,
    ...settleMeta,
    autopsy: autopsy ? autopsy.label : undefined,
  });
  state.windowHistory = state.windowHistory.slice(0, 100);
  savePersistedState();

  const rec = getRecordSummary();
  await sendTelegram(
    `${isWin ? '✅ <b>WIN</b>' : '❌ <b>LOSS</b>'} · ${predUp ? 'UP' : 'DOWN'} (${callToSettle.grade}) · ${callToSettle.regime}\n` +
    `PTB: <code>${fmtUsd(callToSettle.ptb)}</code> → Close: <code>${fmtUsd(lastC)}</code>\n` +
    `MFE: $${settleMeta.mfeUsd.toFixed(0)} / MAE: $${settleMeta.maeUsd.toFixed(0)} | Record: <b>${rec.w}W-${rec.l}L (${rec.wr}%)</b>` +
    (autopsy ? `\nAutopsy: <i>${autopsy.line}</i>` : '')
  );
}

async function tick1s() {
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const winId = Math.floor(nowSec / 900);

  if (state.lastTickMs && nowMs - state.lastTickMs > 15000) state.isStale = true;

  if (winId !== state.currentWindowId) {
    await settlePreviousWindow(winId);
    state.currentWindowId = winId;
    state.activeWindowCall = null;
    state.pendingSignalHold = null;
    state.preAlertKey = '';
    if (!hasActiveKalshiPtb()) {
      const wStartSec = winId * 900;
      const bar = state.candles1m.find(b => b.time === wStartSec - 60) || state.candles1m[state.candles1m.length - 1];
      if (bar) {
        state.priceToBeat = (bar.open + bar.high + bar.low + bar.close) / 4;
        state.ptbWindowId = winId;
      }
    }
  }

  if (state.candles1m.length < 60 || !state.priceToBeat) return;
  const remMins = Math.max(0.05, (900 - (nowSec % 900)) / 60);
  const wsCvd = getWsCvdStats();
  const cvdRawOverride = wsCvd ? (wsCvd.cvd15m / Math.max(1, state.candles1m.slice(-15).reduce((s, b) => s + b.volume, 0) / 15)) * 12 : null;
  const cvdDivOverride = (wsCvd && wsCvd.n >= 25 && wsCvd.spanMs >= 300000) ? { d1m: wsCvd.cvd1m, d5m: wsCvd.cvd5m, d15m: wsCvd.cvd15m } : null;

  const feat = computeSharedFeatures(state.candles1m, state.candles1m.length - 1, state.priceToBeat, remMins, state.obRatio, cvdRawOverride, null, null, null, null, cvdDivOverride);
  if (!feat) return;

  let bullHits = 0, bearHits = 0, signedNet = 0, absWeightSum = 0;
  feat.confluences.forEach((x, idx) => {
    const w = state.weights[idx] ?? 1.0;
    if (x.vote === 1) bullHits++;
    else if (x.vote === -1) bearHits++;
    signedNet += x.vote * Math.max(0.20, Math.abs(w));
    absWeightSum += Math.max(0.20, Math.abs(w));
  });
  const normNet = signedNet * (feat.confluences.length / Math.max(1, absWeightSum));
  const { prob } = scoreFeaturesProb(feat.votes, feat.contFeatures, state, feat.regime);
  const modelUpProb = clamp(Math.round(prob * 100), 6, 94);
  const direction = modelUpProb >= 50 ? 'LONG' : 'SHORT';
  const dominantHits = Math.max(bullHits, bearHits);
  const netMargin = dominantHits - Math.min(bullHits, bearHits);

  const g = computeGradeForSignal({
    feat, remMins, ptb: state.priceToBeat, direction, modelUpProb,
    dominantHits, netMargin, dominantScore: Math.abs(normNet), isStale: state.isStale
  });
  state.lastPred = { ...g, direction, modelUpProb, ptbZ: feat.ptbZ, remMins, close: feat.cur.close };

  // Arming state machine (exact parity with browser UI)
  const gradeOk = state.minGrade === 'A' ? (g.grade === 'A') : (g.grade === 'A' || g.grade === 'B');
  if (!state.activeWindowCall || state.activeWindowCall.windowId !== state.currentWindowId) {
    if (gradeOk && g.gateArmed) {
      if (!state.pendingSignalHold || state.pendingSignalHold.windowId !== state.currentWindowId || state.pendingSignalHold.direction !== direction) {
        state.pendingSignalHold = { windowId: state.currentWindowId, direction, firstSeenMs: nowMs };
        const preKey = `${state.currentWindowId}:${direction}`;
        if (CONFIG.notifyPreAlert && g.grade === 'A' && state.preAlertKey !== preKey) {
          state.preAlertKey = preKey;
          await sendTelegram(`⏳ <b>CONFIRMING ${direction === 'LONG' ? 'UP' : 'DOWN'} (A)</b> · ${g.regime} · Prob ${direction === 'LONG' ? modelUpProb : 100 - modelUpProb}%`);
        }
      }
      const holdReq = state.entryTiming === 'turbo' ? 8 : state.entryTiming === 'hyper' ? 12 : 20;
      const holdSecs = Math.floor((nowMs - state.pendingSignalHold.firstSeenMs) / 1000);
      if (holdSecs >= holdReq) {
        state.activeWindowCall = {
          windowId: state.currentWindowId,
          armMs: nowMs,
          votes: feat.confluences.map(x => x.vote),
          direction,
          grade: g.grade,
          ptb: state.priceToBeat,
          entryPrice: feat.cur.close,
          atrAtArm: Math.max(1, feat.atr1m),
          regime: g.regime || 'CHOP',
          profile: state.entryTiming,
          cvdAlign: Math.sign(feat.cvdNorm) === (direction === 'LONG' ? 1 : -1) ? 'ALIGNED' : (Math.abs(feat.cvdNorm) < 0.15 ? 'NEUTRAL' : 'AGAINST'),
          distPtbAtr: Math.abs(feat.cur.close - state.priceToBeat) / Math.max(1, feat.atr1m),
          prob: modelUpProb,
          mfeUsd: 0,
          maeUsd: 0,
          snap: {
            direction, ptb: state.priceToBeat, entryPrice: feat.cur.close,
            armTime: nowSec, prob: modelUpProb, ptbZ: feat.ptbZ, zReq: g.zReq,
            regime: g.regime || 'CHOP', tapeMR: feat.tapeMR, freshness: feat.freshness,
            cvdNorm: feat.cvdNorm, cvdDiv: feat.cvdDiv, remMins,
            votes: feat.confluences.map(x => x.vote),
            contFeatures: feat.contFeatures.slice(),
          },
        };
        const dirWord = direction === 'LONG' ? 'UP' : 'DOWN';
        const winPct = direction === 'LONG' ? modelUpProb : (100 - modelUpProb);
        const mm = String(Math.floor((900 - (nowSec % 900)) / 60)).padStart(2, '0');
        const ss = String((900 - (nowSec % 900)) % 60).padStart(2, '0');
        await sendTelegram(
          `${direction === 'LONG' ? '🟢' : '🔴'} <b>${dirWord} (${g.grade}) ARMED</b> · <code>${g.regime}</code>\n` +
          `Prob: <b>${winPct}%</b> | PTB-Z: <code>${feat.ptbZ.toFixed(2)}</code> | Left: <code>${mm}:${ss}</code>\n` +
          `BTC: <code>${fmtUsd(feat.cur.close)}</code> | PTB: <code>${fmtUsd(state.priceToBeat)}</code>`
        );
      }
    } else {
      state.pendingSignalHold = null;
    }
  } else {
    const ac = state.activeWindowCall;
    if (ac.direction === 'LONG') {
      ac.mfeUsd = Math.max(ac.mfeUsd || 0, feat.cur.high - ac.entryPrice);
      ac.maeUsd = Math.max(ac.maeUsd || 0, ac.entryPrice - feat.cur.low);
    } else {
      ac.mfeUsd = Math.max(ac.mfeUsd || 0, ac.entryPrice - feat.cur.low);
      ac.maeUsd = Math.max(ac.maeUsd || 0, feat.cur.high - ac.entryPrice);
    }
  }
}

// =========================================================================
// HTTP SERVER (/, /health, /export, /api/import, /api/train)
// =========================================================================
const INDEX_HTML_PATH = path.resolve(process.cwd(), 'index.html');

function readBodyJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 5 * 1024 * 1024) reject(new Error('Body too large'));
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function startHttpServer() {
  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];

    if (req.method === 'GET' && (urlPath === '/' || urlPath === '/index.html')) {
      if (fs.existsSync(INDEX_HTML_PATH)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        fs.createReadStream(INDEX_HTML_PATH).pipe(res);
        return;
      }
    }

    if (req.method === 'GET' && urlPath === '/export') {
      const payload = {
        v: 1,
        exportedAt: new Date().toISOString(),
        windowHistory: state.windowHistory,
        lossAutopsies: state.lossAutopsies,
        regimeLossAdj: state.regimeLossAdj,
      };
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="btc15m_call_log_${new Date().toISOString().slice(0, 10)}.json"`,
      });
      res.end(JSON.stringify(payload, null, 2));
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/import') {
      try {
        const data = await readBodyJson(req);
        if (Array.isArray(data.windowHistory)) {
          state.windowHistory = data.windowHistory.slice(0, 100);
          state.learnStats.windows = state.windowHistory.length;
          state.learnStats.wins = state.windowHistory.filter(x => x.win).length;
          const aRows = state.windowHistory.filter(x => x.grade === 'A');
          state.learnStats.aTotal = aRows.length;
          state.learnStats.aWins = aRows.filter(x => x.win).length;
          const upRows = state.windowHistory.filter(x => x.call === 'UP');
          state.learnStats.upTotal = upRows.length;
          state.learnStats.upWins = upRows.filter(x => x.win).length;
          const dnRows = state.windowHistory.filter(x => x.call === 'DOWN');
          state.learnStats.dnTotal = dnRows.length;
          state.learnStats.dnWins = dnRows.filter(x => x.win).length;
        }
        if (Array.isArray(data.lossAutopsies)) state.lossAutopsies = data.lossAutopsies.slice(0, 20);
        if (data.regimeLossAdj) state.regimeLossAdj = data.regimeLossAdj;
        if (Array.isArray(data.journalRows) && data.journalRows.length) {
          writeJsonSafe(JOURNAL_FILE, data.journalRows.slice(0, 500));
          applyJournalReplay(data.journalRows, true);
        }
        savePersistedState();
        const rec = getRecordSummary();
        await sendTelegram(`📥 <b>Synced Log from Web UI:</b> ${rec.w}W-${rec.l}L (${rec.wr}%)`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, total: rec.total, record: `${rec.w}W-${rec.l}L` }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/train') {
      const ok = await runDeepTrainAndReplay('web');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok,
        oosWinPct: state.oosWinPct,
        oosBreakEven: state.oosBreakEven,
        oosEv: state.oosEv,
      }));
      return;
    }

    const rec = getRecordSummary();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      ok: true,
      uptimeSec: Math.round(process.uptime()),
      isStale: state.isStale,
      btc: state.candles1m[state.candles1m.length - 1]?.close || state.usdSpot || null,
      ptb: state.priceToBeat || null,
      kalshiTicker: state.kalshiTicker || null,
      record: `${rec.w}W-${rec.l}L (${rec.wr}%)`,
      activeCall: state.activeWindowCall ? {
        direction: state.activeWindowCall.direction,
        grade: state.activeWindowCall.grade,
        regime: state.activeWindowCall.regime,
        prob: state.activeWindowCall.prob,
      } : null,
    }, null, 2));
  });
  server.listen(CONFIG.port, () => console.log(`[http] listening on :${CONFIG.port} (/, /health, /export, /api/import, /api/train)`));
}

// =========================================================================
// BOOTSTRAP
// =========================================================================
async function main() {
  const journal = loadPersistedState();
  startHttpServer();
  connectKrakenWs();
  connectCoinbaseWs();
  connectBinanceWs();
  await pollKalshiPtb();

  const needsTrain = !state.lastTrainMs || (Date.now() - state.lastTrainMs > 6 * 3600000) || !state.gbdt;
  if (needsTrain) {
    await runDeepTrainAndReplay('startup');
  } else {
    state.candles1m = (await fetchHistorical1mBars(900)).slice(-900);
    applyJournalReplay(journal, false);
    savePersistedState();
  }

  // Fallback PTB if Kalshi didn't respond yet
  if (!state.priceToBeat && state.candles1m.length) {
    const wStartSec = state.currentWindowId * 900;
    const bar = state.candles1m.find(b => b.time === wStartSec - 60) || state.candles1m[state.candles1m.length - 1];
    if (bar) state.priceToBeat = (bar.open + bar.high + bar.low + bar.close) / 4;
  }

  setInterval(pollKalshiPtb, 3000);
  setInterval(() => { tick1s().catch(e => console.error('[tick1s]', e.message)); }, 1000);
  setInterval(() => { runDeepTrainAndReplay('6h-refresh'); }, 6 * 3600000);
  startTelegramPolling();

  const rec = getRecordSummary();
  await sendTelegram(`🤖 <b>BTC 15m Cloud Bot Online</b>\nProfile: <code>${CONFIG.entryTiming}</code> | OOS: <code>${state.oosWinPct.toFixed(1)}%</code> | Record: <b>${rec.w}W-${rec.l}L</b>`);
}

main().catch((err) => {
  console.error('[fatal]', err);
  process.exit(1);
});
