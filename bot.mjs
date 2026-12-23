// =============================================================================
// Spotter — 24/7 BTC 15m Cloud Quant Runner (3m-Hyper, Web-Only)
//
// v4 on top of the audited v2 base: market-surprise-weighted loss learning
// (marketSurpriseScale), entry time + share price capture and display, and a
// clean W/L reset (/api/reset, /reset confirm, Reset W/L button).
//
// Signal path mirrors btc_15m_predictor_22.html analyzeMarket() exactly:
//   Coinbase BTC-USD 1m bars (REST seed + live ticker/matches, blended with
//   Kraken mid like blendUsdIndexTick), Coinbase top-20 book obRatio =
//   bid/(bid+ask), live taker CVD from Coinbase `matches` (cvd12m pro-rated,
//   raw BTC), REGIME_VOTE_BOOSTS on the confluence net, remMins floor 0.35,
//   computeGradeForSignal + pendingSignalHold (turbo 8s / hyper 12s / else 20s).
// All model math comes from quant-core.cjs (verbatim #quant-core-src).
// =============================================================================
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);
const QUANT_CORE_PATH = path.join(__dirname, 'quant-core.cjs');
const quant = require(QUANT_CORE_PATH);
const {
  clamp, normCDF, fmtNZ, computeSharedFeatures, computeRegimeGate, scoreFeaturesProb, gateDynamicZ, gateProbConvictionFloor,
  regimeGateAdjust, diagnoseCallLoss, onlineLearnUpdate, updateRegimeLossAdj, regimeLossDz,
  rebuildLossAutopsies, replayJournalLearning
} = quant;

const BOT_VERSION = '4.0.0';

// -----------------------------------------------------------------------------
// .env loader (no dependency). Real environment variables always win.
// -----------------------------------------------------------------------------
function loadDotEnv() {
  for (const dir of [process.cwd(), __dirname]) {
    let text;
    try { text = fs.readFileSync(path.join(dir, '.env'), 'utf8'); } catch (_) { continue; }
    for (const rawLine of text.split(/\r?\n/)) {
      let line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      if (line.startsWith('export ')) line = line.slice(7).trim();
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const k = line.slice(0, eq).trim();
      let v = line.slice(eq + 1).trim();
      if (v.length >= 2 && ((v[0] === '"' && v.endsWith('"')) || (v[0] === "'" && v.endsWith("'")))) v = v.slice(1, -1);
      else { const h = v.indexOf(' #'); if (h >= 0) v = v.slice(0, h).trim(); }
      if (!(k in process.env)) process.env[k] = v;
    }
    return;
  }
}
loadDotEnv();

// Prefer the `ws` package (ping/pong + terminate on every Node version);
// fall back to the global WebSocket of Node 22+.
let WsLib = null;
try { WsLib = (await import('ws')).default; } catch (_) { WsLib = null; }
if (!WsLib && typeof globalThis.WebSocket !== 'function') {
  console.error('[fatal] No WebSocket implementation: run `npm install` (ws) or use Node 22+.');
  process.exit(1);
}

// -----------------------------------------------------------------------------
// CONFIG (validated)
// -----------------------------------------------------------------------------
function envChoice(name, def, allowed, upper = false) {
  const raw = String(process.env[name] ?? '').trim();
  if (!raw) return def;
  const v = upper ? raw.toUpperCase() : raw.toLowerCase();
  if (allowed.includes(v)) return v;
  console.warn(`[config] ${name}="${raw}" is not one of ${allowed.join(' / ')}; using "${def}".`);
  return def;
}
function envBool(name, def) {
  const raw = String(process.env[name] ?? '').trim().toLowerCase();
  if (!raw) return def;
  return ['1', 'true', 'yes', 'on'].includes(raw);
}
function envNum(name, def, min, max) {
  const raw = String(process.env[name] ?? '').trim();
  const n = Number(raw);
  if (!raw || !Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

const CONFIG = {
  entryTiming: envChoice('ENTRY_TIMING', 'turbo', ['turbo', 'hyper', 'aggro', 'early']),
  minGrade: envChoice('MIN_GRADE', 'A', ['A', 'B', 'C'], true),
  sideMode: envChoice('SIDE_MODE', 'both', ['auto', 'both', 'short']),
  biasAlignment: envBool('BIAS_ALIGN', false),
  requireTrained: envBool('REQUIRE_TRAINED', true),
  apiToken: (process.env.BOT_API_TOKEN || '').trim(),
  port: Math.round(envNum('PORT', 3000, 1, 65535)),
  dataDir: path.resolve(process.cwd(), process.env.DATA_DIR || './data'),
  trainBars: Math.round(envNum('TRAIN_DAYS', 31, 20, 62) * 1440),
  trainEveryMs: envNum('TRAIN_EVERY_HOURS', 3, 1, 168) * 3600000,
  trainTimeoutMs: envNum('TRAIN_TIMEOUT_MIN', 10, 2, 60) * 60000,
  trainHeapMb: Math.round(envNum('TRAIN_HEAP_MB', 320, 128, 4096)),
  kalshiSettleWaitMs: envNum('KALSHI_SETTLE_WAIT_SEC', 180, 0, 900) * 1000,
  minRemMins: envNum('MIN_REM_MINS', 5, 1, 13),
  maxShareCents: envNum('MAX_SHARE_CENTS', 70, 50, 70),
  ntfyTopic: (process.env.NTFY_TOPIC || '').trim(),
  ntfyServer: (process.env.NTFY_SERVER || 'https://ntfy.sh').replace(/\/+$/, ''),
  ntfyToken: (process.env.NTFY_TOKEN || '').trim(),
  discordWebhookUrl: (process.env.DISCORD_WEBHOOK_URL || '').trim(),
  alertTradeUrl: (process.env.ALERT_TRADE_URL || 'https://world.xyz/event/WXBTC15M').trim(),
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),
  notifySettle: envBool('NOTIFY_SETTLE', true),
  worldEnabled: envBool('WORLD_ENABLED', true),
  worldAutoTrade: false, // Manual scanner only.
  solanaPrivateKey: (process.env.SOLANA_PRIVATE_KEY || '').trim(),
  solanaRpcUrl: (process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com').trim(),
  dflowApiUrl: (process.env.DFLOW_API_URL || 'https://aggregator-api-proxy.world-xyz.workers.dev').replace(/\/+$/, ''),
  dflowApiKey: (process.env.DFLOW_API_KEY || '').trim(),
  // World's own quote API (same /order schema). Used only for quote-only reads when no DFlow key is set.
  worldApiKey: (process.env.WORLD_API_KEY || '').trim(),
  worldMarketsUrl: (process.env.WORLD_MARKETS_URL || 'https://markets-api-proxy.world-xyz.workers.dev/api/v1/markets').trim(),
  worldCashMint: (process.env.WORLD_CASH_MINT || 'CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH').trim(),
  worldBetUsd: envNum('WORLD_BET_USD', 1.0, 0.25, 100),
  worldSlippagePct: envNum('WORLD_SLIPPAGE_PCT', 3, 0.5, 20),
  worldMaxDailyLossUsd: envNum('WORLD_MAX_DAILY_LOSS_USD', 5.0, 1, 5),
  // Endpoint overrides (testing / self-hosted relays). Defaults are the real APIs.
  kalshiBase: (process.env.KALSHI_API_BASE || 'https://api.elections.kalshi.com/trade-api/v2').replace(/\/+$/, ''),
  coinbaseRest: (process.env.COINBASE_REST_BASE || 'https://api.exchange.coinbase.com').replace(/\/+$/, ''),
  coinbaseWs: process.env.COINBASE_WS_URL || 'wss://ws-feed.exchange.coinbase.com',
  krakenWs: process.env.KRAKEN_WS_URL || 'wss://ws.kraken.com/v2',
  historySources: String(process.env.HISTORY_SOURCES || 'binance-vision,binance,coinbase').split(',').map(s => s.trim()).filter(Boolean),
  binanceVisionBase: (process.env.BINANCE_VISION_BASE || 'https://data-api.binance.vision').replace(/\/+$/, ''),
  binanceBase: (process.env.BINANCE_BASE || 'https://api.binance.com').replace(/\/+$/, ''),
};

const MIN_TRAIN_BARS = 28800;        // index.html: 20 days of 1m bars
const BARS_CAP = 900;                // index.html CHART_MAX_BARS for bars1m
const MIN_LIVE_BARS = 60;
const WS_TRADE_HARD_CAP = 8000;      // index.html
const JOURNAL_CAP = 500;
const HISTORY_CAP = 100;
const AUTOPSY_CAP = 20;
const LEARNED_TS_CAP = 500;
const CLEAN_REPLAY_ROWS = 40;        // index.html learnFromJournal (deep-train)
const STARTUP_REPLAY_ROWS = 80;      // index.html loadJournal(80)
const USD_SAMPLE_KEEP_MS = 25 * 60000;
const UA = `btc15m-cloud-bot/${BOT_VERSION}`;
const DEFAULT_WEIGHTS = [0.75, 0.65, 0.45, 0.80, 0.85, 0.70, 1.15, 0.60, 0.55, 0.70, 0.60, 0.80, 0.70, 0.75, 0.55];
const DEFAULT_CONT = [0.85, 0.45, 0.22, 0.18, 0.12, 0.24, 0.16, 0.20, 0.26, 0.18, 0.30, 0.28, 0.24, 0.16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
// index.html REGIME_VOTE_BOOSTS (vote order: EMA, VWAP, RSI, OB, CVD, Candle,
// PTB, BB, Vol, VPVR, Accel, ER, ORB, Div, Abs).
const REGIME_VOTE_BOOSTS = {
  TREND:  [1.35, 1.10, 1.00, 1.00, 1.05, 0.90, 1.30, 0.75, 1.15, 0.90, 1.05, 1.40, 0.95, 0.90, 0.85],
  CHOP:   [0.80, 1.05, 1.00, 1.00, 1.05, 1.20, 0.90, 1.25, 0.95, 1.30, 0.85, 0.70, 1.10, 1.05, 1.15],
  EXPAND: [1.10, 1.05, 1.00, 1.05, 1.30, 1.00, 1.10, 0.85, 1.25, 0.90, 1.10, 1.05, 1.15, 1.15, 0.95]
};
function regimeVoteBoost(regime) { return REGIME_VOTE_BOOSTS[regime] || REGIME_VOTE_BOOSTS.CHOP; }

// Data dir: fall back to the OS temp dir if the configured one is not writable.
let DATA_DIR = CONFIG.dataDir;
try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.accessSync(DATA_DIR, fs.constants.W_OK);
} catch (e) {
  DATA_DIR = path.join(os.tmpdir(), 'btc15m-bot-data');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  console.warn(`[disk] ${CONFIG.dataDir} is not writable (${e.message}); using ${DATA_DIR}`);
}
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const JOURNAL_FILE = path.join(DATA_DIR, 'journal.json');

// -----------------------------------------------------------------------------
// Small helpers
// -----------------------------------------------------------------------------
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const _logGate = new Map();
function logThrottled(key, everyMs, ...args) {
  const now = Date.now();
  if (now - (_logGate.get(key) || 0) < everyMs) return;
  _logGate.set(key, now);
  console.warn(...args.map(redact));
}
function redact(x) {
  if (typeof x !== 'string') return x;
  let out = x;
  if (CONFIG.apiToken) out = out.split(CONFIG.apiToken).join('<api-token>');
  if (CONFIG.solanaPrivateKey) out = out.split(CONFIG.solanaPrivateKey).join('<solana-key>');
  if (CONFIG.dflowApiKey) out = out.split(CONFIG.dflowApiKey).join('<dflow-key>');
  if (CONFIG.worldApiKey) out = out.split(CONFIG.worldApiKey).join('<world-key>');
  return out;
}
function errMsg(e) { return redact(String((e && (e.message || e)) || 'error')); }
function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function stripHtml(s) {
  return String(s ?? '').replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
function fmtUsd(n) {
  return Number.isFinite(n) && n > 0 ? '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '--';
}
function finiteOr(v, d) { const n = Number(v); return Number.isFinite(n) ? n : d; }
function str(v, max = 120) { return v == null ? null : String(v).slice(0, max); }

async function fetchJson(url, { timeoutMs = 8000, headers = {} } = {}) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json', ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    let body = '';
    try { body = (await res.text()).slice(0, 160); } catch (_) {}
    const e = new Error(`HTTP ${res.status} ${body}`.trim());
    e.status = res.status;
    throw e;
  }
  return res.json();
}

async function notifyPhone({ title, body, priority = 'high', tags = 'chart_with_upwards_trend', clickUrl = CONFIG.alertTradeUrl }) {
  const tasks = [];
  if (CONFIG.ntfyTopic) {
    const headers = {
      'User-Agent': UA,
      Title: String(title || 'Spotter Alert').replace(/[\r\n]+/g, ' ').slice(0, 120),
      Priority: priority,
      Tags: tags,
    };
    if (clickUrl) {
      headers.Click = clickUrl;
      const actions = [`view, Open World.xyz, ${clickUrl}`];
      if (CONFIG.publicUrl) actions.push(`view, Spotter, ${CONFIG.publicUrl}`);
      headers.Actions = actions.join('; ');
    }
    if (CONFIG.ntfyToken) headers.Authorization = `Bearer ${CONFIG.ntfyToken}`;
    tasks.push(fetch(`${CONFIG.ntfyServer}/${encodeURIComponent(CONFIG.ntfyTopic)}`, {
      method: 'POST', headers, body: String(body || ''), signal: AbortSignal.timeout(6000)
    }).catch(e => logThrottled('ntfy-err', 60000, '[ntfy]', errMsg(e))));
  }
  if (CONFIG.discordWebhookUrl) {
    tasks.push(fetch(CONFIG.discordWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
      body: JSON.stringify({
        content: `**${title}**\n${body}${clickUrl ? `\n${clickUrl}` : ''}`
      }),
      signal: AbortSignal.timeout(6000)
    }).catch(e => logThrottled('discord-err', 60000, '[discord]', errMsg(e))));
  }
  if (tasks.length) await Promise.allSettled(tasks);
}

// -----------------------------------------------------------------------------
// STATE
// -----------------------------------------------------------------------------
function defaultModel() {
  return {
    weights: DEFAULT_WEIGHTS.slice(), anchorWeights: DEFAULT_WEIGHTS.slice(),
    contWeights: DEFAULT_CONT.slice(), anchorContWeights: DEFAULT_CONT.slice(),
    featMean: Array(24).fill(0), featStd: Array(24).fill(1),
    bias: 0, anchorBias: 0, plattA: 1, plattB: 0, plattChop: null, plattCheap: null,
    gbdt: null, blendAlpha: 0, calConfig: null,
  };
}
const MODEL_KEYS = Object.keys(defaultModel());
const META_KEYS = ['modelTrained', 'lastTrainMs', 'trainBarsUsed', 'trainSource', 'oosWinPct', 'baseWinPct',
  'oosBreakEven', 'oosEv', 'skillVsBaseline', 'brierScore', 'valBrierScore', 'irlsBrier', 'gbdtBrier', 'featureImportance', 'cvReport', 'calibration', 'execCheap', 'learnStats', 'regimeLossAdj',
  'lossAutopsies', 'windowHistory', 'learnedFloorTs', 'resetAtMs', 'trainedTiming'];

const state = {
  ...defaultModel(),
  modelTrained: false, lastTrainMs: 0, trainBarsUsed: 0, trainSource: '',
  oosWinPct: 0, baseWinPct: 0, oosBreakEven: 0, oosEv: 0, skillVsBaseline: 0, brierScore: null,
  lastTrainError: '', trainRetryAt: 0,
  learnStats: { windows: 0, wins: 0, aTotal: 0, aWins: 0, upTotal: 0, upWins: 0, dnTotal: 0, dnWins: 0 },
  regimeLossAdj: null, lossAutopsies: [], windowHistory: [],
  learnedTs: new Set(), learnedFloorTs: 0,
  settledWins: new Set(), pendingSettles: [],
  resetAtMs: 0,
  // settings (index names)
  entryTiming: CONFIG.entryTiming, minGrade: CONFIG.minGrade, sideMode: CONFIG.sideMode, biasAlignment: CONFIG.biasAlignment,
  // live market
  bars1m: [], bids: [], asks: [], bookMs: 0, wsTrades: [], wsMatchCount: 0,
  cbSpot: 0, cbSpotMs: 0, krakenSpot: 0, krakenSpotMs: 0,
  lastTickMs: 0, isStale: true, usdSamples: [],
  currentWindowId: Math.floor(Date.now() / 900000),
  priceToBeat: 0, ptbSource: '', ptbRank: -1, ptbWindowId: -1,
  activeWindowCall: null, pendingSignalHold: null, preAlertKey: '', lastPred: null,
  kalshiOkMs: 0,
};
let journal = [];          // newest first, in memory (persisted to journal.json)
let dirty = false;
let shuttingDown = false;
const bootMs = Date.now();

// -----------------------------------------------------------------------------
// PERSISTENCE (atomic writes, in-memory journal, debounced saves)
// -----------------------------------------------------------------------------
function readJsonFile(file) {
  if (!fs.existsSync(file)) return { ok: true, data: null };
  try { return { ok: true, data: JSON.parse(fs.readFileSync(file, 'utf8')) }; }
  catch (e) {
    const bad = `${file}.corrupt-${Date.now()}`;
    try { fs.renameSync(file, bad); } catch (_) {}
    console.error(`[disk] ${path.basename(file)} unreadable (${e.message}); moved to ${path.basename(bad)}`);
    return { ok: false, data: null };
  }
}
function writeJsonAtomic(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
    return true;
  } catch (e) {
    console.error(`[disk] failed writing ${path.basename(file)}: ${e.message}`);
    try { fs.unlinkSync(tmp); } catch (_) {}
    return false;
  }
}

function isLearned(ts) { return ts <= state.learnedFloorTs || state.learnedTs.has(ts); }
function trimLearnedTs() {
  if (state.learnedTs.size <= LEARNED_TS_CAP) return;
  const sorted = Array.from(state.learnedTs).sort((a, b) => b - a);
  state.learnedFloorTs = Math.max(state.learnedFloorTs, sorted[LEARNED_TS_CAP]);
  state.learnedTs = new Set(sorted.slice(0, LEARNED_TS_CAP));
}

function serializeState() {
  trimLearnedTs();
  const o = { v: 2, savedAt: Date.now() };
  for (const k of MODEL_KEYS) o[k] = state[k];
  for (const k of META_KEYS) o[k] = state[k];
  o.learnedTs = Array.from(state.learnedTs);
  o.settledWins = Array.from(state.settledWins).sort((a, b) => b - a).slice(0, 200);
  o.pendingSettles = state.pendingSettles;
  o.activeWindowCall = state.activeWindowCall;
  return o;
}

const isNumArr = (a, n) => Array.isArray(a) && a.every(x => Number.isFinite(x)) && (n == null || a.length === n);
function validModel(m) {
  if (!m || !isNumArr(m.weights, 15) || !isNumArr(m.anchorWeights, 15)) return false;
  const nc = Array.isArray(m.contWeights) ? m.contWeights.length : -1;
  if (nc < 1 || !isNumArr(m.contWeights, nc) || !isNumArr(m.anchorContWeights, nc)) return false;
  if (!isNumArr(m.featMean, nc) || !isNumArr(m.featStd, nc)) return false;
  if (!Number.isFinite(m.bias) || !Number.isFinite(m.plattA) || !Number.isFinite(m.plattB)) return false;
  if (m.gbdt != null && !(typeof m.gbdt === 'object' && Array.isArray(m.gbdt.trees))) return false;
  return true;
}

function applySerializedState(saved, origin) {
  if (!saved || typeof saved !== 'object') return false;
  if (saved.v === 2 && validModel(saved)) {
    for (const k of MODEL_KEYS) if (saved[k] !== undefined) state[k] = saved[k];
    state.modelTrained = !!saved.modelTrained;
  } else {
    // v1 state (anchors / bias were never saved) -> retrain on boot.
    state.modelTrained = false;
    if (saved.v !== 2) console.log(`[state] ${origin}: v1 model has no anchors/bias; it will be retrained.`);
  }
  for (const k of META_KEYS) {
    if (k === 'modelTrained' || saved[k] === undefined) continue;
    state[k] = saved[k];
  }
  if (state.modelTrained && state.trainedTiming !== state.entryTiming) {
    console.log(`[state] ${origin}: model fitted for ${state.trainedTiming || 'unknown'} timing, running ${state.entryTiming}; it will be retrained.`);
    state.modelTrained = false;
  }
  if (!state.learnStats || typeof state.learnStats !== 'object') state.learnStats = { windows: 0, wins: 0, aTotal: 0, aWins: 0 };
  state.windowHistory = Array.isArray(state.windowHistory) ? state.windowHistory.slice(0, HISTORY_CAP) : [];
  state.lossAutopsies = Array.isArray(state.lossAutopsies) ? state.lossAutopsies.slice(0, AUTOPSY_CAP) : [];
  state.learnedTs = new Set(Array.isArray(saved.learnedTs) ? saved.learnedTs.filter(Number.isFinite) : []);
  if (saved.v !== 2) {
    // v1 capped learnedTs at 200 while the journal kept 500 rows, so rows
    // beyond the cap were re-learned on every restart. Treat all as learned.
    state.learnedFloorTs = Date.now();
  }
  state.learnedFloorTs = finiteOr(state.learnedFloorTs, 0);
  state.settledWins = new Set(Array.isArray(saved.settledWins) ? saved.settledWins.filter(Number.isInteger) : []);
  const nowWin = Math.floor(Date.now() / 900000);
  state.pendingSettles = (Array.isArray(saved.pendingSettles) ? saved.pendingSettles : [])
    .filter(j => j && Number.isInteger(j.winId) && j.call && nowWin - j.winId <= 24 && !state.settledWins.has(j.winId));
  const ac = saved.activeWindowCall;
  if (ac && Number.isInteger(ac.windowId) && ac.snap && !state.settledWins.has(ac.windowId)) {
    if (ac.windowId === nowWin) state.activeWindowCall = ac;
    else if (ac.windowId < nowWin && nowWin - ac.windowId <= 24 && !state.pendingSettles.some(j => j.winId === ac.windowId)) {
      state.pendingSettles.push(makeSettleJob(ac));   // window closed while we were down
    }
  }
  return true;
}

function loadPersistedState() {
  const st = readJsonFile(STATE_FILE);
  const jr = readJsonFile(JOURNAL_FILE);
  journal = sanitizeJournal(Array.isArray(jr.data) ? jr.data : []);
  if (st.data) {
    applySerializedState(st.data, 'disk');
    console.log(`[state] loaded ${path.basename(STATE_FILE)} (trained=${state.modelTrained}, journal=${journal.length})`);
    return 'disk';
  }
  return null;
}

function loadSeedLog() {
  const seedPath = [path.join(__dirname, 'seed_log.json'), path.resolve(process.cwd(), 'seed_log.json')].find(p => fs.existsSync(p));
  if (!seedPath) return false;
  const seed = readJsonFile(seedPath).data;
  if (!seed || !Array.isArray(seed.windowHistory)) return false;
  state.windowHistory = seed.windowHistory.filter(r => r && typeof r === 'object').slice(0, HISTORY_CAP);
  if (Array.isArray(seed.lossAutopsies)) state.lossAutopsies = seed.lossAutopsies.slice(0, AUTOPSY_CAP);
  if (isRegimeAdj(seed.regimeLossAdj)) state.regimeLossAdj = seed.regimeLossAdj;
  const rec = getRecordSummary();
  console.log(`[seed] loaded ${state.windowHistory.length} rows from seed_log.json (${rec.total} live: ${rec.w}W-${rec.l}L)`);
  return true;
}

function markDirty() { dirty = true; }
function saveNow() {
  const a = writeJsonAtomic(STATE_FILE, serializeState());
  const b = writeJsonAtomic(JOURNAL_FILE, journal.slice(0, JOURNAL_CAP));
  if (a && b) dirty = false;
  return a && b;
}

// -----------------------------------------------------------------------------
// JOURNAL sanitizing / merging
// -----------------------------------------------------------------------------
function sanitizeAutopsy(a) {
  if (!a || typeof a !== 'object' || !a.line) return null;
  return {
    mode: str(a.mode, 40), line: str(a.line, 400), suggestion: str(a.suggestion, 200),
    secondary: Array.isArray(a.secondary) ? a.secondary.slice(0, 3).map(x => str(x, 80)) : [],
    wrongVotes: Array.isArray(a.wrongVotes) ? a.wrongVotes.slice(0, 5)
      .filter(x => x && Number.isInteger(x.i) && x.i >= 0 && x.i < 24)
      .map(x => ({ i: x.i, name: str(x.name, 40), weight: finiteOr(x.weight, 0) })) : [],
    wrongFeatures: Array.isArray(a.wrongFeatures) ? a.wrongFeatures.slice(0, 5)
      .filter(x => x && Number.isInteger(x.j) && x.j >= 0 && x.j < 64)
      .map(x => ({ j: x.j, name: str(x.name, 40), contrib: finiteOr(x.contrib, 0) })) : [],
    stats: a.stats && typeof a.stats === 'object'
      ? Object.fromEntries(Object.entries(a.stats).slice(0, 12).map(([k, v]) => [str(k, 40), finiteOr(v, 0)])) : null,
  };
}
function sanitizeJournalRow(r, defaultSource) {
  if (!r || typeof r !== 'object') return null;
  const ts = Number(r.ts);
  if (!Number.isFinite(ts) || ts < Date.UTC(2020, 0, 1) || ts > Date.now() + 3600000) return null;
  const predictedDir = r.predictedDir === 'LONG' || r.predictedDir === 'SHORT' ? r.predictedDir : null;
  if (!predictedDir) return null;
  const numOrNull = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);
  return {
    ts, winId: Number.isInteger(r.winId) ? r.winId : Math.floor(ts / 900000) - 1,
    ptb: numOrNull(r.ptb), closePrice: numOrNull(r.closePrice), predictedDir,
    grade: str(r.grade, 3) || 'C', actualUp: !!r.actualUp, win: !!r.win,
    votes: Array.isArray(r.votes) ? r.votes.slice(0, 24).map(v => (v === 1 || v === -1 ? v : 0)) : null,
    contFeatures: Array.isArray(r.contFeatures) ? r.contFeatures.slice(0, 64).map(v => clamp(finiteOr(v, 0), -1e6, 1e6)) : null,
    regime: str(r.regime, 12), profile: str(r.profile, 12), cvdAlign: str(r.cvdAlign, 12),
    distPtbAtr: numOrNull(r.distPtbAtr), mfeUsd: numOrNull(r.mfeUsd), maeUsd: numOrNull(r.maeUsd),
    mfeAtr: numOrNull(r.mfeAtr), maeAtr: numOrNull(r.maeAtr),
    prob: Number.isFinite(Number(r.prob)) && r.prob !== null ? clamp(Number(r.prob), 0, 100) : null,
    learn: r.learn && typeof r.learn === 'object' ? { surprise: finiteOr(r.learn.surprise, 0), maxDelta: finiteOr(r.learn.maxDelta, 0) } : null,
    autopsy: sanitizeAutopsy(r.autopsy),
    source: str(r.source, 12) || defaultSource,
    settleSrc: str(r.settleSrc, 16),
    armMs: Number.isFinite(Number(r.armMs)) && r.armMs !== null ? Number(r.armMs) : null,
    armTimeStr: /^\d{2}:\d{2}:\d{2}$/.test(String(r.armTimeStr || '')) ? r.armTimeStr : null,
    entryShareCents: shareCents(r.entryShareCents),
    entryShareSrc: str(r.entryShareSrc, 8),
  };
}
function shareCents(v) {
  const n = Number(v);
  return v !== null && v !== '' && Number.isFinite(n) && n >= 1 && n <= 99 ? Math.round(n) : null;
}
function shareResult(win, cents) { return cents == null ? null : (win ? 100 - cents : -cents); }
function fmtShareResult(c) { return c == null ? '' : `${c >= 0 ? '+' : '−'}${Math.abs(c)}¢`; }
function sanitizeJournal(rows, defaultSource = 'bot') {
  const out = [];
  const seen = new Set();
  for (const r of rows) {
    const s = sanitizeJournalRow(r, defaultSource);
    if (!s || seen.has(s.ts)) continue;
    seen.add(s.ts);
    out.push(s);
  }
  return out.sort((a, b) => b.ts - a.ts).slice(0, JOURNAL_CAP);
}
// Merge rows from the browser. One row per settled 15m window: the bot's own
// row wins, so a window both sides called is never learned twice.
function mergeJournalRows(rows) {
  const incoming = sanitizeJournal(rows, 'browser').filter(r => !(state.resetAtMs && r.ts < state.resetAtMs));
  const haveTs = new Set(journal.map(r => r.ts));
  const haveWin = new Set(journal.map(r => r.winId));
  let added = 0;
  for (const r of incoming) {
    if (haveTs.has(r.ts) || haveWin.has(r.winId)) continue;
    journal.push(r);
    haveTs.add(r.ts); haveWin.add(r.winId);
    added++;
  }
  journal.sort((a, b) => b.ts - a.ts);
  journal = journal.slice(0, JOURNAL_CAP);
  return added;
}

function isRegimeAdj(x) {
  return !!x && typeof x === 'object' && ['TREND', 'CHOP', 'EXPAND'].every(k => !x[k] || (Number.isFinite(x[k].dz) && Array.isArray(x[k].recent)));
}
function isLiveHistoryRow(h) { return !!h && (h.live === true || Number.isFinite(h.ts)); }
function historyKey(h) { return Number.isFinite(h.ts) ? 'w' + Math.floor(h.ts / 900000) : 'l' + h.label + '|' + h.call; }
function sanitizeHistoryRow(h) {
  if (!isLiveHistoryRow(h)) return null;
  return {
    live: true, ts: Number.isFinite(h.ts) ? h.ts : undefined, winId: Number.isInteger(h.winId) && h.winId > 0 ? h.winId : undefined, label: str(h.label, 16),
    call: h.call === 'DOWN' ? 'DOWN' : 'UP', grade: str(h.grade, 3), actual: h.actual === 'DOWN' ? 'DOWN' : 'UP',
    win: !!h.win, regime: str(h.regime, 12), profile: str(h.profile, 12), cvdAlign: str(h.cvdAlign, 12),
    distPtbAtr: finiteOr(h.distPtbAtr, null), mfeUsd: finiteOr(h.mfeUsd, 0), maeUsd: finiteOr(h.maeUsd, 0),
    mfeAtr: finiteOr(h.mfeAtr, 0), maeAtr: finiteOr(h.maeAtr, 0), prob: finiteOr(h.prob, null),
    autopsy: str(h.autopsy, 60) || undefined, settleSrc: str(h.settleSrc, 16) || undefined,
    armTimeStr: /^\d{2}:\d{2}:\d{2}$/.test(String(h.armTimeStr || '')) ? h.armTimeStr : undefined,
    entryShareCents: shareCents(h.entryShareCents) ?? undefined,
    entryShareSrc: str(h.entryShareSrc, 8) || undefined,
    shareResultCents: shareCents(h.entryShareCents) != null ? shareResult(!!h.win, shareCents(h.entryShareCents)) : undefined,
  };
}
function mergeWindowHistory(rows) {
  const have = new Set(state.windowHistory.map(historyKey));
  let added = 0;
  for (const raw of rows) {
    const h = sanitizeHistoryRow(raw);
    if (!h) continue;
    if (state.resetAtMs && !(Number.isFinite(h.ts) && h.ts >= state.resetAtMs)) continue;   // pre-reset rows stay gone
    const k = historyKey(h);
    if (have.has(k)) continue;
    have.add(k);
    state.windowHistory.push(h);
    added++;
  }
  state.windowHistory.sort((a, b) => (Number.isFinite(b.ts) ? b.ts : 0) - (Number.isFinite(a.ts) ? a.ts : 0));
  state.windowHistory = state.windowHistory.slice(0, HISTORY_CAP);
  return added;
}
function mergeAutopsies(rows) {
  const key = (x) => (x.ts ? 'w' + Math.floor(x.ts / 900000) : '') + '|' + (x.label || '') + '|' + (x.call || '');
  const have = new Set(state.lossAutopsies.map(key));
  let added = 0;
  for (const a of rows) {
    if (!a || !a.line) continue;
    if (state.resetAtMs && !(Number.isFinite(a.ts) && a.ts >= state.resetAtMs)) continue;
    const row = { ts: Number.isFinite(a.ts) ? a.ts : undefined, label: str(a.label, 16), call: a.call === 'DOWN' ? 'DOWN' : 'UP', regime: str(a.regime, 12), mode: str(a.mode, 40), line: str(a.line, 400) };
    if (have.has(key(row))) continue;
    have.add(key(row));
    state.lossAutopsies.push(row);
    added++;
  }
  state.lossAutopsies.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  state.lossAutopsies = state.lossAutopsies.slice(0, AUTOPSY_CAP);
  return added;
}

function getRecordSummary() {
  const hist = (state.windowHistory || []).filter(isLiveHistoryRow);
  const w = hist.filter(x => x.win).length;
  const l = hist.length - w;
  const wr = hist.length ? ((w / hist.length) * 100).toFixed(1) : '0.0';
  return { w, l, wr, total: hist.length };
}

// -----------------------------------------------------------------------------
// JOURNAL LEARNING (mirrors index.html learnFromJournal; never double counts)
// -----------------------------------------------------------------------------
function mergeRecoveredAutopsies(rebuilt) {
  const key = (x) => (x.label || '') + '|' + (x.call || '');
  const existing = Array.isArray(state.lossAutopsies) ? state.lossAutopsies : [];
  const rebuiltKeys = new Set(rebuilt.map(key));
  const haveKeys = new Set(existing.map(key));
  const added = rebuilt.filter(x => !haveKeys.has(key(x))).length;
  if (!added) return 0;
  state.lossAutopsies = rebuilt.concat(existing.filter(x => !rebuiltKeys.has(key(x)))).slice(0, AUTOPSY_CAP);
  return added;
}
function anchorsMatch() {
  return Array.isArray(state.anchorWeights) && state.anchorWeights.length === state.weights.length
    && Array.isArray(state.anchorContWeights) && state.anchorContWeights.length === state.contWeights.length;
}
// reason 'deep-train': clean rebuild of the newest 40 live rows from the new
// anchors, then every journal row counts as learned (idempotent).
// otherwise: incremental replay of the newest 80 rows not learned yet.
function learnFromJournal(reason) {
  const all = journal.filter(r => r && Number.isFinite(r.ts));
  mergeRecoveredAutopsies(rebuildLossAutopsies(all));
  const liveRows = all.filter(r => Array.isArray(r.votes) && r.votes.length).sort((a, b) => b.ts - a.ts);
  let res = null;
  if (reason === 'deep-train') {
    const newest = liveRows.slice(0, CLEAN_REPLAY_ROWS);
    if (newest.length && anchorsMatch()) {
      res = replayJournalLearning({
        weights: state.weights, contWeights: state.contWeights,
        anchorWeights: state.anchorWeights, anchorContWeights: state.anchorContWeights,
        featMean: state.featMean, featStd: state.featStd, regimeLossAdj: null
      }, newest, Date.now());
    }
  } else {
    const unlearned = liveRows.slice(0, STARTUP_REPLAY_ROWS).filter(r => !isLearned(r.ts));
    if (unlearned.length) {
      res = replayJournalLearning({
        weights: state.weights, contWeights: state.contWeights,
        anchorWeights: state.anchorWeights, anchorContWeights: state.anchorContWeights,
        featMean: state.featMean, featStd: state.featStd, regimeLossAdj: state.regimeLossAdj
      }, unlearned, Date.now(), { fromAnchors: false });
    }
  }
  // Rows outside the replay slice are deliberately skipped (as in index.html)
  // and must never be replayed later either.
  for (const r of all) state.learnedTs.add(r.ts);
  trimLearnedTs();
  if (res && res.appliedCount) {
    state.weights = res.weights;
    state.contWeights = res.contWeights;
    state.regimeLossAdj = res.regimeLossAdj;
    console.log(`[journal] ${reason}: replayed ${res.appliedCount} settled call(s) (${res.fromAnchors ? 'from anchors' : 'incremental'})`);
  }
  markDirty();
  return res;
}

// -----------------------------------------------------------------------------
// LIVE FEEDS: managed WebSockets (watchdog, ping, exponential backoff)
// -----------------------------------------------------------------------------
const sockets = [];
function createManagedSocket({ name, url, onOpen, onMessage, staleMs = 30000 }) {
  const s = { name, ws: null, attempt: 0, openedMs: 0, lastMsgMs: 0, reconnectTimer: null, stopped: false, connects: 0 };
  const kill = (sock) => {
    try {
      if (WsLib && sock.terminate) sock.terminate();
      else { sock.onopen = sock.onmessage = sock.onclose = sock.onerror = null; sock.close(); }
    } catch (_) {}
  };
  const scheduleReconnect = (why) => {
    if (s.stopped || s.reconnectTimer) return;
    const base = Math.min(60000, 1000 * 2 ** Math.min(s.attempt, 6));
    const delay = Math.round(base * (0.5 + Math.random() * 0.5));
    s.attempt++;
    logThrottled('ws-' + name, 60000, `[ws:${name}] ${why}; reconnecting in ${(delay / 1000).toFixed(1)}s (attempt ${s.attempt})`);
    s.reconnectTimer = setTimeout(() => { s.reconnectTimer = null; connect(); }, delay);
  };
  const connect = () => {
    if (s.stopped) return;
    let sock;
    try {
      sock = WsLib ? new WsLib(url, { handshakeTimeout: 10000, perMessageDeflate: false, headers: { 'User-Agent': UA } }) : new globalThis.WebSocket(url);
    } catch (e) { scheduleReconnect(`connect threw: ${errMsg(e)}`); return; }
    s.ws = sock; s.openedMs = 0; s.lastMsgMs = Date.now(); s.connects++;
    const current = () => s.ws === sock;
    const handleOpen = () => {
      if (!current()) return;
      s.openedMs = Date.now(); s.lastMsgMs = Date.now();
      try { onOpen((obj) => sock.send(JSON.stringify(obj))); } catch (e) { console.warn(`[ws:${name}] onOpen error: ${errMsg(e)}`); }
    };
    const handleMessage = (data) => {
      if (!current()) return;
      const now = Date.now();
      s.lastMsgMs = now;
      if (s.attempt && s.openedMs && now - s.openedMs > 60000) s.attempt = 0;   // healthy for 60s
      let msg;
      try { msg = JSON.parse(typeof data === 'string' ? data : data.toString()); } catch (_) { return; }
      try { onMessage(msg); } catch (e) { logThrottled('ws-msg-' + name, 60000, `[ws:${name}] handler error: ${errMsg(e)}`); }
    };
    const handleClose = (code) => { if (!current()) return; s.ws = null; scheduleReconnect(`closed (${code})`); };
    const handleError = (err) => {
      if (!current()) return;
      logThrottled('ws-err-' + name, 60000, `[ws:${name}] error: ${errMsg(err?.message || err?.error || err?.type || err)}`);
      s.ws = null; kill(sock); scheduleReconnect('error');
    };
    if (WsLib) {
      sock.on('open', handleOpen);
      sock.on('message', handleMessage);
      sock.on('pong', () => { if (current()) s.lastPongMs = Date.now(); });
      sock.on('close', (code) => handleClose(code));
      sock.on('error', handleError);
    } else {
      sock.onopen = handleOpen;
      sock.onmessage = (ev) => handleMessage(ev.data);
      sock.onclose = (ev) => handleClose(ev?.code);
      sock.onerror = handleError;
    }
  };
  s.watchdog = setInterval(() => {
    if (s.stopped || !s.ws) return;
    const now = Date.now();
    const sock = s.ws;
    const connecting = !s.openedMs;
    if ((connecting && now - s.lastMsgMs > 15000) || (!connecting && now - s.lastMsgMs > staleMs)) {
      s.ws = null; kill(sock);
      scheduleReconnect(connecting ? 'handshake timeout' : `no data for ${Math.round((now - s.lastMsgMs) / 1000)}s`);
      return;
    }
    if (WsLib && !connecting && sock.readyState === 1) { try { sock.ping(); } catch (_) {} }
  }, 5000);
  s.stop = () => {
    s.stopped = true;
    clearInterval(s.watchdog); clearTimeout(s.reconnectTimer);
    if (s.ws) { const w = s.ws; s.ws = null; kill(w); }
  };
  sockets.push(s);
  connect();
  return s;
}

// ---- Coinbase taker flow buffer (index.html recordWsTrade / computeWsCvd) ----
const wsTradeIdSet = new Set();
const wsTradeIdQueue = [];
function recordWsTrade(tradeId, tMs, signedSize) {
  if (tradeId !== undefined && tradeId !== null) {
    if (wsTradeIdSet.has(tradeId)) return;
    wsTradeIdSet.add(tradeId);
    wsTradeIdQueue.push(tradeId);
    if (wsTradeIdQueue.length > 512) wsTradeIdSet.delete(wsTradeIdQueue.shift());
  }
  state.wsTrades.push({ t: tMs, s: signedSize });
  state.wsMatchCount++;
  if (state.wsTrades.length > WS_TRADE_HARD_CAP) state.wsTrades.splice(0, state.wsTrades.length - WS_TRADE_HARD_CAP);
}
function computeWsCvd(nowMs = Date.now()) {
  const buf = state.wsTrades;
  const cutoff = nowMs - 900000;
  let lo = 0;
  while (lo < buf.length && buf[lo].t < cutoff) lo++;
  if (lo > 0) buf.splice(0, lo);
  if (buf.length > WS_TRADE_HARD_CAP) buf.splice(0, buf.length - WS_TRADE_HARD_CAP);
  let c1 = 0, c5 = 0, c12 = 0, c15 = 0;
  const t1 = nowMs - 60000, t5 = nowMs - 300000, t12 = nowMs - 720000, t15 = cutoff;
  for (let i = buf.length - 1; i >= 0; i--) {
    const tr = buf[i];
    if (tr.t >= t15) {
      c15 += tr.s;
      if (tr.t >= t12) {
        c12 += tr.s;
        if (tr.t >= t5) {
          c5 += tr.s;
          if (tr.t >= t1) c1 += tr.s;
        }
      }
    }
  }
  return { n: buf.length, spanMs: buf.length ? nowMs - buf[0].t : 0, cvd1m: c1, cvd5m: c5, cvd12m: c12, cvd15m: c15 };
}

// ---- 1m bars from live ticks (index.html applyLiveTick, bars1m part) ----
function applyLiveTick(p, qty, nowMs = Date.now()) {
  const t1m = Math.floor(nowMs / 60000) * 60;
  const arr = state.bars1m;
  if (!arr.length) return;          // seeded by REST first
  const b1 = arr[arr.length - 1];
  if (t1m > b1.time) {
    const o1 = b1.close;
    arr.push({ time: t1m, open: o1, high: Math.max(o1, p), low: Math.min(o1, p), close: p, volume: Math.max(0.01, qty) });
    if (arr.length > BARS_CAP) arr.splice(0, arr.length - BARS_CAP);
  } else if (t1m === b1.time) {
    b1.close = p;
    b1.high = Math.max(b1.high, p);
    b1.low = Math.min(b1.low, p);
    if (qty > 0) b1.volume += qty;
  }
}
// index.html blendUsdIndexTick: Coinbase/Kraken average when Kraken is fresh and within 1%.
function blendUsdIndexTick(cbPrice, nowMs = Date.now()) {
  state.cbSpot = cbPrice;
  state.cbSpotMs = nowMs;
  if (state.krakenSpot > 1000 && (nowMs - state.krakenSpotMs) < 20000 && Math.abs(state.krakenSpot - cbPrice) / cbPrice < 0.01) {
    return +((cbPrice + state.krakenSpot) / 2).toFixed(2);
  }
  return cbPrice;
}
function getCompositeUsdSpot(nowMs = Date.now()) {
  const cbOk = state.cbSpot > 1000 && nowMs - state.cbSpotMs < 20000;
  const krOk = state.krakenSpot > 1000 && nowMs - state.krakenSpotMs < 20000;
  if (cbOk && krOk && Math.abs(state.krakenSpot - state.cbSpot) / state.cbSpot < 0.01) return (state.cbSpot + state.krakenSpot) / 2;
  if (cbOk) return state.cbSpot;
  if (krOk) return state.krakenSpot;
  return 0;
}
function lastClose() { const b = state.bars1m[state.bars1m.length - 1]; return b ? b.close : 0; }

// index.html refreshTopOfBookFromTicker
function refreshTopOfBookFromTicker(msg) {
  const bb = parseFloat(msg.best_bid), ba = parseFloat(msg.best_ask);
  if (!(bb > 1000) || !(ba > 1000) || ba <= bb) return;
  const bbq = parseFloat(msg.best_bid_size || 0) || 0;
  const baq = parseFloat(msg.best_ask_size || 0) || 0;
  if (state.bids.length) {
    if (Math.abs(state.bids[0].price - bb) < 0.01) state.bids[0].qty = state.bids[0].qty * 0.55 + (bbq > 0 ? bbq : state.bids[0].qty) * 0.45;
    else {
      state.bids[0] = { price: bb, qty: bbq > 0 ? bbq : Math.max(0.2, state.bids[0].qty * 0.8) };
      if (state.bids.length > 1 && state.bids[1].price > bb) state.bids.sort((x, y) => y.price - x.price);
    }
  } else if (bbq > 0) state.bids.push({ price: bb, qty: bbq });
  if (state.asks.length) {
    if (Math.abs(state.asks[0].price - ba) < 0.01) state.asks[0].qty = state.asks[0].qty * 0.55 + (baq > 0 ? baq : state.asks[0].qty) * 0.45;
    else {
      state.asks[0] = { price: ba, qty: baq > 0 ? baq : Math.max(0.2, state.asks[0].qty * 0.8) };
      if (state.asks.length > 1 && state.asks[1].price < ba) state.asks.sort((x, y) => x.price - y.price);
    }
  } else if (baq > 0) state.asks.push({ price: ba, qty: baq });
}

function connectCoinbaseWs() {
  return createManagedSocket({
    name: 'coinbase',
    url: CONFIG.coinbaseWs,
    staleMs: 30000,   // heartbeat channel ticks every second
    onOpen: (send) => send({ type: 'subscribe', product_ids: ['BTC-USD'], channels: ['ticker', 'matches', 'heartbeat'] }),
    onMessage: (msg) => {
      if (!msg || !msg.type) return;
      if (msg.type === 'ticker') {
        const p = parseFloat(msg.price);
        if (Number.isFinite(p) && p > 1000) {
          const now = Date.now();
          state.lastTickMs = now; state.isStale = false;
          applyLiveTick(blendUsdIndexTick(p, now), 0, now);
          refreshTopOfBookFromTicker(msg);
        }
      } else if (msg.type === 'match' || msg.type === 'last_match') {
        const p = parseFloat(msg.price);
        const size = parseFloat(msg.size || 0) || 0;
        const tMs = msg.time ? Date.parse(msg.time) : Date.now();
        if (!(Number.isFinite(p) && p > 1000) || !(size > 0) || !Number.isFinite(tMs)) return;
        const now = Date.now();
        state.lastTickMs = now; state.isStale = false;
        // Coinbase: msg.side is the MAKER side. 'sell' => taker BUY (+size).
        const takerSigned = msg.side === 'sell' ? size : -size;
        recordWsTrade(msg.trade_id, tMs, takerSigned);
        applyLiveTick(blendUsdIndexTick(p, now), size, now);
      } else if (msg.type === 'error') {
        logThrottled('cb-err', 300000, `[ws:coinbase] server error: ${msg.message || ''} ${msg.reason || ''}`);
      }
    },
  });
}
function connectKrakenWs() {
  return createManagedSocket({
    name: 'kraken',
    url: CONFIG.krakenWs,
    staleMs: 30000,   // v2 heartbeat every second
    onOpen: (send) => send({ method: 'subscribe', params: { channel: 'ticker', symbol: ['BTC/USD'] } }),
    onMessage: (msg) => {
      if (msg && msg.channel === 'ticker' && Array.isArray(msg.data) && msg.data[0]) {
        const d = msg.data[0];
        const bid = parseFloat(d.bid), ask = parseFloat(d.ask), last = parseFloat(d.last);
        const px = (bid > 1000 && ask > 1000 && ask >= bid) ? (bid + ask) / 2 : last;
        if (Number.isFinite(px) && px > 1000) { state.krakenSpot = +px.toFixed(2); state.krakenSpotMs = Date.now(); }
      }
    },
  });
}

// ---- Coinbase REST: 1m bars (seed 900 + 60s refresh) and top-20 book ----
const parseCbCandles = (raw) => (Array.isArray(raw) ? raw : [])
  .filter(c => Array.isArray(c) && c.length >= 6)
  .map(c => ({ time: Number(c[0]), low: +c[1], high: +c[2], open: +c[3], close: +c[4], volume: +c[5] }))
  .filter(b => Number.isFinite(b.time) && b.close > 0 && b.high >= b.low);

let barsInFlight = false;
async function refreshBars(deep = false) {
  if (barsInFlight) return false;
  barsInFlight = true;
  try {
    const base = `${CONFIG.coinbaseRest}/products/BTC-USD/candles?granularity=60`;
    const latest = parseCbCandles(await fetchJson(base, { timeoutMs: 8000 }));
    if (!latest.length) throw new Error('empty candles');
    let all = latest;
    if (deep || state.bars1m.length < 350) {
      const oldest = Math.min(...latest.map(b => b.time));
      const span = 299 * 60;
      const iso = (s) => new Date(s * 1000).toISOString();
      for (const [st, en] of [[oldest - span, oldest - 60], [oldest - span * 2 - 60, oldest - span - 120]]) {
        try {
          await sleep(150);
          all = all.concat(parseCbCandles(await fetchJson(`${base}&start=${iso(st)}&end=${iso(en)}`, { timeoutMs: 8000 })));
        } catch (e) { logThrottled('cb-deep', 300000, `[bars] older page failed: ${errMsg(e)}`); }
      }
    }
    mergeRestBars(all);
    state.lastTickMs = Math.max(state.lastTickMs, Date.now() - 1000);   // index: REST refresh counts as a tick
    return true;
  } catch (e) {
    logThrottled('cb-bars', 120000, `[bars] Coinbase candles failed: ${errMsg(e)}`);
    return false;
  } finally { barsInFlight = false; }
}
function mergeRestBars(restBars) {
  const map = new Map(state.bars1m.map(b => [b.time, b]));
  const liveLast = state.bars1m[state.bars1m.length - 1];
  for (const rb of restBars) {
    const cur = map.get(rb.time);
    if (cur && liveLast && rb.time === liveLast.time) {
      // still-forming minute: keep the newer live close, widen with REST extremes
      cur.open = rb.open;
      cur.high = Math.max(cur.high, rb.high);
      cur.low = Math.min(cur.low, rb.low);
      cur.volume = Math.max(cur.volume, rb.volume);
    } else {
      map.set(rb.time, { ...rb });
    }
  }
  state.bars1m = Array.from(map.values()).sort((a, b) => a.time - b.time).slice(-BARS_CAP);
}
let bookInFlight = false;
async function refreshBook() {
  if (bookInFlight) return;
  bookInFlight = true;
  try {
    const j = await fetchJson(`${CONFIG.coinbaseRest}/products/BTC-USD/book?level=2`, { timeoutMs: 6000 });
    const map = (rows) => (rows || []).slice(0, 20).map(r => ({ price: parseFloat(r[0]), qty: parseFloat(r[1]) })).filter(x => x.price > 0 && x.qty >= 0);
    const bids = map(j.bids), asks = map(j.asks);
    if (bids.length && asks.length) { state.bids = bids; state.asks = asks; state.bookMs = Date.now(); }
  } catch (e) {
    logThrottled('cb-book', 300000, `[book] Coinbase book failed: ${errMsg(e)}`);
  } finally { bookInFlight = false; }
}

// -----------------------------------------------------------------------------
// KALSHI KXBTC15M: per-window strike map, odds, settlement results
// -----------------------------------------------------------------------------
const kalshiByWin = new Map();   // winId -> { ticker, closeMs, strike, yesAsk, noAsk, result, expirationValue }
let kalshiInFlight = false;
const kalshiMarketInFlight = new Set();
const dollars = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n <= 1 && v !== null && v !== '' ? n : null; };

function ingestKalshiMarket(m) {
  if (!m || typeof m.ticker !== 'string' || !m.ticker.startsWith('KXBTC15M')) return null;
  const closeMs = Date.parse(m.close_time || '');
  if (!Number.isFinite(closeMs)) return null;
  const endIdx = Math.round(closeMs / 900000);
  if (Math.abs(closeMs - endIdx * 900000) > 5000) return null;   // not a 15m boundary
  const winId = endIdx - 1;                                      // the window this market settles
  const rec = kalshiByWin.get(winId) || { winId };
  rec.ticker = m.ticker; rec.closeMs = closeMs; rec.status = m.status || rec.status; rec.updatedMs = Date.now();
  const strike = Number(m.floor_strike);
  if (Number.isFinite(strike) && strike > 1000 && m.floor_strike !== null) {
    const ref = getCompositeUsdSpot() || lastClose();
    if (winId < state.currentWindowId || !ref || Math.abs(strike - ref) / ref <= 0.015) rec.strike = strike;
    else logThrottled('k-strike', 300000, `[kalshi] ignoring strike ${strike} for ${m.ticker}: >1.5% from spot ${ref.toFixed(2)}`);
  }
  rec.yesAsk = dollars(m.yes_ask_dollars); rec.noAsk = dollars(m.no_ask_dollars);
  rec.yesBid = dollars(m.yes_bid_dollars); rec.noBid = dollars(m.no_bid_dollars);
  if (m.result === 'yes' || m.result === 'no') {
    rec.result = m.result;
    const ev = Number(m.expiration_value);
    if (Number.isFinite(ev) && ev > 1000 && m.expiration_value !== null && m.expiration_value !== '') rec.expirationValue = ev;
  }
  kalshiByWin.set(winId, rec);
  if (kalshiByWin.size > 16) {
    for (const k of Array.from(kalshiByWin.keys()).sort((a, b) => a - b).slice(0, kalshiByWin.size - 16)) kalshiByWin.delete(k);
  }
  return rec;
}
async function pollKalshi() {
  if (kalshiInFlight || shuttingDown) return;
  kalshiInFlight = true;
  try {
    const j = await fetchJson(`${CONFIG.kalshiBase}/markets?series_ticker=KXBTC15M&status=open&limit=20`, { timeoutMs: 4000 });
    for (const m of (Array.isArray(j?.markets) ? j.markets : [])) ingestKalshiMarket(m);
    state.kalshiOkMs = Date.now();
  } catch (e) {
    logThrottled('kalshi', 300000, `[kalshi] markets poll failed: ${errMsg(e)}`);
  } finally { kalshiInFlight = false; }
}
async function fetchKalshiMarket(ticker) {
  if (!ticker || kalshiMarketInFlight.has(ticker)) return null;
  kalshiMarketInFlight.add(ticker);
  try {
    const j = await fetchJson(`${CONFIG.kalshiBase}/markets/${encodeURIComponent(ticker)}`, { timeoutMs: 5000 });
    return ingestKalshiMarket(j?.market);
  } catch (e) {
    logThrottled('kalshi-m', 300000, `[kalshi] market ${ticker} failed: ${errMsg(e)}`);
    return null;
  } finally { kalshiMarketInFlight.delete(ticker); }
}


// -----------------------------------------------------------------------------
// WORLD.XYZ + DFLOW SOLANA AUTO-TRADER (Zero-dep Ed25519 + Base58)
// -----------------------------------------------------------------------------
const B58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const B58_MAP = new Map(Array.from(B58_ALPHABET).map((c, i) => [c, i]));
const PKCS8_ED25519_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

function base58Encode(bytes) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  let zeros = 0;
  while (zeros < buf.length && buf[zeros] === 0) zeros++;
  if (zeros===buf.length) return '1'.repeat(zeros);
  const digits = [0];
  for (let i = zeros; i < buf.length; i++) {
    let carry = buf[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = '1'.repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i--) out += B58_ALPHABET[digits[i]];
  return out;
}

function base58Decode(strVal) {
  const s = String(strVal || '').trim();
  if (!s) return Buffer.alloc(0);
  let zeros = 0;
  while (zeros < s.length && s[zeros] === '1') zeros++;
  if (zeros===s.length) return Buffer.alloc(zeros);
  const bytes = [0];
  for (let i = zeros; i < s.length; i++) {
    const val = B58_MAP.get(s[i]);
    if (val === undefined) throw new Error(`Invalid base58 character at index ${i}`);
    let carry = val;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  const out = Buffer.alloc(zeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) out[zeros + i] = bytes[bytes.length - 1 - i];
  return out;
}

function parseSolanaKeypair(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  let bytes;
  if (s.startsWith('[')) {
    const arr = JSON.parse(s);
    if (!Array.isArray(arr)) throw new Error('SOLANA_PRIVATE_KEY JSON must be an array');
    bytes = Buffer.from(arr);
  } else {
    bytes = base58Decode(s);
  }
  if (bytes.length !== 64 && bytes.length !== 32) {
    throw new Error(`SOLANA_PRIVATE_KEY must be 32 or 64 bytes (got ${bytes.length})`);
  }
  const seed32 = bytes.subarray(0, 32);
  const privKey = crypto.createPrivateKey({
    key: Buffer.concat([PKCS8_ED25519_PREFIX, seed32]),
    format: 'der',
    type: 'pkcs8',
  });
  const pubSpki = crypto.createPublicKey(privKey).export({ format: 'der', type: 'spki' });
  const pubKeyBytes = pubSpki.subarray(-32);
  if (bytes.length === 64 && !bytes.subarray(32, 64).equals(pubKeyBytes)) {
    throw new Error('SOLANA_PRIVATE_KEY 64-byte public key half does not match seed');
  }
  return { privKey, pubKeyBytes, pubKeyBase58: base58Encode(pubKeyBytes) };
}

function readCompactU16(buf, offset) {
  let val = 0, shift = 0, pos = offset;
  for (let i = 0; i < 3; i++) {
    if (pos >= buf.length) throw new Error('Unexpected EOF reading compact-u16');
    const b = buf[pos++];
    val |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return { value: val, nextOffset: pos };
    shift += 7;
  }
  throw new Error('Invalid compact-u16');
}

function signSolanaTransaction(txBase64, keypair) {
  if (!keypair) throw new Error('Missing Solana keypair');
  const txBuf = Buffer.from(String(txBase64 || '').trim(), 'base64');
  if (txBuf.length < 70) throw new Error('Transaction buffer too short');
  const { value: numSigs, nextOffset: sigStart } = readCompactU16(txBuf, 0);
  if (numSigs < 1 || numSigs > 16) throw new Error(`Invalid signature count: ${numSigs}`);
  const msgStart = sigStart + numSigs * 64;
  if (msgStart >= txBuf.length) throw new Error('Malformed Solana transaction');
  const msgBytes = txBuf.subarray(msgStart);
  const isVersioned = (msgBytes[0] & 0x80) !== 0;
  const keysCountOffset = isVersioned ? 4 : 3;
  const { value: numKeys, nextOffset: keysStart } = readCompactU16(msgBytes, keysCountOffset);
  if (numKeys < numSigs || keysStart + numSigs * 32 > msgBytes.length) {
    throw new Error('Malformed Solana message account keys');
  }
  let signerIdx = -1;
  for (let i = 0; i < numSigs; i++) {
    const k = msgBytes.subarray(keysStart + i * 32, keysStart + (i + 1) * 32);
    if (k.equals(keypair.pubKeyBytes)) { signerIdx = i; break; }
  }
  if (signerIdx < 0) throw new Error(`Signer ${keypair.pubKeyBase58} not in transaction signer slots`);
  const sig = crypto.sign(null, msgBytes, keypair.privKey);
  if (sig.length !== 64) throw new Error(`Unexpected Ed25519 sig length ${sig.length}`);
  sig.copy(txBuf, sigStart + signerIdx * 64);
  return { signedBase64: txBuf.toString('base64'), signature: base58Encode(sig) };
}

let worldKeypair = null;
let worldKeypairError = null;
if (CONFIG.solanaPrivateKey) {
  try { worldKeypair = parseSolanaKeypair(CONFIG.solanaPrivateKey); }
  catch (e) { worldKeypairError = errMsg(e); console.error(`[world] invalid SOLANA_PRIVATE_KEY: ${worldKeypairError}`); }
}

const worldByWin = new Map();
const worldTradeWindows = new Set();
const quotingWindows = new Set();
const worldStats = {
  lastPollMs: 0,
  lastPollCount: 0,
  totalScanned: 0,
  sampleBtcMarkets: [],
  lastError: null,
  dailyBreakerTrippedDay: null,
  recentTrades: [], // latest 25
  balances: { sol: null, cashUsd: null, lowSolWarning: false, updatedMs: null, error: null },
};
let worldBalInFlight = null;
let worldBalLastMs = 0;
let worldPollInFlight = false;

function normProbDollar(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n <= 1) return n;
  if (n <= 100) return n / 100;
  return null;
}

function parseWorldCloseMs(m) {
  const raw = m?.closeTime ?? m?.close_time ?? m?.expirationTime ?? m?.expiration_time ?? m?.endDate ?? m?.end_date ?? m?.expirationTs ?? m?.closeTs;
  if (raw == null || raw === '') return null;
  if (typeof raw === 'number' || /^\d+(\.\d+)?$/.test(String(raw).trim())) {
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0) return null;
    return num < 1e12 ? num * 1000 : num;
  }
  const ms = Date.parse(String(raw));
  return Number.isFinite(ms) ? ms : null;
}

function extractWorldAccounts(m) {
  const accts = m?.accounts && typeof m.accounts === 'object' ? m.accounts : null;
  if (accts) {
    const preferred = accts[CONFIG.worldCashMint];
    if (preferred && (preferred.yesMint || preferred.noMint)) {
      return {
        settlementMint: CONFIG.worldCashMint,
        yesMint: preferred.yesMint || null,
        noMint: preferred.noMint || null,
        marketLedger: preferred.marketLedger || null,
      };
    }
    for (const [mint, info] of Object.entries(accts)) {
      if (info && (info.yesMint || info.noMint) && (info.isInitialized !== false)) {
        return {
          settlementMint: mint,
          yesMint: info.yesMint || null,
          noMint: info.noMint || null,
          marketLedger: info.marketLedger || null,
        };
      }
    }
  }
  return {
    settlementMint: m?.settlementMint || m?.collateralMint || CONFIG.worldCashMint,
    yesMint: m?.yesMint || m?.yes_mint || null,
    noMint: m?.noMint || m?.no_mint || null,
    marketLedger: m?.marketLedger || m?.market_ledger || null,
  };
}

function parseWorldOpenMs(m) {
  const raw = m?.openTime ?? m?.open_time ?? m?.startTime ?? m?.start_time ?? m?.startDate ?? m?.start_date ?? m?.openTs;
  if (raw == null || raw === '') return null;
  if (typeof raw === 'number' || /^\d+(\.\d+)?$/.test(String(raw).trim())) {
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0) return null;
    return num < 1e12 ? num * 1000 : num;
  }
  const ms = Date.parse(String(raw));
  return Number.isFinite(ms) ? ms : null;
}

function isWorldBtc15mMarket(m) {
  if (!m || typeof m !== 'object') return false;
  const status = String(m.status || '').toLowerCase();
  if (status && ['closed', 'settled', 'resolved', 'finalized', 'determined', 'inactive'].includes(status)) return false;
  const ticker = String(m.ticker || m.marketTicker || '').toUpperCase();
  const series = String(m.seriesTicker || m.eventTicker || '').toUpperCase();
  const title = String(m.title || m.question || m.name || '');
  if (ticker.startsWith('WXBTC15M') || series.startsWith('WXBTC15M') || ticker.startsWith('KXBTC15M') || series.startsWith('KXBTC15M')) return true;
  if (/^WXBTC(5M|60M|YR|1D|1H)/i.test(ticker)) return false;
  const hasBtc = /\b(btc|bitcoin)\b/i.test(`${ticker} ${series} ${title}`);
  if (!hasBtc) return false;
  if (/\b(eth|ethereum|sol|solana|xrp|doge|bnb)\b/i.test(title)) return false;
  const openMs = parseWorldOpenMs(m);
  const closeMs = parseWorldCloseMs(m);
  if (Number.isFinite(openMs) && Number.isFinite(closeMs)) {
    const durMin = (closeMs - openMs) / 60000;
    if (durMin >= 12 && durMin <= 18) return true;
  }
  return /(15\s*m|15\s*min|15-min|up or down|btc[-\s]?up)/i.test(`${ticker} ${series} ${title}`);
}

function ingestWorldMarket(m) {
  if (!isWorldBtc15mMarket(m)) return null;
  const closeMs = parseWorldCloseMs(m);
  if (!Number.isFinite(closeMs)) return null;
  const endIdx = Math.round(closeMs / 900000);
  if (Math.abs(closeMs - endIdx * 900000) > 90000) return null;
  const winId = endIdx - 1;
  const accts = extractWorldAccounts(m);
  if (!accts.yesMint || !accts.noMint) return null;
  const rec = {
    winId,
    ticker: String(m.ticker || m.marketTicker || ''),
    title: String(m.title || m.question || m.name || ''),
    closeMs,
    status: String(m.status || "").toLowerCase(),
    yesMint: accts.yesMint,
    noMint: accts.noMint,
    settlementMint: accts.settlementMint || CONFIG.worldCashMint,
    marketLedger: accts.marketLedger || null,
    yesAsk: normProbDollar(m.yesAsk ?? m.yes_ask ?? m.yes_ask_dollars),
    yesBid: normProbDollar(m.yesBid ?? m.yes_bid ?? m.yes_bid_dollars),
    noAsk: normProbDollar(m.noAsk ?? m.no_ask ?? m.no_ask_dollars),
    noBid: normProbDollar(m.noBid ?? m.no_bid ?? m.no_bid_dollars),
    updatedMs: Date.now(),
  };
  worldByWin.set(winId, rec);
  if (worldByWin.size > 16) {
    for (const k of Array.from(worldByWin.keys()).sort((a, b) => a - b).slice(0, worldByWin.size - 16)) worldByWin.delete(k);
  }
  return rec;
}

const WORLD_PROXY_HEADERS = {
  Origin: 'https://world.xyz',
  Referer: 'https://world.xyz/',
};

async function refreshWorldMarkets() {
  if (!CONFIG.worldEnabled || worldPollInFlight || shuttingDown) return;
  worldPollInFlight = true;
  try {
    let matched = 0;
    let scanned = 0;
    const samples = [];
    // Fast path: query seriesTicker=WXBTC15M directly first
    try {
      const fastUrl = new URL(CONFIG.worldMarketsUrl);
      fastUrl.searchParams.set('seriesTicker', 'WXBTC15M');
      fastUrl.searchParams.set('status', 'active');
      const fj = await fetchJson(fastUrl.toString(), { timeoutMs: 6000, headers: WORLD_PROXY_HEADERS });
      const flist = Array.isArray(fj) ? fj : (Array.isArray(fj?.markets) ? fj.markets : (Array.isArray(fj?.data) ? fj.data : []));
      scanned += flist.length;
      for (const m of flist) {
        if (ingestWorldMarket(m)) matched++;
      }
    } catch (_) {}

    let cursor = null;
    for (let page = 0; page < 50 && !worldByWin.has(state.currentWindowId); page++) {
      const u = new URL(CONFIG.worldMarketsUrl);
      if (!u.searchParams.has('status')) u.searchParams.set('status', 'active');
      if (!u.searchParams.has('limit')) u.searchParams.set('limit', '200');
      if (cursor) u.searchParams.set('cursor', String(cursor));
      const j = await fetchJson(u.toString(), { timeoutMs: 10000, headers: WORLD_PROXY_HEADERS });
      const list = Array.isArray(j) ? j : (Array.isArray(j?.markets) ? j.markets : (Array.isArray(j?.data) ? j.data : []));
      scanned += list.length;
      for (const m of list) {
        const rec = ingestWorldMarket(m);
        if (rec) matched++;
        if (samples.length < 5 && /\b(btc|bitcoin)\b/i.test(`${m?.ticker || ''} ${m?.title || ''} ${m?.question || ''}`)) {
          samples.push({
            ticker: m?.ticker || m?.marketTicker || null,
            title: String(m?.title || m?.question || '').slice(0, 80),
            status: m?.status || null,
            openTime: m?.openTime ?? m?.open_time ?? m?.startTime ?? null,
            closeTime: m?.closeTime ?? m?.close_time ?? m?.expirationTime ?? null,
            hasAccounts: !!(m?.accounts && Object.keys(m.accounts).length),
          });
        }
      }
      const next = j?.cursor || j?.nextCursor || j?.next_cursor || null;
      if (!next || next === cursor || !list.length) break;
      if (worldByWin.has(state.currentWindowId) && page >= 4) break;
      cursor = next;
    }
    worldStats.lastPollMs = Date.now();
    worldStats.lastPollCount = matched;
    worldStats.totalScanned = scanned;
    worldStats.sampleBtcMarkets = samples;
    worldStats.lastError = null;
  } catch (e) {
    worldStats.lastError = errMsg(e);
    logThrottled('world-mkt', 120000, `[world] markets poll failed: ${worldStats.lastError}`);
  } finally {
    worldPollInFlight = false;
  }
}

function findWorldBtc15mMarket(winId) {
  return worldByWin.get(winId) || null;
}

// Execution accounting is independent of training data. All USD values here are
// integer microdollars. Wins do not replenish the daily loss allowance.
const MICRO = 1_000_000;
const lossLimit = Math.floor(CONFIG.worldMaxDailyLossUsd * MICRO);
const solCeiling = Number(process.env.WORLD_SOL_USD_CEILING || 0);
const today = ms => new Date(ms).toISOString().slice(0, 10);
const invariant = (condition, reason) => { if (!condition) throw Error(reason); };
const natural = n => Number.isSafeInteger(n) && n >= 0;
let ledger, ledgerError = 'Execution ledger starting', policy, policyError;
function dbGuard(fn) {
  try { return fn(); }
  catch (error) {
    ledgerError = 'Execution ledger unavailable: ' + errMsg(error);
    throw error;
  }
}
function openLedger() {
  try {
    invariant(DATA_DIR === CONFIG.dataDir, 'Persistent DATA_DIR unavailable');
    const { DatabaseSync } = require('node:sqlite');
    ledger = new DatabaseSync(path.join(DATA_DIR, 'world-execution.sqlite'));
    ledger.exec(`PRAGMA busy_timeout=2000; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS orders (
        win INTEGER PRIMARY KEY, sig TEXT UNIQUE NOT NULL, updated INTEGER NOT NULL,
        reserved INTEGER NOT NULL CHECK(reserved>=0), loss INTEGER NOT NULL CHECK(loss>=0),
        day TEXT, revision INTEGER NOT NULL, details TEXT NOT NULL CHECK(json_valid(details)));
      CREATE INDEX IF NOT EXISTS orders_open ON orders(reserved) WHERE reserved>0;
      CREATE INDEX IF NOT EXISTS orders_updated ON orders(updated);
      CREATE INDEX IF NOT EXISTS orders_day ON orders(day);
      CREATE TABLE IF NOT EXISTS quotes (win INTEGER, at INTEGER, details TEXT);
      CREATE TABLE IF NOT EXISTS events (sig TEXT, at INTEGER, details TEXT);
      CREATE TABLE IF NOT EXISTS migration (id INTEGER PRIMARY KEY);`);
    invariant(ledger.prepare('PRAGMA quick_check').get().quick_check === 'ok','Ledger integrity failure');
    ledgerError = null;
    atomicLedger(() => {
      if (ledger.prepare('SELECT id FROM migration WHERE id=1').get()) return;
      // Legacy submissions lack verified receipts. Never infer a win from the call log.
      const legacy = [state.activeWindowCall, ...state.pendingSettles.map(j=>j.call), ...state.windowHistory];
      for (const row of legacy) {
        if (!row?.worldTraded) continue;
        const winId = row.winId ?? row.windowId;
        invariant(Number.isSafeInteger(winId), 'Unidentified legacy exposure');
        if (ledger.prepare('SELECT win FROM orders WHERE win=?').get(winId)) continue;
        writeOrder({ winId, txSig: row.worldTxSig || 'legacy-'+winId, status:'unresolved',
          ts:Date.now(), legacy:true, reserved:lossLimit, loss:0, error:'Legacy submission requires reconciliation' });
      }
      ledger.exec('INSERT INTO migration VALUES (1)');
    });
  } catch (e) { ledgerError = 'Ledger locked: ' + errMsg(e); console.error(ledgerError); }
}
function atomicLedger(fn) {
  invariant(ledger && !ledgerError, ledgerError || 'Ledger offline');
  return dbGuard(() => {
    ledger.exec('BEGIN IMMEDIATE');
    try { const value = fn(); ledger.exec('COMMIT'); return value; }
    catch (e) { ledger.exec('ROLLBACK'); throw e; }
  });
}
function writeOrder(row) {
  invariant(natural(row.reserved) && natural(row.loss), 'Invalid ledger amounts');
  const at = Date.now(), details = JSON.stringify(row);
  ledger.prepare(`INSERT INTO orders VALUES (?,?,?,?,?,?,1,?)
    ON CONFLICT(win) DO UPDATE SET updated=excluded.updated,reserved=excluded.reserved,
    loss=excluded.loss,day=excluded.day,revision=revision+1,details=excluded.details`)
    .run(row.winId,row.txSig,at,row.reserved,row.loss,row.day ?? null,details);
  ledger.prepare('INSERT INTO events VALUES (?,?,?)').run(row.txSig,at,details);
}
function readOrder(winId) {
  return dbGuard(()=> {
    const entry = ledger.prepare('SELECT details FROM orders WHERE win=?').get(winId);
    return entry ? JSON.parse(entry.details) : null;
  });
}
function exposure(now=Date.now()) {
  invariant(!ledgerError,ledgerError);
  return dbGuard(()=> {
    const totals=ledger.prepare(`SELECT coalesce(sum(reserved),0) AS held,
      coalesce(sum(CASE WHEN day=? THEN loss ELSE 0 END),0) AS lost FROM orders
      WHERE reserved>0 OR day=?`).get(today(now),today(now));
    invariant(natural(totals.held) && natural(totals.lost),'Invalid risk totals');
    return { ...totals, available:Math.max(0,lossLimit-totals.held-totals.lost) };
  });
}
function reserve(row) {
  invariant(natural(row.reserved) && row.reserved>0 && row.status==='intent','Invalid reservation');
  const problem=atomicLedger(()=>{
    if (readOrder(row.winId)) return 'already-traded-window';
    if (row.reserved>exposure().available) return 'daily-loss-limit';
    writeOrder({...row,loss:0});
    return null;
  });
  invariant(!problem,problem);
}
function transition(old, patch) {
  return atomicLedger(()=>{
    const row=readOrder(old.winId);
    if (!row || row.txSig!==old.txSig || row.status!==old.status || row.day) return null;
    const updated={...row,...patch};
    writeOrder(updated);
    return updated;
  });
}
function riskStatus() {
  let risk={}, recent=worldStats.recentTrades;
  if (!ledgerError) try {
    const {held,lost,available}=exposure();
    risk={dailyLossUsd:lost/MICRO,openReservationsUsd:held/MICRO,remainingRiskUsd:available/MICRO};
    const rows=dbGuard(()=>ledger.prepare('SELECT details FROM orders ORDER BY updated DESC LIMIT 25').all()
      .map(({details})=>{
        const {ts,winId,ticker,direction,status,txSig,impliedCents,worstCents,reserved,error,payout,fillSig,day}=JSON.parse(details);
        return {ts,winId,ticker,direction,status,txSig,impliedCents,worstCents,reservedUsd:reserved/MICRO,
          error,payoutUsd:payout==null?null:payout/MICRO,fillSig,settled:!!day};
      }));
    recent=[...rows,...recent].sort((a,b)=>b.ts-a.ts).slice(0,25);
  } catch {}
  const lock=ledgerError || (CONFIG.worldAutoTrade && (!worldKeypair?'Missing signer':policyError || '5B requires dry-run mode')) || null;
  return {dailyLossUsd:null,openReservationsUsd:null,remainingRiskUsd:null,...risk,
    ledgerError,executionLock:lock,autoTrade:!!(CONFIG.worldEnabled && CONFIG.worldAutoTrade && !lock),
    recentTrades:recent};
}
function feeMicros(lamports, ceiling) {
  invariant(natural(lamports) && natural(ceiling) && ceiling>0,'Invalid SOL fee conversion');
  const result=Number((BigInt(lamports)*BigInt(ceiling)+999n)/1000n);
  invariant(natural(result),'Fee overflow');
  return result;
}

function classifyDflowError(msg) {
  const s = String(msg || '');
  if (/401|403|unauthorized|forbidden|api.?key/i.test(s)) {
    return 'DFlow API key missing or invalid (set DFLOW_API_KEY in Railway)';
  }
  if (/proof|kyc|verify|verification/i.test(s)) {
    return 'Wallet may need one-time verification at https://dflow.net/proof';
  }
  if (/route_not_found|route not found|404/i.test(s)) {
    return 'Route not available on this endpoint (requires quote-api.dflow.net + DFLOW_API_KEY)';
  }
  return null;
}

async function solanaRpcCall(method, params, timeoutMs = 4500) {
  const res = await fetch(CONFIG.solanaRpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
  const j = await res.json();
  if (j.error) throw new Error(`Solana RPC error: ${j.error.message || JSON.stringify(j.error)}`);
  return j.result;
}

async function fetchWorldWalletBalances({ force = false } = {}) {
  if (!worldKeypair) {
    worldStats.balances = { sol: null, cashUsd: null, lowSolWarning: false, updatedMs: null, error: worldKeypairError || 'No wallet configured' };
    return worldStats.balances;
  }
  const now = Date.now();
  if (worldBalInFlight) return worldBalInFlight;
  if (!force && worldBalLastMs && (now - worldBalLastMs) < 20000 && worldStats.balances.updatedMs) {
    return worldStats.balances;
  }
  worldBalInFlight = (async () => {
    try {
      const pub = worldKeypair.pubKeyBase58;
      const [balRes, tokRes] = await Promise.all([
        solanaRpcCall('getBalance', [pub, { commitment: 'confirmed' }]),
        solanaRpcCall('getTokenAccountsByOwner', [pub, { mint: CONFIG.worldCashMint }, { encoding: 'jsonParsed', commitment: 'confirmed' }]),
      ]);
      if (!Number.isFinite(balRes?.value) || balRes.value < 0 || !Array.isArray(tokRes?.value)) {
        throw new Error('Incomplete RPC balance response');
      }
      const lamports = balRes.value;
      const sol = Number.isFinite(lamports) ? Math.round((lamports / 1e9) * 1e6) / 1e6 : null;
      let cashUsd = 0;
      const accts = tokRes.value;
      for (const a of accts) {
        const ta = a?.account?.data?.parsed?.info?.tokenAmount;
        const ui = ta?.uiAmount ?? Number(ta?.uiAmountString ?? NaN);
        const amount = Number.isFinite(ui) ? ui :
          (/^\d+$/.test(ta?.amount) && Number.isInteger(ta.decimals) ? Number(ta.amount) / 10 ** ta.decimals : NaN);
        if (!Number.isFinite(amount) || amount < 0) throw new Error('Invalid CASH token balance');
        cashUsd += amount;
      }
      cashUsd = Math.round(cashUsd * 100) / 100;
      worldBalLastMs = Date.now();
      worldStats.balances = {
        sol,
        cashUsd,
        lowSolWarning: sol !== null && sol < 0.005,
        updatedMs: worldBalLastMs,
        error: null,
      };
    } catch (e) {
      worldStats.balances = {
        ...worldStats.balances,
        error: errMsg(e),
      };
    } finally {
      worldBalInFlight = null;
    }
    return worldStats.balances;
  })();
  return worldBalInFlight;
}

// Decimal strings only. Never coerce an unsafe JSON number or compare rounded prices.
function units(value, field, allowZero=false) {
  invariant((typeof value==='string'||natural(value)) && /^(0|[1-9]\d{0,19})$/.test(String(value)), 'Invalid '+field);
  const n=BigInt(value);
  invariant((allowZero||n>0n)&&n<=0xffffffffffffffffn,'Invalid '+field);
  return n;
}
const tokenPrograms = new Set(['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA','TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb']);
function address(key) {
  invariant(typeof key==='string' && key.length<=44 && base58Decode(key).length===32,'Invalid Solana address');
  return key;
}
async function parsedAccounts(keys) {
  keys.forEach(address);
  const response=await solanaRpcCall('getMultipleAccounts',[keys,{encoding:'jsonParsed',commitment:'finalized'}]);
  invariant(response?.value?.length===keys.length,'Missing RPC accounts');
  return response.value;
}
async function mintPair(input, output) {
  invariant(input===CONFIG.worldCashMint && input!==output,'Unexpected settlement mint');
  const pair=await parsedAccounts([input,output]);
  const decimals=pair.map(account=>{
    const p=account?.data?.parsed;
    invariant(tokenPrograms.has(account?.owner)&&p?.type==='mint'&&p.info.isInitialized===true,'Unverified mint');
    const d=p.info.decimals;
    invariant(natural(d)&&d<=12,'Unsupported mint decimals');
    return d;
  });
  invariant(decimals[0]===6,'CASH must use six decimals');
  return decimals;
}
function quoteBounds(q,input,output,amount,decimals,bps) {
  invariant(q?.isNativePredictionMarketOutput!==false && !q?.predictionMarketInitPayerMustSign,'Unapproved market initialization');
  invariant(q?.inputMint===input && q.outputMint===output,'Quote mint mismatch');
  const debit=units(q.inAmount,'inAmount'), proceeds=units(q.outAmount,'outAmount');
  invariant(debit===units(amount,'requested amount'),'Quote debit mismatch');
  invariant(natural(bps)&&bps<10000 && natural(decimals)&&decimals<=12,'Invalid quote precision');
  invariant((q.inputDecimals??6)===6 && (q.outputDecimals??decimals)===decimals,'Quote decimals mismatch');
  const slip=q.predictionMarketSlippageBps??q.slippageBps;
  if(q.slippageBps!=null)invariant(natural(q.slippageBps)&&q.slippageBps<=bps,'Inconsistent slippage');
  invariant(natural(slip)&&slip<=bps,'Unverified slippage');
  const floor=proceeds*BigInt(10000-slip)/10000n;
  const minimum=units(q.minOutAmount??q.otherAmountThreshold,'minOutAmount');
  if(q.otherAmountThreshold!=null) invariant(units(q.otherAmountThreshold,'threshold')===minimum,'Conflicting minimums');
  invariant(minimum<=proceeds && floor>0n && minimum>=floor,'Inconsistent minimum output');
  const scale=10n**BigInt(decimals);
  const numerator=debit*100n*scale;
  const cap=BigInt(Math.floor(CONFIG.maxShareCents*10000));
  const price=n=>Number((numerator*10000n+n*1000000n-1n)/(n*1000000n))/10000;
  return {input,output,decimals,debit:Number(debit),minimum:String(minimum),quoted:String(proceeds),
    inUsd:Number(debit)/MICRO,outShares:Number(proceeds)/Number(scale),
    impliedCents:price(proceeds),worstCents:price(minimum),
    withinCap:numerator*10000n<=cap*minimum*1000000n};
}
async function fetchDflowOrder({ inputMint, outputMint, amountBaseUnits, userPublicKey, slippageBps, quoteOnly = false }) {
  const [,decimals]=await mintPair(inputMint,outputMint);
  const params=new URLSearchParams({inputMint,outputMint,amount:String(amountBaseUnits),userPublicKey,
    slippageBps:String(slippageBps),predictionMarketSlippageBps:String(slippageBps),
    transactionVersion:'v0',prioritizationFeeLamports:'auto',dynamicComputeUnitLimit:'true'});
  const headers={...WORLD_PROXY_HEADERS};
  // Quote-only reads may use World's quote API with WORLD_API_KEY when no DFlow key is set.
  // The signing path is unchanged: it never uses the World key or endpoint.
  const viaWorld = quoteOnly && !CONFIG.dflowApiKey && !!CONFIG.worldApiKey;
  if(viaWorld) headers['x-api-key']=CONFIG.worldApiKey;
  else if(CONFIG.dflowApiKey) headers['x-api-key']=CONFIG.dflowApiKey;
  const started=Date.now();
  if (quoteOnly) params.delete('userPublicKey');
  const base = viaWorld ? 'https://quote-api.world.xyz' : quoteOnly ? 'https://quote-api.dflow.net' : CONFIG.dflowApiUrl;
  const quote=await fetchJson(base+'/order?'+params,{timeoutMs:9000,headers});
  if (quoteOnly) invariant(quote.isNativePredictionMarketOutput === true && !quote.transaction,
    'Expected a World quote without a transaction');
  let deadline=started+15000;
  for (const k of ['expiresAt','expirationTime','deadline','expiry','expireAt','expiresAtMs']) {
    if(quote[k]==null)continue;
    const raw=quote[k], num=Number(raw);
    const ms=Number.isFinite(num)?(num<1e12?num*1000:num):Date.parse(raw);
    invariant(Number.isFinite(ms),'Invalid quote deadline');
    deadline=Math.min(deadline,ms);
  }
  invariant(Date.now()<deadline,'Quote expired');
  return {...quoteBounds(quote,inputMint,outputMint,amountBaseUnits,decimals,slippageBps),
    deadline,transaction:quote.transaction,lastHeight:quote.lastValidBlockHeight};
}
// Only allow an independently reviewed instruction schema. The quote service
// cannot supply the policy, extra instructions, writable accounts or offsets.
const computeBudget='ComputeBudget111111111111111111111111111111';
function loadPolicy() {
  policy=null;
  try {
    invariant(process.env.WORLD_ROUTE_POLICY,'Missing audited WORLD_ROUTE_POLICY');
    const p=JSON.parse(process.env.WORLD_ROUTE_POLICY);
    address(p.program); address(p.marketProgram);
    invariant(Array.isArray(p.accounts)&&p.accounts.length>0,'Missing account schema');
    const roles=new Set(['wallet','input','output','source','destination','market','order']);
    for(const a of p.accounts) {
      if(!roles.has(a.key)) address(a.key);
      invariant(typeof a.writable==='boolean','Missing account access');
    }
    for(const role of ['wallet','source','destination','market'])
      invariant(p.accounts.some(a=>a.key===role),'Missing '+role);
    invariant(typeof p.data==='string' && /^([0-9a-f]{2}){8,}/.test(p.data)
      && p.data.split('{in}').length===2 && p.data.split('{min}').length===2
      && /^([a-f0-9]{2})+$/.test(p.data.replace(/\{in\}|\{min\}/g,'00')),'Invalid instruction schema');
    invariant(natural(solCeiling)&&solCeiling>0,'Set WORLD_SOL_USD_CEILING');
    invariant(natural(p.maxLamports)&&p.maxLamports>0 && natural(p.claimLamports??0),'Invalid route fee ceilings');
    const l=p.marketLayout;
    invariant(l && /^(?:[a-f0-9]{2}){8,}$/.test(l.prefix) &&
      ['yes','no','cash','closeSeconds'].every(k=>natural(l[k])),'Missing audited market layout');
    if(l.result!=null)invariant(natural(l.result)&&natural(l.yesFinal)&&natural(l.noFinal)
      && l.yesFinal!==l.noFinal && Math.max(l.yesFinal,l.noFinal)<=255,'Invalid final outcome layout');
    policy=p; policyError=null;
  } catch(e) { policyError=errMsg(e); }
}
function readMessage(tx) {
  invariant(typeof tx==='string' && tx.length<=1644,'Missing or oversized transaction');
  const buf=Buffer.from(tx,'base64');
  invariant(buf.length<=1232 && buf.toString('base64')===tx,'Noncanonical transaction');
  let pos=0;
  function take(n) {
    invariant(natural(n)&&pos+n<=buf.length,'Truncated message');
    const part=buf.subarray(pos,pos+n); pos+=n; return part;
  }
  const byte=()=>take(1)[0];
  function length() {
    const b=byte();
    if(b<128)return b;
    const high=byte();
    invariant(high>0&&high<128,'Invalid message length');
    return (b&127)+(high<<7);
  }
  const list=fn=>Array.from({length:length()},fn);
  invariant(length()===1 && take(64).every(x=>x===0),'Require single unsigned payer');
  const message=buf.subarray(pos);
  if(buf[pos]===128)byte();
  invariant(byte()===1 && byte()===0,'Unexpected signer header');
  const readonly=byte(), keys=list(()=>base58Encode(take(32)));
  invariant(readonly<keys.length&&keys.length<=256,'Invalid key list');
  const hash=base58Encode(take(32));
  const instructions=list(()=>({program:byte(),idx:[...take(length())],data:take(length())}));
  // No unresolved address indirection. Reject tables rather than trusting proxy addresses.
  if(message[0]===128)invariant(length()===0,'Address lookup tables not authorized');
  invariant(pos===buf.length && new Set(keys).size===keys.length,'Ambiguous transaction');
  return {message,keys,hash,instructions,writable:keys.length-readonly};
}
const le64=n=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(n));return b.toString('hex')};
function decodeRoute(q,m,wallet,p) {
  invariant(p && q.withinCap,'Unapproved route or price');
  const tx=readMessage(q.transaction), {keys,instructions,writable}=tx;
  invariant(keys[0]===wallet,'Wrong payer');
  const ix=instructions.at(-1);
  invariant(ix && keys[ix.program]===p.program && ix.program>=writable,'Unexpected program');
  const used=new Set([ix.program]), budget=new Set();
  for(const b of instructions.slice(0,-1)){
    const opcode=b.data[0];
    invariant(keys[b.program]===computeBudget && b.program>=writable && !b.idx.length &&
      ((opcode===2&&b.data.length===5)||(opcode===3&&b.data.length===9))&&!budget.has(opcode),'Unexpected instruction');
    budget.add(opcode);used.add(b.program);
  }
  const expected=p.data.replace('{in}',le64(q.debit)).replace('{min}',le64(q.minimum));
  invariant(ix.data.toString('hex')===expected,'Unverified debit, minimum or discriminator');
  invariant(ix.idx.length===p.accounts.length,'Unexpected account count');
  const roles={wallet,input:q.input,output:q.output,market:address(m.marketLedger)};
  for(const [i,rule] of p.accounts.entries()){
    const index=ix.idx[i], key=keys[index];
    invariant(key && (index<writable)===rule.writable,'Wrong account permissions');
    if(['source','destination','order'].includes(rule.key)) roles[rule.key]??=key;
    invariant(key===(roles[rule.key]??rule.key),'Unexpected account');
    used.add(index);
  }
  invariant(used.size===keys.length && new Set(Object.values(roles)).size===Object.keys(roles).length,'Unexpected or aliased key');
  return {...tx,...roles,program:p.program,marketProgram:p.marketProgram};
}
function tokenAmount(account,mint,wallet,decimals) {
  const p=account?.data?.parsed, t=p?.info;
  invariant(tokenPrograms.has(account?.owner)&&p?.type==='account'&&t.owner===wallet&&t.mint===mint&&
    t.state==='initialized'&&!t.delegate&&!t.closeAuthority&&t.tokenAmount.decimals===decimals,'Unexpected token account');
  return units(t.tokenAmount.amount,'token balance',true);
}
function marketResult(account,owner,layout,m) {
  invariant(account?.owner===owner && account.data?.[1]==='base64','Unknown market owner or encoding');
  const data=Buffer.from(account.data[0],'base64');
  const keyAt=offset=>base58Encode(data.subarray(offset,offset+32));
  invariant(data.toString('hex').startsWith(layout.prefix) && keyAt(layout.yes)===m.yesMint &&
    keyAt(layout.no)===m.noMint && keyAt(layout.cash)===m.settlementMint &&
    data.readBigUInt64LE(layout.closeSeconds)*1000n===BigInt(m.closeMs),'Market account identity mismatch');
  if(layout.result==null)return null;
  invariant(layout.result<data.length,'Missing result byte');
  const byte=data[layout.result];
  return byte===layout.yesFinal?'LONG':byte===layout.noFinal?'SHORT':null;
}
async function verifyRoute(q,m,wallet) {
  const tx=decodeRoute(q,m,wallet,policy);
  const {source,destination,market,program,order,hash}=tx;
  const [accounts,fee,sim,spot]=await Promise.all([
    parsedAccounts([source,destination,market,program,...(order?[order]:[])]),
    solanaRpcCall('getFeeForMessage',[tx.message.toString('base64'),{commitment:'confirmed'}]),
    solanaRpcCall('simulateTransaction',[q.transaction,{encoding:'base64',sigVerify:false,replaceRecentBlockhash:false,
      commitment:'confirmed',accounts:{encoding:'jsonParsed',addresses:[source,destination,...(order?[order]:[])]}}]),
    fetchJson(CONFIG.coinbaseRest+'/products/SOL-USD/ticker',{timeoutMs:4000})
  ]);
  invariant(Number(spot.price)>0 && Number(spot.price)<=solCeiling && Math.abs(Date.now()-Date.parse(spot.time))<60000,'SOL fee ceiling or feed stale');
  invariant(accounts[3]?.executable===true && !marketResult(accounts[2],tx.marketProgram,policy.marketLayout,m),'Wrong program or market finalized');
  invariant(natural(fee?.value)&&fee.value>0 && sim?.value?.err===null,'Cannot prove fees or simulation failed');
  const [src,dst,escrow]=sim.value.accounts;
  const before=tokenAmount(accounts[0],q.input,wallet,6), after=tokenAmount(src,q.input,wallet,6);
  const start=tokenAmount(accounts[1],q.output,wallet,q.decimals), end=tokenAmount(dst,q.output,wallet,q.decimals);
  invariant(before-after===BigInt(q.debit) && start===0n,'Unexpected simulated debit or existing position');
  invariant(order ? accounts[4]===null && escrow?.owner===program && end===0n : end>=BigInt(q.minimum),'Unverified simulated proceeds');
  // Charge every payer lamport including rent. Reject RPCs that omit balance metadata.
  const pre=sim.value.preBalances?.[0],post=sim.value.postBalances?.[0];
  invariant(natural(pre)&&natural(post)&&pre-post>=fee.value,'Unverified simulated payer cost');
  const maxLamports=policy.maxLamports, claimLamports=policy.claimLamports??0;
  invariant(pre-post<=maxLamports,'Simulated SOL spend exceeds route budget');
  return {source,destination,market,program,order,hash,maxLamports,
    yesMint:m.yesMint,noMint:m.noMint,settlementMint:m.settlementMint,marketProgram:tx.marketProgram,
    layout:policy.marketLayout,claimLamports,fee:feeMicros(maxLamports,solCeiling)+feeMicros(claimLamports,solCeiling)};
}

async function sendSolanaTransaction(signedBase64) {
  const res = await fetch(CONFIG.solanaRpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'sendTransaction',
      params: [signedBase64, { encoding: 'base64', skipPreflight: false, preflightCommitment: 'confirmed', maxRetries: 0 }],
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
  const j = await res.json();
  if (j.error) throw new Error(`Solana RPC error: ${j.error.message || JSON.stringify(j.error)}`);
  if (!j.result) throw new Error('Solana RPC returned empty signature');
  return String(j.result);
}

function recordWorldTrade(entry) {
  worldStats.recentTrades.unshift(entry);
  if (worldStats.recentTrades.length > 25) worldStats.recentTrades.length = 25;
}

function matchingMarket(m,n) {
  return !!n && ['ticker','winId','closeMs','yesMint','noMint','settlementMint','marketLedger'].every(k=>m[k]===n[k]);
}
function guardWindow(call,m,q,now=Date.now()) {
  invariant(!shuttingDown && state.activeWindowCall===call && call.grade==='A' &&
    state.currentWindowId===call.windowId && call.windowId===m.winId &&
    matchingMarket(m,currentWorldSnapshot(now)) && /^([WK]XBTC15M)(-|$)/i.test(m.ticker) &&
    m.closeMs===(m.winId+1)*900000 && ['active','open'].includes(m.status) &&
    m.yesMint!==m.noMint && m.settlementMint===CONFIG.worldCashMint,'Market or call changed');
  invariant(m.closeMs-now>=Math.max(5,CONFIG.minRemMins)*60000,'Too late to sign');
  invariant(now<q.deadline && q.input===m.settlementMint && q.output===(call.direction==='LONG'?m.yesMint:m.noMint)
    && q.withinCap,'Quote expired or price above cap');
}
async function finalChecks(call,m,q,route) {
  const url=new URL(CONFIG.worldMarketsUrl);
  url.searchParams.set('seriesTicker','WXBTC15M');url.searchParams.set('status','active');
  const [data,height,valid,decimals,accounts]=await Promise.all([
    fetchJson(url,{timeoutMs:4500,headers:WORLD_PROXY_HEADERS}),
    solanaRpcCall('getBlockHeight',[{commitment:'confirmed'}]),
    solanaRpcCall('isBlockhashValid',[route.hash,{commitment:'confirmed'}]),
    mintPair(q.input,q.output),parsedAccounts([route.market])
  ]);
  invariant(!marketResult(accounts[0],route.marketProgram,route.layout,m),'Market finalized');
  const matches=(Array.isArray(data)?data:data.markets??data.data??[]).filter(x=>
    (x.ticker||x.marketTicker)===m.ticker && parseWorldCloseMs(x)===m.closeMs);
  const n=matches[0], accts=extractWorldAccounts(n);
  invariant(matches.length===1 && ['active','open'].includes(String(n.status).toLowerCase()) &&
    accts.yesMint===m.yesMint && accts.noMint===m.noMint && accts.settlementMint===q.input &&
    accts.marketLedger===route.market && decimals[1]===q.decimals,'Live market identity unavailable');
  invariant(valid?.value===true && natural(height)&&natural(q.lastHeight)&&height<q.lastHeight,'Blockhash expired or unavailable');
  guardWindow(call,m,q);
}
async function executeWorldTrade(call, observation) {
  if(!CONFIG.worldEnabled||call?.grade!=='A'||!['LONG','SHORT'].includes(call.direction))return {ok:false,reason:'not-eligible'};
  const winId=call.windowId;
  if(worldTradeWindows.has(winId))return {ok:false,reason:'already-traded-window'};
  for(const old of worldTradeWindows)if(old<winId-96)worldTradeWindows.delete(old);
  if(quotingWindows.has(winId))return {ok:false,reason:'quote-in-progress'};
  quotingWindows.add(winId);
  const info={ts:Date.now(),winId,direction:call.direction};
  try {
    const live=CONFIG.worldAutoTrade;
    const {lagGate}=await import('./p5b-score.mjs');
    const o=observation;
    invariant(o && o.windowStart===winId*900000 && CONFIG.worldBetUsd===1 &&
      o.side===(call.direction==='LONG'?'UP':'DOWN') && state.activeWindowCall===call,'missing-5b-signal');
    const gate=lagGate(o);
    invariant(gate.eligible,gate.reasons.join(','));
    const fresh=()=>Date.now()>=o.observedAt && Date.now()-o.quote.quotedAt<=10000 &&
      Date.now()<o.quote.deadline && o.close-Date.now()>=Math.max(5,CONFIG.minRemMins)*60000;
    invariant(fresh(),'stale-5b-signal');
    invariant(o.quote.worstCents<=CONFIG.maxShareCents,'price-above-cap');
    if(gate.reasons.length){
      worldTradeWindows.add(winId);
      return {ok:false,reason:gate.reasons.join(',')};
    }
    if(!live){
      worldTradeWindows.add(winId);
      Object.assign(info,{ticker:o.ticker,worstCents:o.quote.worstCents,impliedCents:o.quote.impliedCents});
      recordWorldTrade({...info,status:'dry-run'});
      return {ok:true,dryRun:true,...info};
    }
    {
      invariant(worldKeypair && policy && !ledgerError,ledgerError||policyError||'Missing signer');
      invariant(!readOrder(winId),'already-traded-window');
      invariant(exposure().available>=Math.round(CONFIG.worldBetUsd*MICRO),'daily-loss-limit');
    }
    if(!currentWorldSnapshot())await refreshWorldMarkets();
    const m=currentWorldSnapshot();
    invariant(m && m.winId===winId,'No fresh World market');
    invariant(m.ticker===o.ticker && o.identity?.cash===m.settlementMint &&
      o.identity.yesMint===m.yesMint && o.identity.noMint===m.noMint &&
      o.identity.ledger===m.marketLedger,'5B market mismatch');
    const wallet=worldKeypair?.pubKeyBase58||'11111111111111111111111111111111';
    info.ticker=m.ticker;
    const q=await fetchDflowOrder({inputMint:m.settlementMint,outputMint:call.direction==='LONG'?m.yesMint:m.noMint,
      amountBaseUnits:Math.round(CONFIG.worldBetUsd*MICRO),userPublicKey:wallet,slippageBps:Math.round(CONFIG.worldSlippagePct*100)});
    Object.assign(info,{impliedCents:q.impliedCents,worstCents:q.worstCents});
    if(!ledgerError)dbGuard(()=>ledger.prepare('INSERT INTO quotes VALUES (?,?,?)').run(winId,Date.now(),
      JSON.stringify({...info,input:q.input,output:q.output,decimals:q.decimals,debit:q.debit,quoted:q.quoted,
        minimum:q.minimum,withinCap:q.withinCap,deadline:q.deadline,dryRun:!live})));
    invariant(q.withinCap && q.worstCents<=70,'price-above-cap');
    invariant(fresh(),'stale-5b-signal');
    worldTradeWindows.add(winId);
    invariant(o.spotterProbability-q.worstCents/100>=.03-1e-12,'edge_below_3pp');
    guardWindow(call,m,q);
    const route=await verifyRoute(q,m,wallet);
    await finalChecks(call,m,q,route);
    invariant(q.debit+route.fee<=exposure().available,'daily-loss-limit');
    guardWindow(call,m,q);
    invariant(fresh(),'stale-5b-signal');
    const {signedBase64,signature}=signSolanaTransaction(q.transaction,worldKeypair);
    const row={...info,...route,wallet,txSig:signature,input:q.input,output:q.output,decimals:q.decimals,
      debit:q.debit,minimum:q.minimum,closeMs:m.closeMs,deadline:q.deadline,lastHeight:q.lastHeight,
      ceiling:solCeiling,reserved:q.debit+route.fee,status:'intent'};
    reserve(row);
    try { guardWindow(call,m,q); }
    catch(e){ transition(row,{status:'expired',day:today(Date.now()),reserved:0,error:errMsg(e)}); throw e; }
    const submitted=transition(row,{status:'submitted'});
    invariant(submitted,'Intent changed');
    try { guardWindow(call,m,q); }
    catch(e){ transition(submitted,{status:'expired',day:today(Date.now()),reserved:0,error:errMsg(e)}); throw e; }
    try {
      const returned=await sendSolanaTransaction(signedBase64);
      invariant(returned===signature,'RPC signature mismatch');
    } catch(e) {
      const uncertain=transition(submitted,{status:'unresolved',error:errMsg(e)});
      if(uncertain)await reconcileOne(uncertain);
    }
    return {ok:true,txSig:signature,status:readOrder(winId).status};
  } catch(e) {
    const reason=errMsg(e);
    recordWorldTrade({...info,status:'blocked',error:reason});
    console.warn('[world] '+reason);
    if(reason==='daily-loss-limit' && worldStats.dailyBreakerTrippedDay!==today(Date.now())){
      worldStats.dailyBreakerTrippedDay=today(Date.now());
      void notifyPhone({title:'World risk limit',body:'Insufficient daily allowance after reservations and fees.',tags:'warning'});
    }
    return {ok:false,reason};
  } finally { quotingWindows.delete(winId); }
}

// Use transaction-local owner + account + mint deltas, never portfolio totals.
function receiptDelta(tx,row,side) {
  const i=tx.keys.indexOf(row[side]), cash=side==='source';
  invariant(i>=0,'Token account missing');
  function amount(balances) {
    const entries=balances?.filter(b=>b.accountIndex===i), b=entries?.[0];
    invariant(entries?.length===1 && b.owner===row.wallet && b.mint===(cash?row.input:row.output)
      && b.uiTokenAmount.decimals===(cash?6:row.decimals),'Unverified token receipt');
    return units(b.uiTokenAmount.amount,'receipt',true);
  }
  return amount(tx.meta.postTokenBalances)-amount(tx.meta.preTokenBalances);
}
async function receipt(sig) {
  const tx=await solanaRpcCall('getTransaction',[sig,{encoding:'json',commitment:'finalized',maxSupportedTransactionVersion:0}]);
  invariant(tx?.transaction?.signatures?.[0]===sig && tx.meta && natural(tx.slot),'Receipt unavailable');
  const msg=tx.transaction.message, extra=tx.meta.loadedAddresses;
  const keys=[...msg.accountKeys,...(extra?.writable||[]),...(extra?.readonly||[])];
  return {keys,meta:tx.meta,slot:tx.slot,programs:msg.instructions.map(ix=>keys[ix.programIdIndex]),
    includesRoute:(id,...required)=>msg.instructions.some(ix=>keys[ix.programIdIndex]===id &&
      required.every(key=>ix.accounts?.some(i=>keys[i]===key)))};
}
function payerCost(tx,row) {
  const pre=tx.meta.preBalances[0],post=tx.meta.postBalances[0];
  invariant(tx.keys[0]===row.wallet && natural(pre)&&natural(post)&&natural(tx.meta.fee)
    && pre-post>=tx.meta.fee && pre-post<=row.maxLamports,'Unexpected payer cost');
  return feeMicros(pre-post,row.ceiling);
}
function syncFill(row) {
  if(row?.status!=='confirmed')return;
  const fields={worldTraded:true,worldTxSig:row.txSig,worldImpliedCents:row.impliedCents,
    worldBetUsd:row.spent/MICRO,worldShares:Number(row.shares)/10**row.decimals};
  if(row.day)fields.worldPnlUsd=(row.payout-row.spent-row.actualFee)/MICRO;
  for(const call of [state.activeWindowCall,...state.pendingSettles.map(j=>j.call),...state.windowHistory]){
    if(call && (call.windowId??call.winId)===row.winId && (call.direction??(call.call==='UP'?'LONG':'SHORT'))===row.direction)
      Object.assign(call,fields);
  }
  markDirty();
}
function confirmFill(row,spent,shares,fee,sig,slot) {
  invariant(spent>0n && spent<=BigInt(row.debit) && shares>=BigInt(row.minimum),'Fill outside verified amounts');
  const price=Number((spent*1000000n*10n**BigInt(row.decimals)+shares*1000000n-1n)/(shares*1000000n))/10000;
  const filled=transition(row,{status:'confirmed',fillSig:sig,fillSlot:slot,spent:Number(spent),shares:String(shares),
    actualFee:fee,reserved:Number(spent)+fee+feeMicros(row.claimLamports??0,row.ceiling),impliedCents:price,error:null});
  if(!filled)return;
  syncFill(filled);
  void notifyPhone({title:'FILLED '+(row.direction==='LONG'?'UP':'DOWN')+' @ '+price+'¢',
    body:row.ticker+' · '+sig,priority:'high',tags:'zap'});
  void fetchWorldWalletBalances({force:true});
}
// Only accept secondary transfers linked to the pinned program and market.
// Ambiguous, partial and uncorrelated transfers leave the reservation intact.
async function followPosition(row,opening,fee) {
  const payout=row.status==='confirmed';
  const account=payout?row.destination:row.order;
  if(!account || (payout && Date.now()<row.closeMs))return;
  if(payout && row.layout?.result!=null){
    const [ledgerAccount]=await parsedAccounts([row.market]);
    const winner=marketResult(ledgerAccount,row.marketProgram,row.layout,row);
    if(winner && winner!==row.direction){
      const done=transition(row,{day:today(Date.now()),payout:0,loss:row.spent+row.actualFee,
        reserved:0,settlementProof:'finalized-market-account'});
      syncFill(done);
      return;
    }
  }
  const history=[];
  let before;
  for(let page=0;page<5;page++){
    const batch=await solanaRpcCall('getSignaturesForAddress',[account,{before,until:payout?row.fillSig:row.txSig,limit:100,commitment:'finalized'}]);
    history.push(...batch);
    if(batch.length<100 || batch.at(-1).slot<(payout?row.fillSlot:opening.slot))break;
    before=batch.at(-1).signature;
    invariant(page<4,'Position history exceeds audit limit');
  }
  for(const item of history.slice().reverse()){
    if(item.err || item.signature===row.txSig || item.signature===row.fillSig ||
       item.slot<(payout?row.fillSlot:opening.slot))continue;
    if(payout && !(item.blockTime*1000>=row.closeMs))continue;
    const tx=await receipt(item.signature);
    if(tx.meta.err!==null || !tx.keys.includes(row.market) || !tx.keys.includes(row.destination)
       || !tx.includesRoute(row.program,row.market,row.destination,account,...(payout?[row.source]:[])))continue;
    const shares=receiptDelta(tx,row,'destination');
    if(payout){
      if(shares!==-BigInt(row.shares) || !tx.keys.includes(row.source))continue;
      const credit=receiptDelta(tx,row,'source');
      invariant(credit>=0n && credit<=BigInt(Number.MAX_SAFE_INTEGER),'Bad payout');
      const extra=tx.keys[0]===row.wallet?payerCost(tx,{...row,maxLamports:row.claimLamports??0}):0;
      const total=row.actualFee+extra;
      const done=transition(row,{day:today(Date.now()),payout:Number(credit),payoutSig:item.signature,
        actualFee:total,loss:Math.max(0,row.spent+total-Number(credit)),reserved:0});
      syncFill(done);
      return;
    }
    if(shares<=0n)continue;
    const refund=tx.keys.includes(row.source)?receiptDelta(tx,row,'source'):0n;
    invariant(refund>=0n && tx.keys[0]!==row.wallet,'Unexpected follow-up debit');
    confirmFill(row,BigInt(row.debit)-refund,shares,fee,item.signature,tx.slot);
    return;
  }
}
async function reconcileOne(row) {
  if(row.day || row.legacy)return;
  if(row.status==='confirmed')return followPosition(row);
  // The signature is deterministic and stored before broadcast. No automatic resend.
  if(row.status==='intent'){
    // The send path must commit submitted first. A stranded intent was never sent.
    if(Date.now()>=row.deadline)transition(row,{status:'expired',day:today(Date.now()),reserved:0,error:'Never broadcast'});
    return;
  }
  const statuses=await solanaRpcCall('getSignatureStatuses',[[row.txSig],{searchTransactionHistory:true}]);
  const s=statuses?.value?.[0];
  if(s?.confirmationStatus!=='finalized'){
    if(s===null){
      const height=await solanaRpcCall('getBlockHeight',[{commitment:'finalized'}]);
      if(natural(height)&&height>row.lastHeight && row.status!=='expired'){
        // Absence from RPC history is not proof of non-execution.
        transition(row,{status:'expired',error:'No final receipt. Risk still held.'});
        return;
      }
    }
    if(Date.now()-row.ts>30000 && !['unresolved','expired'].includes(row.status))
      transition(row,{status:'unresolved',error:'Awaiting finality'});
    return;
  }
  const tx=await receipt(row.txSig), fee=payerCost(tx,row);
  invariant(s.slot===tx.slot && !!s.err===!!tx.meta.err,'Receipt mismatch');
  if(s.err){
    transition(row,{status:'failed',loss:fee,reserved:0,day:today(Date.now()),error:'Finalized transaction failure'});
    return;
  }
  invariant(s.err===null&&tx.meta.err===null&&tx.programs.includes(row.program),'Unexpected receipt');
  const spent=-receiptDelta(tx,row,'source');
  if(row.order){
    invariant(tx.keys.includes(row.order)&&spent===BigInt(row.debit),'Escrow debit mismatch');
    if(tx.meta.postTokenBalances?.some(b=>tx.keys[b.accountIndex]===row.destination)){
      const shares=receiptDelta(tx,row,'destination');
      if(shares>0n)return confirmFill(row,spent,shares,fee,row.txSig,tx.slot);
    }
    const pending=row.status==='unresolved'?row:transition(row,{status:'unresolved',error:'Escrow confirmed. Awaiting outcome tokens.'});
    if(pending)await followPosition(pending,tx,fee);
    return;
  }
  confirmFill(row,spent,receiptDelta(tx,row,'destination'),fee,row.txSig,tx.slot);
}
let reconciling=false;
async function reconcileLedger(){
  if(reconciling||ledgerError||shuttingDown)return;
  reconciling=true;
  try {
    const rows=dbGuard(()=>ledger.prepare('SELECT details FROM orders WHERE reserved>0 ORDER BY win DESC').all());
    for(const item of rows){
      const row=JSON.parse(item.details);
      try { await reconcileOne(row); }
      catch(e) {
        if(ledgerError)break;
        if(!['unresolved','confirmed','expired'].includes(row.status))
          transition(row,{status:'unresolved',error:errMsg(e)});
        logThrottled('receipt-'+row.winId,60000,'[world] '+errMsg(e));
      }
    }
  } finally {reconciling=false}
}

// -----------------------------------------------------------------------------
// PRICE TO BEAT (per window, never downgraded, never borrowed from another window)
//  KALSHI floor_strike for THIS window's close_time  >  USD-AVG (60s composite
//  average before the open, like CF BRTI)  >  BAR-AVG (OHLC/4 of that 1m bar)  >  OPEN
// -----------------------------------------------------------------------------
function pushUsdSample(nowMs, p) {
  const s = state.usdSamples;
  if (s.length && nowMs - s[s.length - 1].t < 900) return;
  s.push({ t: nowMs, p });
  let drop = 0;
  while (drop < s.length && nowMs - s[drop].t > USD_SAMPLE_KEEP_MS) drop++;
  if (drop) s.splice(0, drop);
}
function avgUsdSamples(fromMs, toMs, minN = 20) {
  let sum = 0, n = 0;
  for (const x of state.usdSamples) if (x.t >= fromMs && x.t < toMs) { sum += x.p; n++; }
  return n >= minN ? { avg: sum / n, n } : null;
}
function setPtb(v, source, rank) {
  if (!(v > 0)) return;
  state.priceToBeat = +v.toFixed(2); state.ptbSource = source; state.ptbRank = rank; state.ptbWindowId = state.currentWindowId;
}
function resolvePtb() {
  const winId = state.currentWindowId;
  if (state.ptbWindowId !== winId) { state.priceToBeat = 0; state.ptbSource = ''; state.ptbRank = -1; state.ptbWindowId = winId; }
  const k = kalshiByWin.get(winId);
  if (k && k.strike > 0) { if (state.ptbRank < 3 || state.priceToBeat !== k.strike) setPtb(k.strike, 'KALSHI', 3); return; }
  if (state.ptbRank >= 2) return;
  const startMs = winId * 900000;
  const ua = avgUsdSamples(startMs - 60000, startMs);
  if (ua) { setPtb(ua.avg, 'USD-AVG', 2); return; }
  if (state.ptbRank >= 1) return;
  const bar = state.bars1m.find(b => b.time === startMs / 1000 - 60);
  if (bar) { setPtb((bar.open + bar.high + bar.low + bar.close) / 4, 'BAR-AVG', 1); return; }
  if (state.ptbRank >= 0) return;
  const ob = state.bars1m.find(b => b.time === startMs / 1000);
  if (ob) setPtb(ob.open, 'OPEN', 0);
}

// -----------------------------------------------------------------------------
// DEEP-TRAIN: history collection + worker_threads (never blocks the event loop)
// -----------------------------------------------------------------------------
const historyCache = new Map();   // time -> bar
const parseBinanceKlines = (raw) => (Array.isArray(raw) ? raw : []).map(k => {
  const bar = { time: Math.floor(Number(k[0]) / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] };
  const tb = parseFloat(k[9]);
  if (Number.isFinite(tb)) bar.takerBuyVol = tb;
  return bar;
});
const HISTORY_FETCHERS = {
  'binance-vision': async (endMs) => parseBinanceKlines(await fetchJson(`${CONFIG.binanceVisionBase}/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=1000&endTime=${endMs}`, { timeoutMs: 10000 })),
  binance: async (endMs) => parseBinanceKlines(await fetchJson(`${CONFIG.binanceBase}/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=1000&endTime=${endMs}`, { timeoutMs: 10000 })),
  coinbase: async (endMs) => {
    const endSec = Math.floor(endMs / 1000);
    const iso = (s) => new Date(s * 1000).toISOString();
    return parseCbCandles(await fetchJson(`${CONFIG.coinbaseRest}/products/BTC-USD/candles?granularity=60&start=${iso(endSec - 299 * 60)}&end=${iso(endSec)}`, { timeoutMs: 10000 }))
      .sort((a, b) => a.time - b.time);
  },
};
async function fetchHistoryChunk(endMs, disabled, errors) {
  for (const name of CONFIG.historySources) {
    const fn = HISTORY_FETCHERS[name];
    if (!fn || disabled.has(name)) continue;
    try {
      const batch = (await fn(endMs)).filter(b => Number.isFinite(b.time) && Number.isFinite(b.close) && b.close > 0);
      if (batch.length) return { source: name, batch };
    } catch (e) {
      disabled.add(name);
      errors.push(`${name}: ${errMsg(e).slice(0, 80)}`);
    }
  }
  return null;
}
async function collectHistory(target) {
  const nowMs = Date.now();
  const openMinute = Math.floor(nowMs / 60000) * 60;          // exclude the forming bar
  const minTime = openMinute - (target + 120) * 60;
  for (const t of historyCache.keys()) if (t < minTime || t >= openMinute) historyCache.delete(t);
  let newest = 0, earliest = Infinity;
  for (const t of historyCache.keys()) { if (t > newest) newest = t; if (t < earliest) earliest = t; }
  const disabled = new Set(), sources = new Set(), errors = [];
  const MAX_REQ = 220;
  let req = 0;
  const add = (batch) => { let n = 0; for (const b of batch) if (b.time < openMinute && b.time >= minTime) { if (!historyCache.has(b.time)) n++; historyCache.set(b.time, b); } return n; };
  // Phase 1: now -> newest cached bar
  let end = nowMs;
  while (req < MAX_REQ && !shuttingDown) {
    req++;
    const r = await fetchHistoryChunk(end, disabled, errors);
    if (!r) break;
    sources.add(r.source);
    const added = add(r.batch);
    const oldest = r.batch[0].time;
    if (oldest < earliest) earliest = oldest;
    if ((newest && oldest <= newest) || oldest <= minTime || (added === 0 && oldest * 1000 >= end)) break;
    end = oldest * 1000 - 1;
    await sleep(r.source === 'coinbase' ? 150 : 80);
  }
  // Phase 2: backfill older bars
  while (req < MAX_REQ && historyCache.size < target && earliest !== Infinity && earliest > minTime && !shuttingDown) {
    req++;
    const r = await fetchHistoryChunk(earliest * 1000 - 1, disabled, errors);
    if (!r) break;
    sources.add(r.source);
    const added = add(r.batch);
    const oldest = r.batch[0].time;
    if (oldest >= earliest && added === 0) break;
    earliest = Math.min(earliest, oldest);
    await sleep(r.source === 'coinbase' ? 150 : 80);
  }
  const bars = Array.from(historyCache.values()).sort((a, b) => a.time - b.time).slice(-target);
  return { bars, sources: Array.from(sources), errors, requests: req };
}

const WORKER_SRC = `
const { parentPort, workerData } = require('node:worker_threads');
const q = require(workerData.corePath);
try {
  const res = q.runWalkForwardTrainOnBars(workerData.bars, workerData.entryTiming, (stage, pct) => parentPort.postMessage({ type: 'progress', stage, pct }));
  parentPort.postMessage({ type: 'done', result: res });
} catch (e) {
  parentPort.postMessage({ type: 'error', message: String((e && e.stack) || e) });
}`;
function runTrainInWorker(bars, entryTiming) {
  return new Promise((resolve) => {
    let done = false, worker = null;
    const finish = (val) => { if (done) return; done = true; clearTimeout(guard); if (worker) worker.terminate().catch(() => {}); resolve(val); };
    const guard = setTimeout(() => finish({ ok: false, error: 'training timed out' }), CONFIG.trainTimeoutMs);
    try {
      worker = new Worker(WORKER_SRC, {
        eval: true,
        workerData: { corePath: QUANT_CORE_PATH, bars, entryTiming },
        resourceLimits: { maxOldGenerationSizeMb: CONFIG.trainHeapMb },
      });
    } catch (e) { finish({ ok: false, error: `worker start failed: ${errMsg(e)}` }); return; }
    worker.on('message', (m) => {
      if (!m) return;
      if (m.type === 'progress') { state.trainStage = `${m.stage} ${Math.round(m.pct || 0)}%`; }
      else if (m.type === 'done') finish({ ok: true, result: m.result || null });
      else if (m.type === 'error') finish({ ok: false, error: String(m.message).split('\n')[0] });
    });
    worker.on('error', (e) => finish({ ok: false, error: errMsg(e) }));
    worker.on('exit', (code) => finish({ ok: false, error: `worker exited (${code})` }));
  });
}
function validTrainResult(res) {
  if (!res || !isNumArr(res.weights, 15)) return false;
  const nc = Array.isArray(res.contWeights) ? res.contWeights.length : 0;
  return nc > 0 && isNumArr(res.contWeights, nc) && isNumArr(res.featMean, nc) && isNumArr(res.featStd, nc)
    && Number.isFinite(res.bias) && Number.isFinite(res.plattA) && Number.isFinite(res.plattB);
}
// Mirrors index.html trainOn2026Data() result application.
function applyTrainResult(res, nBars, sources) {
  state.weights = res.weights.slice();
  state.anchorWeights = res.weights.slice();
  state.contWeights = res.contWeights.slice();
  state.anchorContWeights = res.contWeights.slice();
  state.featMean = res.featMean.slice();
  state.featStd = res.featStd.slice();
  state.bias = res.bias;
  state.anchorBias = res.bias;
  state.plattA = res.plattA;
  state.plattB = res.plattB;
  state.plattChop = res.plattChop || null;
  state.plattCheap = res.plattCheap || null;
  state.execCheap = res.execCheap || null;
  state.gbdt = res.gbdt || null;
  state.blendAlpha = res.blendAlpha || 0;
  state.calConfig = res.calConfig || null;
  state.brierScore = Number.isFinite(res.brierScore) ? res.brierScore : null;
  state.valBrierScore = Number.isFinite(res.valBrierScore) ? res.valBrierScore : null;
  state.irlsBrier = Number.isFinite(res.irlsOnlyBrier) ? res.irlsOnlyBrier : null;
  state.gbdtBrier = Number.isFinite(res.gbdtOnlyBrier) ? res.gbdtOnlyBrier : null;
  state.featureImportance = Array.isArray(res.featureImportance) ? res.featureImportance : null;
  state.cvReport = res.cvReport || null;
  state.calibration = res.calibration || null;
  state.skillVsBaseline = finiteOr(res.skillVsBaseline, 0);
  if (res.learnStats && typeof res.learnStats === 'object') state.learnStats = { ...res.learnStats };
  state.baseWinPct = finiteOr(res.baseWinPct, 0);
  state.oosWinPct = finiteOr(res.oosWinPct, 0);
  state.oosEv = finiteOr(res.oosEv, 0);
  state.oosBreakEven = finiteOr(res.oosBreakEven, 0);
  state.modelTrained = true;
  state.trainedTiming = state.entryTiming;
  state.lastTrainMs = Date.now();
  state.trainBarsUsed = nBars;
  state.trainSource = sources.join('/');
  state.lastTrainError = '';
  state.trainRetryAt = 0;
}

let trainPromise = null;
let trainFailStreak = 0;
function runDeepTrain(reason = 'auto') {
  if (trainPromise) return trainPromise;
  trainPromise = (async () => {
    const t0 = Date.now();
    let out;
    try {
      state.trainStage = 'collecting history';
      const { bars, sources, errors, requests } = await collectHistory(CONFIG.trainBars);
      if (bars.length < MIN_TRAIN_BARS) {
        out = { ok: false, error: `only ${bars.length.toLocaleString()} 1m bars (need ${MIN_TRAIN_BARS.toLocaleString()})${errors.length ? ': ' + errors.join('; ') : ''}` };
      } else {
        state.trainStage = `training on ${bars.length} bars`;
        const wf = await runTrainInWorker(bars, state.entryTiming);
        if (!wf.ok) out = { ok: false, error: wf.error };
        else if (!validTrainResult(wf.result)) out = { ok: false, error: 'not enough clean walk-forward windows' };
        else {
          applyTrainResult(wf.result, bars.length, sources);
          learnFromJournal('deep-train');
          saveNow();
          out = { ok: true, bars: bars.length, sources, requests, secs: Math.round((Date.now() - t0) / 1000) };
        }
      }
    } catch (e) {
      out = { ok: false, error: errMsg(e) };
    }
    state.trainStage = '';
    if (out.ok) {
      trainFailStreak = 0;
      console.log(`[train:${reason}] ${out.bars} bars (${out.sources.join('/')}) in ${out.secs}s · OOS ${state.oosWinPct.toFixed(1)}% BE ${(state.oosBreakEven * 100).toFixed(1)}% EV ${(state.oosEv * 100).toFixed(1)}c skill ${state.skillVsBaseline.toFixed(1)}%`);
    } else {
      trainFailStreak++;
      state.lastTrainError = out.error.slice(0, 200);
      state.trainRetryAt = Date.now() + Math.min(6 * 3600000, 30 * 60000 * trainFailStreak);
      console.error(`[train:${reason}] failed: ${out.error}`);
    }
    return out;
  })().finally(() => { trainPromise = null; });
  return trainPromise;
}
function maybeTrain() {
  if (trainPromise || shuttingDown) return;
  const now = Date.now();
  if (state.trainRetryAt && now < state.trainRetryAt) return;
  // Gate thresholds are fitted per entry profile; never trade a model fitted for another profile.
  if (state.modelTrained && state.trainedTiming !== state.entryTiming) {
    console.log(`[train] model fitted for ${state.trainedTiming || 'unknown'} timing, now ${state.entryTiming}: retraining`);
    state.modelTrained = false;
  }
  if (!state.modelTrained) runDeepTrain(Date.now() - bootMs < 600000 ? 'startup' : 'retry');
  else if (now - state.lastTrainMs > CONFIG.trainEveryMs) runDeepTrain('scheduled');
}

// -----------------------------------------------------------------------------
// SIGNAL (mirrors index.html analyzeMarket + computeGradeForSignal)
// -----------------------------------------------------------------------------
function computeGradeForSignal({ feat, remMins, ptb, direction, modelUpProb, dominantHits, netMargin, dominantScore, isStale = false }) {
  const upWinRate = (state.learnStats.upTotal || 0) >= 15 ? (state.learnStats.upWins / state.learnStats.upTotal) : 0.55;
  const dnWinRate = (state.learnStats.dnTotal || 0) >= 15 ? (state.learnStats.dnWins / state.learnStats.dnTotal) : 0.55;
  const sideAllowed = state.sideMode === 'both' ? true
                    : state.sideMode === 'short' ? (direction === 'SHORT')
                    : (direction === 'LONG' ? upWinRate >= 0.52 : dnWinRate >= 0.52);
  const cfg = (state.calConfig && (direction === 'LONG' ? state.calConfig.up : state.calConfig.dn)) || { p: 0.54, margin: 1, ema: 'any', ptbZ: 0.35 };
  const prof = state.entryTiming || 'turbo';
  const rAdj = regimeGateAdjust(state.calConfig, feat, direction);
  const lossDz = regimeLossDz(state.regimeLossAdj, feat.regime, direction, Date.now());
  const baseZ = Math.max(0.02, (cfg.ptbZ || (prof === 'turbo' ? 0.14 : 0.35)) + rAdj.dz + lossDz);
  const dynPtbZ = baseZ + gateDynamicZ(prof, feat.timeProgress);
  const ptbDirOk = direction === 'LONG' ? (feat.ptbZ >= dynPtbZ && feat.cur.close > ptb) : (feat.ptbZ <= -dynPtbZ && feat.cur.close < ptb);
  const emaOk = cfg.ema === 'any' ? true
              : cfg.ema === 'trend' ? (direction === 'LONG' ? feat.cur.close > feat.e50 : feat.cur.close < feat.e50)
              : (direction === 'LONG' ? feat.cur.close < feat.e50 : feat.cur.close > feat.e50);
  const macroAligned = emaOk && ptbDirOk;
  const gate0 = computeRegimeGate(feat, direction, prof);
  const gate = (rAdj.blocked && gate0.armed) ? { armed: false, reason: rAdj.reason, regime: gate0.regime } : gate0;
  const probAdj = (prof === 'turbo' || prof === 'hyper') ? -3 : prof === 'aggro' ? 0 : prof === 'early' ? 1 : 3;
  const probConviction = Math.abs(modelUpProb - 50);
  const minProbConv = gateProbConvictionFloor(prof, feat.timeProgress, rAdj.dp) * 100;
  const minDomHits = (prof === 'turbo' || prof === 'hyper') ? 4 : (remMins <= 6 ? 6 : 5) + (prof === 'late' ? 1 : 0);
  const minNetM = 1;
  let grade = 'C';
  if (!isStale && dominantHits >= minDomHits && netMargin >= minNetM && probConviction >= minProbConv && feat.reversals < 6 && macroAligned && sideAllowed && gate.armed) grade = 'A';
  else if (!isStale && dominantHits >= 5 && netMargin >= 1 && (probConviction >= 5 || dominantScore >= 2.0)) grade = 'B';
  return { grade, macroAligned, gateArmed: gate.armed, blockReason: gate.reason, regime: gate.regime, zReq: dynPtbZ };
}

function analyzeMarket(nowMs, shadowStrike) {
  const c = state.bars1m;
  if (c.length < MIN_LIVE_BARS) return null;
  const last = c[c.length - 1];
  const bookFresh = state.bookMs && nowMs - state.bookMs < 120000;
  const bids = bookFresh ? state.bids : [], asks = bookFresh ? state.asks : [];
  const totalBid = bids.reduce((s, b) => s + b.qty, 0);
  const totalAsk = asks.reduce((s, a) => s + a.qty, 0);
  const obRatio = (totalBid + totalAsk) > 0 ? totalBid / (totalBid + totalAsk) : 0.5;
  const ptb = shadowStrike ?? (state.priceToBeat || last.close);
  const remMins = Math.max(0.35, (900 - (Math.floor(nowMs / 1000) % 900)) / 60);

  const wsCvd = computeWsCvd(nowMs);
  let cvdRawOverride = null, cvdDivOverride = null;
  if (wsCvd.n >= 25 && wsCvd.spanMs >= 60000) {
    const coveredSec = clamp(wsCvd.spanMs / 1000, 240, 720);
    cvdRawOverride = wsCvd.cvd12m * (720 / coveredSec);
  }
  if (wsCvd.n >= 25 && wsCvd.spanMs >= 300000) cvdDivOverride = { d1m: wsCvd.cvd1m, d5m: wsCvd.cvd5m, d15m: wsCvd.cvd15m };

  const feat = computeSharedFeatures(c, c.length - 1, ptb, remMins, obRatio, cvdRawOverride, null, null, null, null, cvdDivOverride);
  if (!feat) return null;
  const boosts = regimeVoteBoost(feat.regime);
  let signedNet = 0, absWeightSum = 0, bullHits = 0, bearHits = 0;
  feat.confluences.forEach((x, idx) => {
    const w = (state.weights[idx] ?? 1.0) * (boosts[idx] ?? 1);
    if (x.vote === 1) bullHits++;
    else if (x.vote === -1) bearHits++;
    signedNet += x.vote * Math.max(0.20, Math.abs(w));
    absWeightSum += Math.max(0.20, Math.abs(w));
  });
  const normNet = signedNet * (feat.confluences.length / Math.max(1, absWeightSum));
  const { prob } = scoreFeaturesProb(feat.votes, feat.contFeatures, state, feat.regime);
  const modelUpProb = clamp(Math.round(prob * 100), 6, 94);
  const direction = modelUpProb >= 50 ? 'LONG' : 'SHORT';
  const dominantScore = Math.abs(normNet);
  const dominantHits = Math.max(bullHits, bearHits);
  const netMargin = dominantHits - Math.min(bullHits, bearHits);
  const trendBias = feat.e9 >= feat.e21 ? 'LONG' : 'SHORT';
  const g = computeGradeForSignal({ feat, remMins, ptb, direction, modelUpProb, dominantHits, netMargin, dominantScore, isStale: state.isStale });
  return {
    last, feat, ptb, remMins, obRatio, wsCvd, direction, modelUpProb, dominantHits, netMargin, dominantScore,
    biasAligned: direction === trendBias, confluences: feat.confluences, atr1m: feat.atr1m, cvdNorm: feat.cvdNorm,
    ...g,
  };
}

function holdRequirement() { return state.entryTiming === 'turbo' ? 8 : state.entryTiming === 'hyper' ? 12 : 20; }
function modelReady() { return state.modelTrained || !CONFIG.requireTrained; }

function evaluateSignal(nowMs, nowSec) {
  const alreadyArmed = state.activeWindowCall && state.activeWindowCall.windowId === state.currentWindowId;
  if (!modelReady() && !alreadyArmed) {
    state.pendingSignalHold = null;
    state.lastPred = { blockReason: state.trainStage ? `Model training (${state.trainStage})` : 'Model not trained yet' };
    return;
  }
  if (!state.priceToBeat) { state.lastPred = { blockReason: 'Waiting for PTB' }; return; }
  const a = analyzeMarket(nowMs);
  if (!a) { state.lastPred = { blockReason: `Waiting for 1m bars (${state.bars1m.length}/${MIN_LIVE_BARS})` }; return; }
  state.lastPred = { grade: a.grade, gateArmed: a.gateArmed, blockReason: a.blockReason, regime: a.regime, direction: a.direction, modelUpProb: a.modelUpProb, ptbZ: a.feat.ptbZ, remMins: a.remMins, close: a.last.close };

  if (!alreadyArmed) {
    const tooLate = a.remMins < CONFIG.minRemMins;
    const liveShare = entryShareQuote(a.direction, state.currentWindowId, a.feat.ptbZ, nowMs);
    const tooExpensive = liveShare.cents > CONFIG.maxShareCents;
    if (tooLate) {
      state.lastPred = { ...state.lastPred, gateArmed: false, blockReason: `Late window (<${CONFIG.minRemMins}m left)` };
    } else if (tooExpensive) {
      state.lastPred = { ...state.lastPred, gateArmed: false, blockReason: `Share >${CONFIG.maxShareCents}¢ (${liveShare.cents}¢)` };
    }
    const qualifiesForLog = state.minGrade === 'A' ? a.grade === 'A' : (state.minGrade === 'B' ? a.grade !== 'C' : true);
    const gateOk = a.gateArmed !== false && !tooLate && !tooExpensive;
    if (qualifiesForLog && gateOk && (!state.biasAlignment || a.biasAligned)) {
      if (!state.pendingSignalHold || state.pendingSignalHold.windowId !== state.currentWindowId || state.pendingSignalHold.direction !== a.direction) {
        state.pendingSignalHold = { windowId: state.currentWindowId, direction: a.direction, firstSeenMs: nowMs };
      }
      const holdReq = holdRequirement();
      const holdSecs = Math.floor((nowMs - state.pendingSignalHold.firstSeenMs) / 1000);
      if (holdSecs >= holdReq) armCall(a, nowMs, nowSec);
    } else {
      state.pendingSignalHold = null;
    }
  }

  const acx = state.activeWindowCall;
  if (acx && acx.windowId === state.currentWindowId) {
    if (acx.direction === 'LONG') {
      acx.mfeUsd = Math.max(acx.mfeUsd || 0, a.last.high - acx.entryPrice);
      acx.maeUsd = Math.max(acx.maeUsd || 0, acx.entryPrice - a.last.low);
    } else {
      acx.mfeUsd = Math.max(acx.mfeUsd || 0, acx.entryPrice - a.last.low);
      acx.maeUsd = Math.max(acx.maeUsd || 0, a.last.high - acx.entryPrice);
    }
  }
}

// Share price (¢) of the CALLED side at arm: Kalshi ask when the book is
// fresh and tight (<= 12¢ spread, like the page's chip), else the Kalshi mid,
// else the page's model-implied estimate normCDF(PTB-Z * 0.92).
function entryShareQuote(direction, winId, ptbZ, nowMs) {
  const k = kalshiByWin.get(winId);
  const fresh = k && k.updatedMs && nowMs - k.updatedMs < 15000;
  if (fresh) {
    const ask = direction === 'LONG' ? k.yesAsk : k.noAsk;
    const bid = direction === 'LONG' ? k.yesBid : k.noBid;
    if (ask > 0 && bid > 0 && ask - bid <= 0.12) return { cents: clamp(Math.round(ask * 100), 1, 99), src: 'KALSHI' };
    if (ask > 0 && bid > 0) return { cents: clamp(Math.round(((ask + bid) / 2) * 100), 1, 99), src: 'KALSHI-MID' };
    if (ask > 0) return { cents: clamp(Math.round(ask * 100), 1, 99), src: 'KALSHI' };
  }
  const w = worldByWin.get(winId);
  const wFresh = w && w.updatedMs && nowMs - w.updatedMs < 45000;
  if (wFresh) {
    const ask = direction === 'LONG' ? w.yesAsk : w.noAsk;
    const bid = direction === 'LONG' ? w.yesBid : w.noBid;
    if (ask > 0 && bid > 0 && ask - bid <= 0.12) return { cents: clamp(Math.round(ask * 100), 1, 99), src: 'WORLD' };
    if (ask > 0 && bid > 0) return { cents: clamp(Math.round(((ask + bid) / 2) * 100), 1, 99), src: 'WORLD-MID' };
    if (ask > 0) return { cents: clamp(Math.round(ask * 100), 1, 99), src: 'WORLD' };
  }
  const upEst = clamp(Math.round(normCDF((Number.isFinite(ptbZ) ? ptbZ : 0) * 0.92) * 100), 5, 95);
  return { cents: direction === 'LONG' ? upEst : 100 - upEst, src: 'EST' };
}
function shareSrcLabel(src) { return src === 'KALSHI' ? 'Kalshi ask' : src === 'KALSHI-MID' ? 'Kalshi mid' : src === 'WORLD' ? 'World ask' : src === 'WORLD-MID' ? 'World mid' : 'est.'; }

function armCall(a, nowMs, nowSec) {
  const k = kalshiByWin.get(state.currentWindowId);
  const share = entryShareQuote(a.direction, state.currentWindowId, a.feat.ptbZ, nowMs);
  const armTimeStr = fmtNZ(nowMs, true);
  state.activeWindowCall = {
    windowId: state.currentWindowId, maxShareCents: CONFIG.maxShareCents,
    armMs: nowMs,
    armTimeStr,
    entryShareCents: share.cents,
    entryShareSrc: share.src,
    votes: a.confluences.map(x => x.vote),
    direction: a.direction,
    grade: a.grade,
    ptb: state.priceToBeat,
    ptbSource: state.ptbSource,
    kalshiTicker: k?.ticker || '',
    entryPrice: a.last.close,
    atrAtArm: Math.max(1, a.atr1m),
    regime: a.regime || 'CHOP',
    profile: state.entryTiming || 'hyper',
    cvdAlign: Math.sign(a.cvdNorm) === (a.direction === 'LONG' ? 1 : -1) ? 'ALIGNED' : (Math.abs(a.cvdNorm) < 0.15 ? 'NEUTRAL' : 'AGAINST'),
    distPtbAtr: Math.abs(a.last.close - state.priceToBeat) / Math.max(1, a.atr1m),
    prob: a.modelUpProb,
    mfeUsd: 0,
    maeUsd: 0,
    snap: {
      direction: a.direction, ptb: state.priceToBeat, entryPrice: a.last.close,
      armTime: Math.floor(nowMs / 1000), prob: a.modelUpProb,
      ptbZ: a.feat.ptbZ, zReq: Number.isFinite(a.zReq) ? a.zReq : null, regime: a.regime || 'CHOP',
      tapeMR: a.feat.tapeMR, freshness: a.feat.freshness, cvdNorm: a.feat.cvdNorm, cvdDiv: a.feat.cvdDiv,
      remMins: a.remMins, votes: a.confluences.map(x => x.vote),
      contFeatures: Array.isArray(a.feat.contFeatures) ? a.feat.contFeatures.slice() : null,
      er15: Number.isFinite(a.feat.er15) ? a.feat.er15 : null,
      chaseStretch: Number.isFinite(a.feat.chaseStretch) ? a.feat.chaseStretch : null,
      entryShareCents: share.cents
    }
  };
  markDirty();
  const remM = Math.max(0, Math.round(((state.currentWindowId + 1) * 900 - nowSec) / 60));
  const isLong = a.direction === 'LONG';
  const sideLabel = isLong ? 'UP (LONG)' : 'DOWN (SHORT)';
  const modelSideP = isLong ? a.modelUpProb : (100 - a.modelUpProb);
  void notifyPhone({
    title: `${isLong ? 'UP' : 'DOWN'} @ ${share.cents}c · ${remM}m left`,
    body: `Spotter ${sideLabel} · Grade ${a.grade} · ${a.regime || 'CHOP'} · Model ${Math.round(modelSideP)}% vs ${share.cents}c (${shareSrcLabel(share.src)}) · PTB ${fmtUsd(state.priceToBeat)}`,
    priority: 'urgent',
    tags: isLong ? 'green_circle,chart_with_upwards_trend' : 'red_circle,chart_with_downwards_trend',
    clickUrl: CONFIG.alertTradeUrl
  });
  // Alerts never authorize orders. The 5B collector scores independently.
}

// -----------------------------------------------------------------------------
// SETTLEMENT: queued per window, exactly once, Kalshi result first
// -----------------------------------------------------------------------------
function makeSettleJob(call) {
  return {
    winId: call.windowId, call, createdMs: Date.now(),
    kalshiTicker: call.kalshiTicker || kalshiByWin.get(call.windowId)?.ticker || '',
    kalshiTries: 0, lastKalshiTry: 0,
  };
}
function computeProxyClose(winId) {
  const endMs = (winId + 1) * 900000;
  const ua = avgUsdSamples(endMs - 60000, endMs);        // Kalshi settles on the final 60s average
  if (ua) return { close: ua.avg, source: 'USD-AVG60' };
  const bnd = state.bars1m.find(b => b.time === endMs / 1000 - 60);
  if (bnd) return { close: bnd.close, source: 'BAR-CLOSE' };
  return null;
}
function processSettleJobs(nowMs) {
  if (!state.pendingSettles.length) return;
  for (const job of state.pendingSettles.slice()) {
    const remove = () => { state.pendingSettles = state.pendingSettles.filter(j => j !== job); markDirty(); };
    if (state.settledWins.has(job.winId)) { remove(); continue; }
    const winEndMs = (job.winId + 1) * 900000;
    if (nowMs < winEndMs + 2000) continue;
    const k = kalshiByWin.get(job.winId);
    const ticker = job.kalshiTicker || k?.ticker || '';
    if (!job.kalshiTicker && ticker) job.kalshiTicker = ticker;
    if (k && (k.result === 'yes' || k.result === 'no')) {
      finalizeSettlement(job, { actualUp: k.result === 'yes', closePrice: k.expirationValue || computeProxyClose(job.winId)?.close || null, ptb: k.strike || job.call.ptb, source: 'KALSHI' });
      remove();
      continue;
    }
    const waited = nowMs - winEndMs;
    if (ticker && (waited < CONFIG.kalshiSettleWaitMs || job.kalshiTries < 1 || nowMs - job.lastKalshiTry < 6000)) {
      if (nowMs - job.lastKalshiTry >= 10000) {
        job.lastKalshiTry = nowMs; job.kalshiTries++;
        fetchKalshiMarket(ticker);
      }
      continue;
    }
    const proxy = computeProxyClose(job.winId);
    if (!proxy) {
      if (waited > 30 * 60000) { console.warn(`[settle] window ${fmtNZ(job.winId * 900000)} dropped: no Kalshi result and no USD bars`); remove(); }
      continue;
    }
    const ptb = (k && k.strike > 0) ? k.strike : job.call.ptb;
    finalizeSettlement(job, { actualUp: proxy.close >= ptb, closePrice: proxy.close, ptb, source: proxy.source });
    remove();
  }
}

function uniqueJournalTs(ts) {
  const have = new Set(journal.map(r => r.ts));
  for (const t of state.learnedTs) have.add(t);
  while (have.has(ts)) ts++;
  return ts;
}

function finalizeSettlement(job, outcome) {
  if (state.settledWins.has(job.winId)) return;      // exactly once per window
  state.settledWins.add(job.winId);
  const call = job.call;
  const winId = job.winId;
  const actualUp = !!outcome.actualUp;
  const predUp = call.direction === 'LONG';
  const isWin = predUp === actualUp;
  const lastC = Number.isFinite(outcome.closePrice) ? outcome.closePrice : null;
  const atrRef = Math.max(1, call.atrAtArm || 1);
  const settleMeta = {
    regime: call.regime || '--',
    profile: call.profile || state.entryTiming || 'hyper',
    cvdAlign: call.cvdAlign || '--',
    distPtbAtr: Number.isFinite(call.distPtbAtr) ? +call.distPtbAtr.toFixed(2) : null,
    mfeUsd: +(call.mfeUsd || 0).toFixed(1),
    maeUsd: +(call.maeUsd || 0).toFixed(1),
    mfeAtr: +((call.mfeUsd || 0) / atrRef).toFixed(2),
    maeAtr: +((call.maeUsd || 0) / atrRef).toFixed(2),
    prob: Number.isFinite(call.prob) ? call.prob : null,
    armTimeStr: call.armTimeStr || (Number.isFinite(call.armMs) ? fmtNZ(call.armMs, true) : null),
    entryShareCents: shareCents(call.entryShareCents),
    entryShareSrc: call.entryShareSrc || null,
    worldTraded: !!call.worldTraded,
    worldTxSig: call.worldTxSig || null,
    worldImpliedCents: Number.isFinite(call.worldImpliedCents) ? call.worldImpliedCents : null,
  };
  if (call.worldTraded && Number.isFinite(call.worldPnlUsd)) settleMeta.worldPnlUsd = call.worldPnlUsd;
  settleMeta.shareResultCents = shareResult(isWin, settleMeta.entryShareCents);
  let autopsy = null;
  if (!isWin && call.grade === 'A' && call.snap) {
    try {
      const armBucket = Math.floor(call.snap.armTime / 60) * 60;
      const pathBars = state.bars1m.filter(b => b.time >= armBucket && b.time <= (winId + 1) * 900 - 60);
      autopsy = diagnoseCallLoss(call.snap, pathBars, actualUp, state);
    } catch (_) { autopsy = null; }
  }
  // index.html applyWindowLearning
  state.learnStats.windows = (state.learnStats.windows || 0) + 1;
  if (isWin) state.learnStats.wins = (state.learnStats.wins || 0) + 1;
  if (call.grade === 'A') {
    state.learnStats.aTotal = (state.learnStats.aTotal || 0) + 1;
    if (isWin) state.learnStats.aWins = (state.learnStats.aWins || 0) + 1;
  }
  let learnInfo = null;
  if (call.snap && Array.isArray(call.snap.votes)) {
    const upd = onlineLearnUpdate(state, call.snap, actualUp, {
      wrongVoteIdx: autopsy ? autopsy.wrongVotes.map(x => x.i) : [],
      wrongFeatIdx: autopsy ? autopsy.wrongFeatures.map(x => x.j) : []
    });
    state.weights = upd.weights;
    state.contWeights = upd.contWeights;
    learnInfo = { surprise: +upd.surprise.toFixed(3), maxDelta: +upd.maxDelta.toFixed(4), marketScale: upd.marketScale, edgeVsMarket: upd.edgeVsMarket };
  }
  if (call.grade === 'A') state.regimeLossAdj = updateRegimeLossAdj(state.regimeLossAdj, call.regime || 'CHOP', isWin, call.direction, Date.now());

  // ts doubles as the "already learned" key; keep it inside the next window
  // so rebuildLossAutopsies() derives the right label even after a late settle.
  // v4: cap 2 min before that window ends, because the page buckets rows by
  // ts + 2 min; two late settles (after a restart) no longer collide there.
  const ts = uniqueJournalTs(Math.min(Date.now(), (winId + 1) * 900000 + 779000));
  state.learnedTs.add(ts);
  const label = fmtNZ(winId * 900000);
  journal.unshift({
    ts, winId, ptb: outcome.ptb, closePrice: lastC, predictedDir: call.direction, grade: call.grade, actualUp, win: isWin,
    votes: call.votes,
    contFeatures: call.snap && Array.isArray(call.snap.contFeatures) ? call.snap.contFeatures.map(v => +Number(v || 0).toFixed(4)) : null,
    ...settleMeta, learn: learnInfo,
    autopsy: autopsy ? {
      mode: autopsy.mode, line: autopsy.line, suggestion: autopsy.suggestion,
      secondary: autopsy.secondary, wrongVotes: autopsy.wrongVotes,
      wrongFeatures: autopsy.wrongFeatures, stats: autopsy.stats
    } : null,
    source: 'bot', settleSrc: outcome.source, armMs: Number.isFinite(call.armMs) ? call.armMs : null,
  });
  if (journal.length > JOURNAL_CAP) journal.length = JOURNAL_CAP;
  if (autopsy) {
    state.lossAutopsies = [{ ts, label, call: predUp ? 'UP' : 'DOWN', regime: call.regime || '--', mode: autopsy.mode, line: autopsy.line }]
      .concat(state.lossAutopsies || []).slice(0, AUTOPSY_CAP);
  }
  state.windowHistory.unshift({
    live: true, ts, winId, label,
    call: predUp ? 'UP' : 'DOWN',
    grade: call.grade === 'B' ? 'B+' : call.grade,
    actual: actualUp ? 'UP' : 'DOWN',
    win: isWin,
    ...settleMeta,
    autopsy: autopsy ? autopsy.label : undefined,
    settleSrc: outcome.source,
  });
  state.windowHistory = state.windowHistory.slice(0, HISTORY_CAP);
  if (state.settledWins.size > 400) state.settledWins = new Set(Array.from(state.settledWins).sort((a, b) => b - a).slice(0, 200));
  saveNow();

  const rec = getRecordSummary();
  if (CONFIG.notifySettle) {
    const rec = getRecordSummary();
    const resC = settleMeta.shareResultCents;
    const pnlStr = Number.isFinite(resC) ? ` ${resC >= 0 ? '+' : ''}${resC}c` : '';
    void notifyPhone({
      title: `${isWin ? 'WIN' : 'LOSS'}${pnlStr} (${rec.w}W-${rec.l}L)`,
      body: `${call.direction === 'LONG' ? 'UP' : 'DOWN'} @ ${settleMeta.entryShareCents ?? '--'}c · ${call.regime || '--'} · Settled ${outcome.source}`,
      priority: 'default',
      tags: isWin ? 'white_check_mark' : 'x',
      clickUrl: CONFIG.publicUrl || CONFIG.alertTradeUrl
    });
  }
  console.log(`[settle] ${label} ${predUp ? 'UP' : 'DOWN'} (${call.grade}) -> ${isWin ? 'WIN' : 'LOSS'} via ${outcome.source} · ptb ${outcome.ptb} close ${lastC}`);
}

function onWindowRollover(newWinId) {
  const ac = state.activeWindowCall;
  if (ac && ac.windowId < newWinId && !state.settledWins.has(ac.windowId) && !state.pendingSettles.some(j => j.winId === ac.windowId)) {
    state.pendingSettles.push(makeSettleJob(ac));
  }
  state.currentWindowId = newWinId;
  state.activeWindowCall = null;
  state.pendingSignalHold = null;
  state.preAlertKey = '';
  state.priceToBeat = 0; state.ptbSource = ''; state.ptbRank = -1; state.ptbWindowId = newWinId;
  markDirty();
  setTimeout(() => { refreshBars(false); pollKalshi(); refreshWorldMarkets(); }, 1500);
}

// -----------------------------------------------------------------------------
// 1s TICK (synchronous, reentrancy-guarded: async work is fire-and-forget)
// -----------------------------------------------------------------------------
let tickBusy = false;
function tick() {
  if (tickBusy || shuttingDown) return;
  tickBusy = true;
  try {
    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const winId = Math.floor(nowSec / 900);
    state.isStale = !state.lastTickMs || nowMs - state.lastTickMs > 15000;
    const spot = getCompositeUsdSpot(nowMs);
    if (spot > 0) pushUsdSample(nowMs, spot);
    if (winId !== state.currentWindowId) onWindowRollover(winId);
    resolvePtb();
    processSettleJobs(nowMs);
    // Only the World scanner may issue new calls.
  } catch (e) {
    logThrottled('tick', 30000, `[tick] error: ${(e && e.stack) || e}`);
  } finally {
    tickBusy = false;
  }
}

// -----------------------------------------------------------------------------
// HTTP SERVER
// -----------------------------------------------------------------------------
const INDEX_HTML_PATH = [path.join(__dirname, 'index.html'), path.resolve(process.cwd(), 'index.html')].find(p => fs.existsSync(p)) || null;
let indexHtmlBuf = null;
try { if (INDEX_HTML_PATH) indexHtmlBuf = fs.readFileSync(INDEX_HTML_PATH); } catch (_) { indexHtmlBuf = null; }
// Previous full terminal (inline engine) kept read-only at /legacy.
const LEGACY_HTML_PATH = [path.join(__dirname, 'legacy.html'), path.resolve(process.cwd(), 'legacy.html')].find(p => fs.existsSync(p)) || null;
let legacyHtmlBuf = null;
try { if (LEGACY_HTML_PATH) legacyHtmlBuf = fs.readFileSync(LEGACY_HTML_PATH); } catch (_) { legacyHtmlBuf = null; }

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}
function isAuthorized(req, url) {
  if (!CONFIG.apiToken) return true;
  const auth = String(req.headers.authorization || '');
  const tok = String(req.headers['x-bot-token'] || (auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '') || url.searchParams.get('token') || '');
  return tok.length > 0 && safeEqual(tok, CONFIG.apiToken);
}
function sendJson(res, code, obj, extraHeaders = {}) {
  if (res.headersSent) return;
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders });
  res.end(JSON.stringify(obj));
}
function readBodyJson(req, res, limit = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0, over = false;
    req.on('data', (chunk) => {
      if (over) return;
      size += chunk.length;
      if (size > limit) {
        over = true;
        chunks.length = 0;
        const e = new Error('Body too large'); e.status = 413;
        res.on('finish', () => req.destroy());
        reject(e);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (over) return;
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (e) { e.status = 400; reject(e); }
    });
    req.on('error', reject);
  });
}

// Dashboard telemetry only. Never backfill a missing sample or feed it into the model.
const spotTrace=[];
function sampleSpot(t=Date.now()) {
  const v=getCompositeUsdSpot(t);
  if (!v || state.isStale || t-Math.max(state.cbSpotMs||0,state.krakenSpotMs||0)>5000) return;
  spotTrace.push({t,v});
  if(spotTrace.length>900)spotTrace.shift();
}
function statusPayload() {
  const rec = getRecordSummary();
  const ac = state.activeWindowCall && state.activeWindowCall.windowId === state.currentWindowId ? state.activeWindowCall : null;
  const ph = state.pendingSignalHold && state.pendingSignalHold.windowId === state.currentWindowId
    ? {
        direction: state.pendingSignalHold.direction,
        holdSecs: Math.max(0, Math.floor((Date.now() - state.pendingSignalHold.firstSeenMs) / 1000)),
        holdReq: holdRequirement(),
      }
    : null;
  return {
    ok: true, version: BOT_VERSION, uptimeSec: Math.round(process.uptime()),
    windowId: state.currentWindowId,
    minRemMins: CONFIG.minRemMins, maxShareCents: CONFIG.maxShareCents,
    isStale: state.isStale, btc: lastClose() || getCompositeUsdSpot() || null,
    ptb: state.priceToBeat || null, ptbSource: state.ptbSource || null,
    kalshiTicker: kalshiByWin.get(state.currentWindowId)?.ticker || null,
    record: `${rec.w}W-${rec.l}L (${rec.wr}%)`,
    model: { trained: state.modelTrained, lastTrainMs: state.lastTrainMs || null, oosWinPct: state.oosWinPct, oosBreakEven: state.oosBreakEven, oosEv: state.oosEv, training: !!trainPromise, stage: state.trainStage || null, lastError: state.lastTrainError || null },
    feeds: { bars1m: state.bars1m.length, wsTrades: state.wsTrades.length, cbAgeSec: state.cbSpotMs ? Math.round((Date.now() - state.cbSpotMs) / 1000) : null, krakenAgeSec: state.krakenSpotMs ? Math.round((Date.now() - state.krakenSpotMs) / 1000) : null, kalshiAgeSec: state.kalshiOkMs ? Math.round((Date.now() - state.kalshiOkMs) / 1000) : null },
    spotTrace: spotTrace.filter(p=>Math.floor(p.t/900000)===state.currentWindowId),
    spotUsd: getCompositeUsdSpot() || null,
    recentCalls: state.windowHistory.filter(h=>h?.live===true && Number.isSafeInteger(h.winId) && typeof h.win==='boolean').slice(0,4).map(({winId,call,grade,win,settleSrc})=>({winId,call,grade,win,settleSrc})),
    pendingSettles: state.pendingSettles.map(j => j.winId),
    activeCall: ac ? { windowId: ac.windowId, armMs: ac.armMs, armTimeStr: ac.armTimeStr || null, entryShareCents: ac.entryShareCents ?? null, entryShareSrc: ac.entryShareSrc || null, direction: ac.direction, grade: ac.grade, regime: ac.regime, prob: ac.prob, ptb: ac.ptb } : null,
    resetAtMs: state.resetAtMs || 0,
    pendingHold: ph,
    lastPred: state.lastPred,
    world: {
      enabled: CONFIG.worldEnabled,
      ...riskStatus(),
      wallet: worldKeypair ? worldKeypair.pubKeyBase58 : null,
      keyError: worldKeypairError,
      betUsd: CONFIG.worldBetUsd,
      maxDailyLossUsd: CONFIG.worldMaxDailyLossUsd,

      marketsCached: worldByWin.size,
      currentMarket: currentWorldSnapshot()?.ticker || null,
      balances: worldStats.balances,
    },
    memMb: Math.round(process.memoryUsage().rss / 1e6),
  };
}

// Clean W/L reset: wipes the live log and every learning trace of it, keeps
// the Deep-Train model, and persists resetAtMs at once so a Railway redeploy
// can never restore the old record.
async function resetWinLoss(origin, { retrain = false } = {}) {
  const now = Date.now();
  state.windowHistory = [];
  state.lossAutopsies = [];
  state.learnStats = { windows: 0, wins: 0, aTotal: 0, aWins: 0, upTotal: 0, upWins: 0, dnTotal: 0, dnWins: 0 };
  state.settledWins = new Set();
  state.learnedTs = new Set();
  state.learnedFloorTs = now;
  state.pendingSettles = [];
  state.activeWindowCall = null;
  state.pendingSignalHold = null;
  state.preAlertKey = '';
  state.regimeLossAdj = null;
  journal = [];
  if (anchorsMatch()) {
    state.weights = state.anchorWeights.slice();
    state.contWeights = state.anchorContWeights.slice();
  }
  state.resetAtMs = now;
  saveNow();
  console.log(`[reset] W/L log reset via ${origin}${retrain ? ' (retraining)' : ''}`);
  if (retrain) runDeepTrain('reset');
  return { ok: true, resetAtMs: now, record: '0W-0L', total: 0, retraining: !!retrain };
}

// Serialize state-mutating HTTP calls (/api/import, /api/reset) so a page
// pushing a journal snapshot can never interleave with a clean W/L reset.
// Read-only endpoints (/api/status, /export) stay lock-free.
let mutateChain = Promise.resolve();
function withMutation(fn) {
  const run = mutateChain.then(fn, fn);
  mutateChain = run.then(() => {}, () => {});
  return run;
}

async function handleImport(data) {
  if (!data || typeof data !== 'object') { const e = new Error('Expected a JSON object'); e.status = 400; throw e; }
  const added = { windowHistory: 0, lossAutopsies: 0, journalRows: 0 };
  if (Array.isArray(data.windowHistory)) added.windowHistory = mergeWindowHistory(data.windowHistory.slice(0, 1000));
  if (Array.isArray(data.lossAutopsies)) added.lossAutopsies = mergeAutopsies(data.lossAutopsies.slice(0, 200));
  // A page that has not seen the latest W/L reset must not push its old loss
  // nudges back (its pre-reset rows are already dropped by the merges).
  const preReset = state.resetAtMs > 0 && !(Number(data.resetAtMs) >= state.resetAtMs);
  if (!preReset && !state.regimeLossAdj && isRegimeAdj(data.regimeLossAdj)) state.regimeLossAdj = data.regimeLossAdj;
  let learned = 0;
  if (Array.isArray(data.journalRows) && data.journalRows.length) {
    added.journalRows = mergeJournalRows(data.journalRows.slice(0, 2000));
    if (added.journalRows) learned = learnFromJournal('import')?.appliedCount || 0;
  }
  saveNow();
  const rec = getRecordSummary();
  return { ok: true, total: rec.total, record: `${rec.w}W-${rec.l}L`, added, learned };
}

let server = null;
// Read-only API view. Never advertise a previous window or an expired cache entry.
function currentWorldSnapshot(now = Date.now()) {
  if (!CONFIG.worldEnabled) return null;
  const market = findWorldBtc15mMarket(Math.floor(now / 900000));
  return market && market.closeMs > now && now >= market.updatedMs && now - market.updatedMs < 45000
    ? market : null;
}

// World shadow runs independently of call arming and the execution ledger.
let shadow, shadowFailure;
function shadowStatus() {
  try { return shadow?.info() ?? shadowFailure; }
  catch { return { phase: 'Shadow storage unavailable' }; }
}

let scanner;
function shadowSignal(strike, now) {
  if (shuttingDown || !state.modelTrained || state.isStale || now - state.lastTickMs > 15000 ||
      state.currentWindowId !== Math.floor(now / 900000)) return null;
  const a = analyzeMarket(now, strike);
  if (a?.grade !== 'A' || a.gateArmed===false || (state.biasAlignment && !a.biasAligned)) return null;
  return {
    upProbability: a.modelUpProb / 100, side: a.direction === 'LONG' ? 'UP' : 'DOWN',
    regime: a.regime, profile: state.entryTiming, holdMs: holdRequirement() * 1000
  };
}

async function startShadow() {
  if (!envBool('WORLD_SHADOW_5A', false)) return;
  if (!CONFIG.worldEnabled || CONFIG.worldAutoTrade) {
    shadowFailure = {phase:'Requires World dry-run mode'};
    return;
  }
  try {
    invariant(DATA_DIR === CONFIG.dataDir, 'Persistent shadow storage unavailable');
    const { createShadow } = await import('./world-shadow.mjs');
    const marketBase = new URL(CONFIG.worldMarketsUrl);
    marketBase.search = '';
    invariant(marketBase.pathname.endsWith('/markets'), 'Expected a World markets URL');
    const cash = CONFIG.worldCashMint;
    shadow = createShadow({
      file: path.join(DATA_DIR, 'world-shadow-5a.sqlite'), cash,
      minMinutes: CONFIG.minRemMins, capCents: CONFIG.maxShareCents,
      dailyLimit: CONFIG.worldMaxDailyLossUsd, hasKey: Boolean(CONFIG.dflowApiKey),
      getSpot: getCompositeUsdSpot, getSignal: shadowSignal,
      fetchMarket: ticker => fetchJson(new URL('market/' + encodeURIComponent(ticker), marketBase),
        {timeoutMs:4500, headers:WORLD_PROXY_HEADERS}),
      fetchQuote: outputMint => fetchDflowOrder({
        inputMint:cash, outputMint, amountBaseUnits:MICRO, quoteOnly:true,
        slippageBps:Math.round(CONFIG.worldSlippagePct * 100)
      })
    });
    every(1000, () => shadow.tick());
  } catch (error) {
    shadowFailure = {phase:'Shadow startup failed'};
    console.error('[shadow] ' + errMsg(error));
  }
}

// Proposal 5B: two-sided, quote-only collector at Turbo checkpoints 2/3/4/6.
// Never signs or submits. Runs only in World dry-run mode with WORLD_SHADOW_5B=true.
let p5b = null, p5bStatus = {phase:'Disabled (set WORLD_SHADOW_5B=true)'};
const p5bHeld = {side:null, since:0, last:0};
function p5bSignal(strike, now) {
  const sig = shadowSignal(strike, now);
  if (!sig || sig.profile !== 'turbo') { p5bHeld.side=null; return null; }
  if (p5bHeld.side !== sig.side || now - p5bHeld.last > 5000 || Math.floor(p5bHeld.since / 900000) !== Math.floor(now / 900000)) {
    p5bHeld.side = sig.side; p5bHeld.since = now;
  }
  p5bHeld.last = now;
  return {...sig, eligible:true, heldSince:p5bHeld.since};
}
// Independent sampling and storage. Never pass a wallet to the quote endpoint.
let p6=null;
const p6Status={phase:'Disabled (WORLD_SHADOW_6=false)'};

async function startP6(){
  // Only this Railway service defaults to shadow collection. Explicit settings win.
  const production=process.env.RAILWAY_PUBLIC_DOMAIN==='btc15m-bot-production.up.railway.app';
  if(!envBool('WORLD_SHADOW_6',production))return;
  if(!CONFIG.worldEnabled||CONFIG.worldAutoTrade||DATA_DIR!==CONFIG.dataDir){
    p6Status.phase='Requires World dry-run and persistent storage';return;
  }
  try{
    const {createP6}=await import('./p6.mjs');
    const {tickerFor}=await import('./world-shadow.mjs');
    const base=new URL(CONFIG.worldMarketsUrl);
    base.search='';
    const market=ticker=>fetchJson(new URL('market/'+encodeURIComponent(ticker),base),
      {timeoutMs:4500,headers:WORLD_PROXY_HEADERS});
    p6=createP6({file:path.join(DATA_DIR,'world-shadow-6.sqlite'),cash:CONFIG.worldCashMint,
      autoTrade:CONFIG.worldAutoTrade,cap:CONFIG.maxShareCents,minMinutes:CONFIG.minRemMins,limit:CONFIG.worldMaxDailyLossUsd,
      model:(strike,t)=>{
        if(shuttingDown||state.isStale||!state.modelTrained||state.trainedTiming!=='turbo'||
          state.entryTiming!=='turbo'||state.currentWindowId!==Math.floor(t/900000))return null;
        const last=state.wsTrades.at(-1)?.t;
        if(!Number.isFinite(last)||last>t||t-last>5000)return null;
        const a=analyzeMarket(t,strike);
        return state.biasAlignment&&!a?.biasAligned?null:a;
      },
      quoteOnly:async({outputMint})=>{
        if(!CONFIG.dflowApiKey||CONFIG.worldAutoTrade||shuttingDown)return {status:'error'};
        try{
          return await fetchDflowOrder({inputMint:CONFIG.worldCashMint,outputMint,
            amountBaseUnits:MICRO,quoteOnly:true,slippageBps:Math.round(CONFIG.worldSlippagePct*100)});
        }catch(e){return {status:/route_not_found/i.test(e.message)?'no_route':'error'};}
      }
    });
    p6Status.phase='Running';
    every(1000,async()=>{
      if(shuttingDown||CONFIG.worldAutoTrade)return;
      try{
        const asOf=Date.now(),buf=state.wsTrades;
        const recent=buf.filter(x=>x.t<=asOf&&x.t>asOf-60000);
        const flow=buf[0]?.t<=asOf-60000&&recent.length&&asOf-recent.at(-1).t<=5000?
          recent.reduce((sum,x)=>sum+x.s,0):null;
        await p6.tick({flow,cb:state.cbSpot,cbAt:state.cbSpotMs,kr:state.krakenSpot,krAt:state.krakenSpotMs});
        p6Status.sampleError=false;
        p6Status.sampledAt=Date.now();
      }catch{p6Status.sampleError=true;}
    });
    // Share 5B's validated feed when available. No extra active book traffic then.
    if(!p5b)every(5000,async()=>{
      const win=Math.floor(Date.now()/900000);
      try{p6.book(await market(tickerFor(win)));p6Status.bookError=false;}
      catch{p6Status.bookError=true;}
    });
    let settling=false;
    every(60000,async()=>{
      if(settling)return;
      settling=true;
      try{
        p6Status.settleError=false;
        for(const ticker of p6.unlabeled()){
          try{p6.finalize(await market(ticker));}catch{p6Status.settleError=true;}
        }
      }finally{settling=false;}
    });
  }catch{p6Status.phase='6 startup failed';}
}
// World quote recorder (research only, Pre-registration 7 C). Reads public market pages; never quotes or trades.
let quotes=null;
const quotesStatus={phase:'Disabled (WORLD_QUOTE_RECORDER=false)'};
async function startQuotes(){
  const production=process.env.RAILWAY_PUBLIC_DOMAIN==='btc15m-bot-production.up.railway.app';
  if(!envBool('WORLD_QUOTE_RECORDER',production))return;
  if(!CONFIG.worldEnabled||DATA_DIR!==CONFIG.dataDir){quotesStatus.phase='Requires World data and persistent storage';return;}
  try{
    const {createQuoteRecorder}=await import('./world-quotes.mjs');
    const base=new URL(CONFIG.worldMarketsUrl);
    base.search='';
    const fetchFloorMarket=ticker=>fetchJson(new URL('market/'+encodeURIComponent(ticker),base),{timeoutMs:4500,headers:WORLD_PROXY_HEADERS});
    // Two-leg floor executor. Dry-run: real quote-only reads, worst-case outputs, no wallet or signing.
    // Live stays locked (live=null) until World's Lander-co-signed route is audited into WORLD_ROUTE_POLICY.
    try{
      const {createFloorExecutor}=await import('./floor-exec.mjs');
      floorExec=createFloorExecutor({file:path.join(DATA_DIR,'world-floor-exec.sqlite'),fetchMarket:fetchFloorMarket,
        dailyLimitMicro:Math.round(CONFIG.worldMaxDailyLossUsd*MICRO),live:null,
        quote:async({market,side,input})=>{
          if(!(CONFIG.dflowApiKey||CONFIG.worldApiKey)||shuttingDown)return null;
          const outputMint=market?.accounts?.[CONFIG.worldCashMint]?.[side==='yes'?'yesMint':'noMint'];
          if(!outputMint)return null;
          try{return await fetchDflowOrder({inputMint:CONFIG.worldCashMint,outputMint,amountBaseUnits:input,quoteOnly:true,
            slippageBps:Math.round(CONFIG.worldSlippagePct*100)});}catch{return null;}
        },
        log:m=>console.log(m)});
      every(60000,async()=>{if(!shuttingDown)try{await floorExec.settle();}catch{}});
    }catch(e){console.warn('[floor] executor unavailable: '+errMsg(e));}
    quotes=createQuoteRecorder({file:path.join(DATA_DIR,'world-quotes.sqlite'),
      fetchMarket:ticker=>fetchJson(new URL('market/'+encodeURIComponent(ticker),base),{timeoutMs:4500,headers:WORLD_PROXY_HEADERS}),
      // Floor legs are quoted only (no wallet, no transaction) and only with the key while auto-trade is off.
      quoteLeg:async({market,side,amountBaseUnits})=>{
        if(!(CONFIG.dflowApiKey||CONFIG.worldApiKey)||CONFIG.worldAutoTrade||shuttingDown)return {status:'off'};
        const outputMint=market?.accounts?.[CONFIG.worldCashMint]?.[side==='yes'?'yesMint':'noMint'];
        if(!outputMint)return {status:'no_mint'};
        try{return await fetchDflowOrder({inputMint:CONFIG.worldCashMint,outputMint,amountBaseUnits,quoteOnly:true,
          slippageBps:Math.round(CONFIG.worldSlippagePct*100)});}
        catch(e){return {status:/route_not_found/i.test(e.message)?'no_route':'error'};}
      },
      onFloor:ctx=>floorExec?floorExec.attempt(ctx):null});
    quotesStatus.phase='Recording';
    let busy=false,settling=false;
    every(1000,async()=>{
      if(busy||shuttingDown)return;
      busy=true;
      try{await quotes.tick();quotesStatus.sampledAt=Date.now();}catch{quotesStatus.error=true;}finally{busy=false;}
    });
    every(60000,async()=>{
      if(settling||shuttingDown)return;
      settling=true;
      try{await quotes.settle();}catch{}finally{settling=false;}
    });
    let floorBusy=false;
    every(1000,async()=>{
      if(floorBusy||shuttingDown)return;
      floorBusy=true;
      try{await quotes.floorTick();}catch{}finally{floorBusy=false;}
    });
  }catch(e){quotesStatus.phase='Recorder startup failed';quotesStatus.detail=String(e?.message||e).slice(0,200);}
}

// World vs Polymarket divergence alert (research only). Public World pages + Polymarket's public search. No orders.
let diverge=null,floorExec=null;
const divergeStatus={phase:'Disabled (WORLD_DIVERGE_ALERT=false)'};
async function startDiverge(){
  const production=process.env.RAILWAY_PUBLIC_DOMAIN==='btc15m-bot-production.up.railway.app';
  if(!envBool('WORLD_DIVERGE_ALERT',production))return;
  if(!CONFIG.worldEnabled||DATA_DIR!==CONFIG.dataDir){divergeStatus.phase='Requires World data and persistent storage';return;}
  try{
    const {createDivergence}=await import('./world-diverge.mjs');
    const base=new URL(CONFIG.worldMarketsUrl);base.search='';
    diverge=createDivergence({file:path.join(DATA_DIR,'world-diverge.sqlite'),
      getWorld:p=>fetchJson(new URL(p,base),{timeoutMs:8000,headers:WORLD_PROXY_HEADERS}),
      getPoly:q=>fetchJson('https://gamma-api.polymarket.com/public-search?limit_per_type=6&q='+encodeURIComponent(q),{timeoutMs:8000})});
    divergeStatus.phase='Scanning every 3 hours';
    const run=async()=>{if(shuttingDown)return;try{divergeStatus.last=await diverge.scan();divergeStatus.error=false;}catch{divergeStatus.error=true;}};
    setTimeout(run,60000);every(3*3600000,run);
  }catch(e){divergeStatus.phase='Divergence startup failed';divergeStatus.detail=String(e?.message||e).slice(0,200);}
}

async function p6Report(){
  if(!p6)return {ok:false,status:p6Status};
  const {controlRows,paper}=await import('./p6.mjs');
  const r=p6.report();
  const from=Math.ceil(r.start/900000)*900000;
  const baseline=p5b?paper(controlRows(p5b.rows()),from,r.at,.01,CONFIG.worldMaxDailyLossUsd):null;
  return {ok:true,status:p6Status,hasKey:!!CONFIG.dflowApiKey,...r,
    comparison:{from,baseline,event:r.account}};
}

async function startP5B() {
  if (!envBool('WORLD_SHADOW_5B', process.env.RAILWAY_PUBLIC_DOMAIN==='btc15m-bot-production.up.railway.app')) return;
  if (!CONFIG.worldEnabled || CONFIG.worldAutoTrade) { p5bStatus = {phase:'Requires World dry-run mode'}; return; }
  try {
    invariant(DATA_DIR === CONFIG.dataDir, 'Persistent 5B storage unavailable');
    const { createCollector } = await import('./p5b-collector.mjs');
    const { tickerFor } = await import('./world-shadow.mjs');
    const marketBase = new URL(CONFIG.worldMarketsUrl);
    marketBase.search = '';
    const cash = CONFIG.worldCashMint;
    const fetchMarket = ticker => fetchJson(new URL('market/' + encodeURIComponent(ticker), marketBase),
      {timeoutMs:4500, headers:WORLD_PROXY_HEADERS});
    p5b = createCollector({
      file: path.join(DATA_DIR, 'world-shadow-5b.sqlite'), cash, autoTrade: CONFIG.worldAutoTrade,
      getSignal: p5bSignal,
      fetchQuote: async ({outputMint}) => {
        if (!CONFIG.dflowApiKey) return {status:'error'};
        try {
          const q = await fetchDflowOrder({inputMint:cash, outputMint, amountBaseUnits:MICRO, quoteOnly:true,
            slippageBps:Math.round(CONFIG.worldSlippagePct * 100)});
          const {transaction, lastHeight, ...bounds} = q;
          return bounds;
        } catch (e) {
          if (e.status === 400 && /route_not_found/.test(e.message)) return {status:'no_route'};
          throw e;
        }
      }
    });
    const done = new Set();
    let bookAt = 0, settleAt = 0, busy = false, strike = null;
    p5bStatus = {phase:'Running'};
    every(1000, async () => {
      if (busy || shuttingDown) return;
      busy = true;
      const now = Date.now();
      try {
        const spot = getCompositeUsdSpot();
        if (Number.isFinite(spot) && spot > 0 && now - state.lastTickMs <= 5000) p5b.tick(spot, Math.min(now, state.lastTickMs || now));
        const win = Math.floor(now / 900000);
        if (now >= bookAt) {
          bookAt = now + 5000;
          try {
            const raw = await fetchMarket(tickerFor(win));
            if(p6){
              try{p6.book(raw);p6Status.bookError=false;}catch{p6Status.bookError=true;}
            }
            p5b.book(raw);
            strike = {win, value: Number(raw.metadata?.open_price) / 1e11};
            p5bStatus.bookError = null;
          }
          catch (e) { p5bStatus.bookError = errMsg(e).slice(0, 120); }
        }
        // Evaluate the hold continuously so heldSince reflects uninterrupted signal.
        if (strike?.win === win && strike.value > 0) p5bSignal(strike.value, now);
        const offset = now - win * 900000;
        for (const m of [2, 3, 4, 6]) {
          const key = win + '/' + m;
          if (done.has(key) || offset < m * 60000 + 8000 || offset >= (m + 1) * 60000) continue;
          done.add(key);
          const row = await p5b.checkpoint(m);
          if (row?.status==='observed' && !CONFIG.worldAutoTrade) {
            const {lagGate}=await import('./p5b-score.mjs');
            // Include persisted attempts so restarts cannot select a later checkpoint.
            const first=p5b.recent(8).reverse().find(r=>r.windowStart===row.windowStart && lagGate(r).eligible);
            const gate=lagGate(row);
            p5bStatus.decision={id:row.id,windowStart:row.windowStart,side:row.side,
              decision:first?.id===row.id && !gate.reasons.length?'take':'skip',
              reasons:first && first.id!==row.id?['window_consumed']:gate.reasons};
          }
          if (row) p5bStatus.last = {checkpoint:m, status:row.status, at:Date.now()};
        }
        for (const k of done) if (Number(k.split('/')[0]) < win - 2) done.delete(k);
        if (now >= settleAt) {
          settleAt = now + 60000;
          for (const ticker of p5b.unlabeled(now - 60000)) {
            try { p5b.finalize(await fetchMarket(ticker)); }
            catch (e) { p5bStatus.settleError = errMsg(e).slice(0, 120); }
          }
        }
        p5bStatus.error = null;
      } catch (e) {
        p5bStatus.error = errMsg(e).slice(0, 120);
      } finally { busy = false; }
    });
  } catch (error) {
    p5bStatus = {phase:'5B startup failed', error:errMsg(error).slice(0, 120)};
    console.error('[p5b] ' + errMsg(error));
  }
}
async function p5bReport() {
  if (!p5b) return {ok:false, status:p5bStatus};
  const {score} = await import('./p5b-score.mjs');
  const rows = p5b.rows().map(r => ({...r, observedAt:r.observedAt, label:r.label}));
  const now = Date.now(), monday = Math.floor((now + 3 * 86400000) / 604800000) * 604800000 - 3 * 86400000;
  let scored = null;
  try { scored = score(rows, {start: Date.UTC(2026, 11, 14), weeks: Math.max(1, Math.ceil((monday + 604800000 - Date.UTC(2026, 11, 14)) / 604800000)), asOf: now}).executable_quote; }
  catch (e) { scored = {error: errMsg(e)}; }
  const brief = a => a && !a.error ? {trades:a.trades, pending:a.pending, pnl:+(a.cash - 23.5).toFixed(4), drawdown:a.drawdown, blocked:a.blocked, attempts:a.attempts, reasons:a.reasons, weekly:a.weekly} : a;
  return {ok:true, status:{...p5bStatus, hasKey:Boolean(CONFIG.dflowApiKey), timing:state.entryTiming},
    counts:p5b.counts(), lag3:brief(scored?.lag3), edge3:brief(scored?.edge3), recent:p5b.recent(40)};
}

let forwardPaper=null;
let board=null; // display-only overview of every World 15m market
let hyper5=null; // display-only calls for those five markets
let sports=null; // display-only calls for World's sports markets
let cap70=null; // display-only calls while World shows 70 cents or less
let buyer=null; // automatic buyer for those calls: practice unless a wallet, the switch and World's yes are all set
const cap70Shown=()=>cap70?{...cap70.snapshot(),buyer:buyer?.snapshot()??null}:null;
function startHttpServer() {
  server = http.createServer(async (req, res) => {
    let url;
    try { url = new URL(req.url || '/', 'http://localhost'); } catch (_) { sendJson(res, 400, { ok: false }); return; }
    const p = url.pathname;
    try {
      if (req.method === 'GET' && p === '/assets/lightweight-charts-5.0.8.js') {
        const js=fs.readFileSync(new URL('./node_modules/lightweight-charts/dist/lightweight-charts.standalone.production.js',import.meta.url));
        res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'public, max-age=31536000, immutable'});
        res.end(js);return;
      }
      if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
        if (!indexHtmlBuf) { sendJson(res, 404, { ok: false, error: 'index.html not found' }); return; }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': indexHtmlBuf.length, 'Cache-Control': 'no-store, must-revalidate' });
        res.end(indexHtmlBuf);
        return;
      }
      if (req.method === 'GET' && (p === '/research'||p === '/research/')) {
        const html=fs.readFileSync(new URL('./research/cloud/index.html',import.meta.url));
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"});res.end(html);return;
      }
      if (req.method === 'GET' && (p === '/legacy' || p === '/legacy.html')) {
        if (!legacyHtmlBuf) { sendJson(res, 404, { ok: false, error: 'legacy.html not found' }); return; }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': legacyHtmlBuf.length, 'Cache-Control': 'no-store, must-revalidate' });
        res.end(legacyHtmlBuf);
        return;
      }
      if (req.method === 'GET' && p === '/health') {
        if (isAuthorized(req, url)) { sendJson(res, 200, statusPayload()); return; }
        sendJson(res, 200, { ok: true, version: BOT_VERSION, uptimeSec: Math.round(process.uptime()), isStale: state.isStale, modelTrained: state.modelTrained, shuttingDown,
          shadow5b: Boolean(p5b), shadow64: p6?.health64()||'disabled',
          quotes: quotes ? (Date.now()-(quotesStatus.sampledAt||0)<10000?'recording':'waiting') : 'disabled',
          shadow6: !p6 ? 'inactive' : Date.now()-p6Status.sampledAt<5000 ?
            (CONFIG.dflowApiKey?'sampling':'sampling-only') : 'waiting' });
        return;
      }
      const needsAuth = p === '/export' || p.startsWith('/api/');
      if (needsAuth && !isAuthorized(req, url)) { sendJson(res, 401, { ok: false, error: 'Missing or wrong bot token (BOT_API_TOKEN)' }); return; }
      if (req.method === 'GET' && p === '/api/research') {
        if(!CONFIG.apiToken){sendJson(res,403,{ok:false});return;}
        const state=forwardPaper?.research?.();
        if(!state){sendJson(res,503,{ok:false});return;}
        const {quotes,errors,rows}=forwardPaper.snapshot();
        sendJson(res,200,{...state,quotes,errors,latest:rows[0]?.received});return;
      }
      if (req.method === 'GET' && p === '/api/call-history') {
        const {callHistory}=await import('./call-history.mjs');
        sendJson(res,200,callHistory(journal,scanner?.history()??[]));return;
      }
      if (req.method === 'GET' && p === '/api/hyper5') {
        const q=url.searchParams,out=hyper5?.calls(q.get('mode'),q.get('list')??'live',Number(q.get('page')??0),q.get('coin'));
        sendJson(res,out?200:hyper5?400:503,out??{ok:false});return;
      }
      if (req.method === 'GET' && p === '/api/sports') {
        sendJson(res,sports?200:503,sports?.snapshot()??{ok:false});return;
      }
      if (req.method === 'GET' && p === '/api/sports/calls') {
        const q=url.searchParams,out=sports?.calls(q.get('mode'),q.get('list')??'live',Number(q.get('page')??0));
        sendJson(res,out?200:sports?400:503,out??{ok:false});return;
      }
      if (req.method === 'GET' && p === '/api/cap70') {
        sendJson(res,cap70?200:503,cap70Shown()??{ok:false});return;
      }
      if (req.method === 'GET' && p === '/api/cap70/calls') {
        const q=url.searchParams,out=cap70?.calls(q.get('list')??'live',Number(q.get('page')??0),q.get('coin'));
        sendJson(res,out?200:cap70?400:503,out??{ok:false});return;
      }
      if (req.method === 'GET' && p === '/api/terminal') {
        const windowId=Math.floor(Date.now()/900000);
        const scan=scanner?.snapshot();
        sendJson(res,200,{scan,now:Date.now(),windowId,spot:getCompositeUsdSpot()||lastClose()||null,
          stale:state.isStale,strike:scan?.strike??null,
          points:spotTrace.filter(p=>Math.floor(p.t/900000)===windowId),
          auto:CONFIG.worldAutoTrade,enabled:CONFIG.worldEnabled,
          requested:envBool('WORLD_FORWARD_PAPER',false),forward:forwardPaper?.snapshot()??null,
          board:board?.snapshot()??null,hyper5:hyper5?.snapshot()??null,cap70:cap70Shown(),market:hyper5?.trace(url.searchParams.get('coin'))??null});
        return;
      }
      if (req.method === 'GET' && p === '/api/status') { sendJson(res, 200, statusPayload()); return; }
      if (req.method === 'GET' && p === '/export') {
        const payload = {
          v: 1, exportedAt: new Date().toISOString(),
          windowHistory: state.windowHistory, lossAutopsies: state.lossAutopsies, regimeLossAdj: state.regimeLossAdj,
          resetAtMs: state.resetAtMs || 0,
        };
        if (url.searchParams.get('journal') === '1') payload.journalRows = journal;
        if (url.searchParams.get('model') === '1' && state.modelTrained) {
          const ms = {
            modelTrained: true, lastTrainMs: state.lastTrainMs || 0,
            oosWinPct: state.oosWinPct || 0, baseWinPct: state.baseWinPct || 0,
            oosBreakEven: state.oosBreakEven || 0, oosEv: state.oosEv || 0,
            skillVsBaseline: state.skillVsBaseline || 0, brierScore: state.brierScore ?? null,
          };
          for (const k of MODEL_KEYS) ms[k] = state[k];
          ms.learnStats = state.learnStats;
          ms.featureImportance = state.featureImportance || null;
          ms.irlsBrier = Number.isFinite(state.irlsBrier) ? state.irlsBrier : null;
          ms.gbdtBrier = Number.isFinite(state.gbdtBrier) ? state.gbdtBrier : null;
          ms.valBrierScore = Number.isFinite(state.valBrierScore) ? state.valBrierScore : null;
          ms.execCheap = state.execCheap || null;
          ms.cvReport = state.cvReport || null;
          ms.calibration = state.calibration || null;
          payload.modelState = ms;
        }
        sendJson(res, 200, payload, { 'Content-Disposition': `attachment; filename="btc15m_call_log_${new Date().toISOString().slice(0, 10)}.json"` });
        return;
      }
      if (req.method === 'POST' && p === '/api/import') {
        const data = await readBodyJson(req, res);
        sendJson(res, 200, await withMutation(() => handleImport(data)));
        return;
      }
      if (req.method === 'GET' && p === '/api/world/shadow') {
        if (!shadow) {
          sendJson(res, 503, {ok:false, error:shadowFailure?.phase || 'Shadow disabled'});
          return;
        }
        const before = url.searchParams.get('before');
        sendJson(res, 200, {ok:true, status:shadow.info(),
          ...shadow.exportData(before === null ? undefined : Number(before))});
        return;
      }
      if (req.method === 'GET' && (p === '/api/research/61' || p === '/api/research/62'||p === '/api/research/63'||p === '/api/research/64'||p === '/api/research/64oos'||p === '/api/research/64ga'||p === '/api/research/zones'||p === '/api/research/fv'||p === '/api/research/edge'||p === '/api/research/kalshi'||p === '/api/research/thin'||p === '/api/research/short'||p === '/api/research/late'||p === '/api/research/final'||p === '/api/research/open'||p === '/api/research/new'||p === '/api/research/books')) {
        sendJson(res,200,JSON.parse(await fs.promises.readFile(new URL(p.endsWith('/books')?'./backtestbooks.json':p.endsWith('/new')?'./backtestnew.json':p.endsWith('open')?'./backtestopen.json':p.endsWith('short')?'./backtestshort.json':p.endsWith('late')?'./backtestlate.json':p.endsWith('final')?'./backtestfinal.json':p.endsWith('kalshi')?'./backtestkalshi.json':p.endsWith('thin')?'./backtestthin.json':p.endsWith('edge')?'./backtestedge.json':p.endsWith('fv')?'./backtestfv.json':p.endsWith('zones')?'./backtestzones.json':p.endsWith('64ga')?'./backtest64ga.json':p.endsWith('64oos')?'./backtest64oos.json':p.endsWith('64')?'./backtest64.json':p.endsWith('63')?'./backtest63.json':p.endsWith('62')?'./backtest62.json':'./backtest61.json',import.meta.url),'utf8')));
        return;
      }
      if (req.method === 'GET' && p === '/api/world/quotes') {
        sendJson(res,200,quotes?{ok:true,status:quotesStatus,...quotes.report(),floorExec:floorExec?.report()??null}:{ok:false,status:quotesStatus});
        return;
      }
      if (req.method === 'GET' && p === '/api/world/diverge') {
        sendJson(res,200,diverge?{ok:true,status:divergeStatus,...diverge.report()}:{ok:false,status:divergeStatus});
        return;
      }
      if (req.method === 'GET' && p === '/api/world/quotes/export') {
        if(!quotes){sendJson(res,503,{ok:false,status:quotesStatus});return;}
        const q=url.searchParams;
        sendJson(res,200,{ok:true,...quotes.exportRows({series:q.get('series')||undefined,from:q.get('from'),to:q.get('to'),limit:q.get('limit')})});
        return;
      }
      if (req.method === 'GET' && p === '/api/world/shadow6') {
        sendJson(res,200,await p6Report());
        return;
      }
      if (req.method === 'GET' && p === '/api/world/shadow5b') {
        sendJson(res, 200, await p5bReport());
        return;
      }
      if (req.method === 'GET' && p === '/api/world/status') {
        const balances = await fetchWorldWalletBalances();
        sendJson(res, 200, {
          ok: true,
          enabled: CONFIG.worldEnabled,
          ...riskStatus(),
          shadow5a: shadowStatus(),
          serverMs: Date.now(),
          signalWindowId: state.currentWindowId,
          feedStale: state.isStale,
          activeCall: state.activeWindowCall?.windowId === state.currentWindowId
            ? { direction: state.activeWindowCall.direction, grade: state.activeWindowCall.grade }
            : null,
          minRemMins: Math.max(5, CONFIG.minRemMins),
          autoTradeFlag: CONFIG.worldAutoTrade,
          hasDflowKey: !!CONFIG.dflowApiKey,
          walletPubkey: worldKeypair ? worldKeypair.pubKeyBase58 : null,
          keyError: worldKeypairError,
          dflowApiUrl: CONFIG.dflowApiUrl,
          betUsd: CONFIG.worldBetUsd,
          maxShareCents: CONFIG.maxShareCents,
          maxDailyLossUsd: CONFIG.worldMaxDailyLossUsd,
    
          balances,
          lastPollMs: worldStats.lastPollMs || null,
          lastPollCount: worldStats.lastPollCount,
          totalScanned: worldStats.totalScanned,
          sampleBtcMarkets: worldStats.sampleBtcMarkets,
          lastError: worldStats.lastError,
          currentMarket: currentWorldSnapshot(),

        });
        return;
      }
      // Stops the automatic buyer or lets it go on. It cannot turn practice into real orders: only the server's settings can.
      if (req.method === 'POST' && p === '/api/cap70/buyer') {
        const body=await readBodyJson(req,res,1024),ok=typeof body?.stop==='boolean'&&buyer?.mode==='live';
        if(ok)buyer.stop(body.stop,'Stopped by you');sendJson(res,ok?200:409,ok?cap70Shown():{ok:false});return;
      }
      if (req.method === 'POST' && p === '/api/world/refresh-balance') {
        const balances = await fetchWorldWalletBalances({ force: true });
        sendJson(res, 200, { ok: !balances.error, balances });
        return;
      }
      if (req.method === 'POST' && p === '/api/world/test-quote') {
        const body = await readBodyJson(req, res, 4096);
        await refreshWorldMarkets();
        const mkt = currentWorldSnapshot();
        if (!mkt) { sendJson(res, 404, { ok: false, error: 'No active World BTC 15m market found for current window', windowId: state.currentWindowId, lastError: worldStats.lastError }); return; }
        const dir = String(body?.direction || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
        const usd = Math.min(10, Math.max(0.25, Number(body?.usd) || CONFIG.worldBetUsd));
        const outputMint = dir === 'LONG' ? mkt.yesMint : mkt.noMint;
        const inputMint = mkt.settlementMint || CONFIG.worldCashMint;
        const pubkey = worldKeypair ? worldKeypair.pubKeyBase58 : '11111111111111111111111111111111';
        try {
          const q = await fetchDflowOrder({
            inputMint,
            outputMint,
            amountBaseUnits: Math.round(usd * 1e6),
            userPublicKey: pubkey,
            slippageBps: Math.round(CONFIG.worldSlippagePct * 100),
          });
          if (currentWorldSnapshot()?.yesMint !== mkt.yesMint || currentWorldSnapshot()?.noMint !== mkt.noMint) {
            sendJson(res, 409, { ok: false, error: 'Market changed during quote. Retry.' });
            return;
          }
          if (!(q.inUsd > 0 && q.outShares > 0 && Number.isFinite(q.impliedCents))) {
            sendJson(res, 502, { ok: false, error: 'Incomplete quote from DFlow' });
            return;
          }
          sendJson(res, 200, {
            ok: true,
            winId: mkt.winId,
            closeMs: mkt.closeMs,
            dryRunOnly: true,
            direction: dir,
            market: mkt.ticker || mkt.title,
            inUsd: q.inUsd,
            outShares: q.outShares,
            impliedCents: q.impliedCents,
            withinCap: q.withinCap,
            worstCents: q.worstCents, minOutAmount:q.minimum, outputDecimals:q.decimals,
            deadline:q.deadline,
            hasTx: !!q.transaction,
          });
        } catch (e) {
          const msg = errMsg(e);
          sendJson(res, 200, {
            ok: false,
            direction: dir,
            market: mkt.ticker || mkt.title,
            error: msg,
            hint: classifyDflowError(msg),
          });
        }
        return;
      }
      if (req.method === 'POST' && p === '/api/test-alert') {
        if (!CONFIG.ntfyTopic && !CONFIG.discordWebhookUrl) {
          sendJson(res, 400, { ok: false, error: 'Set NTFY_TOPIC or DISCORD_WEBHOOK_URL in Railway Variables first' });
          return;
        }
        await notifyPhone({
          title: 'Spotter Test Alert · Ready',
          body: `Phone alerts active -> tap to open ${CONFIG.alertTradeUrl}`,
          priority: 'high',
          tags: 'bell',
          clickUrl: CONFIG.alertTradeUrl
        });
        sendJson(res, 200, { ok: true, ntfy: !!CONFIG.ntfyTopic, discord: !!CONFIG.discordWebhookUrl, clickUrl: CONFIG.alertTradeUrl });
        return;
      }
      if (req.method === 'POST' && p === '/api/reset') {
        const body = await readBodyJson(req, res, 4096);
        const out = await withMutation(() => resetWinLoss('web', { retrain: !!(body && body.retrain) }));
        sendJson(res, 200, out);
        return;
      }
      if (req.method === 'POST' && p === '/api/train') {
        const out = await runDeepTrain('web');
        sendJson(res, out.ok ? 200 : 503, {
          ok: !!out.ok, error: out.ok ? undefined : out.error,
          oosWinPct: state.oosWinPct, oosBreakEven: state.oosBreakEven, oosEv: state.oosEv, bars: out.bars || 0,
        });
        return;
      }
      sendJson(res, 404, { ok: false, error: 'Not found' });
    } catch (e) {
      sendJson(res, e.status || 500, { ok: false, error: e instanceof SyntaxError ? 'Invalid JSON' : errMsg(e).slice(0, 200) }, e.status === 413 ? { Connection: 'close' } : {});
    }
  });
  server.requestTimeout = 120000;
  server.headersTimeout = 20000;
  server.keepAliveTimeout = 5000;
  server.on('error', (e) => { console.error(`[http] server error: ${e.message}`); if (e.code === 'EADDRINUSE') process.exit(1); });
  server.listen(CONFIG.port, () => console.log(`[http] listening on :${CONFIG.port} (/, /health, /export, /api/status, /api/import, /api/train, /api/reset)`));
}

// -----------------------------------------------------------------------------
// BOOTSTRAP + SHUTDOWN
// -----------------------------------------------------------------------------
const timers = [];
function every(ms, fn) {
  const t = setInterval(() => { try { const r = fn(); if (r && r.catch) r.catch(e => logThrottled('timer', 60000, `[timer] ${errMsg(e)}`)); } catch (e) { logThrottled('timer', 60000, `[timer] ${errMsg(e)}`); } }, ms);
  timers.push(t);
  return t;
}

async function shutdown(signal, code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[shutdown] ${signal}: saving state and stopping feeds`);
  const hard = setTimeout(() => process.exit(code), 4500);
  hard.unref();
  for (const t of timers) clearInterval(t);
  for (const s of sockets) s.stop();
  try { buyer?.close(); } catch (_) {}
  try { saveNow(); } catch (_) {}
  try { server && server.close(); } catch (_) {}
  process.exit(code);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (e) => logThrottled('unhandled', 10000, `[unhandledRejection] ${(e && e.stack) || e}`));
process.on('uncaughtException', (e) => {
  console.error(`[uncaughtException] ${(e && e.stack) || e}`);
  shutdown('uncaughtException', 1);
});

async function main() {
  console.log(`[boot] spotter v${BOT_VERSION} · node ${process.version} · ws=${WsLib ? 'ws' : 'native'} · data=${DATA_DIR} · timing=${CONFIG.entryTiming} grade=${CONFIG.minGrade} side=${CONFIG.sideMode}`);
  if (!CONFIG.apiToken) console.warn('[boot] BOT_API_TOKEN not set: /export and /api/* are open to anyone with the URL.');

  startHttpServer();   // first, so platform health checks pass during boot

  let origin = loadPersistedState();
  if (!origin) loadSeedLog();

  loadPolicy();
  openLedger();
  if(!ledgerError) {
    for(const entry of ledger.prepare("SELECT details FROM orders WHERE win>=?").all(state.currentWindowId-96))
      syncFill(JSON.parse(entry.details));
    every(6000,reconcileLedger);
    await reconcileLedger();
  }
  connectCoinbaseWs();
  connectKrakenWs();
  await Promise.all([refreshBars(true), refreshBook(), pollKalshi(), refreshWorldMarkets()]);
  if (!state.bars1m.length) console.warn('[boot] no Coinbase 1m bars yet; retrying every 60s');

  if (state.modelTrained) learnFromJournal('startup');   // only rows never learned
  saveNow();

  every(1000, tick);
  if(CONFIG.worldEnabled && CONFIG.worldApiKey && DATA_DIR===CONFIG.dataDir){
    try {
      const {createScanner}=await import('./scanner.mjs');
      const {client}=await import('./world-forward.mjs');
      scanner=createScanner({api:client(CONFIG.worldApiKey),file:path.join(DATA_DIR,'scanner.sqlite'),
        cash:CONFIG.worldCashMint,signal:shadowSignal,
        onCall:({direction,worst,at,entry,exit})=>void notifyPhone({
          title:'BTC 15m '+(exit?'SCALP SELL ':entry?'Grade A SCALP BUY ':'Grade A ')+direction,
          body:exit?'World bid '+(exit*100).toFixed(2)+'c at '+new Date(at).toISOString().slice(11,19)+' UTC. Check bid before selling if holding.':'World $1 quote up to '+(worst*100).toFixed(2)+'c at '+new Date(at).toISOString().slice(11,19)+' UTC. Recheck price and time before manual entry.'
        }).catch(()=>{}),
        spot:()=>getCompositeUsdSpot()||lastClose()});
      every(1000,scanner.tick);
      every(1000,scanner.watch);
      every(60000,scanner.settle);
    } catch { console.warn('[scanner] initialization failed'); }
  }
  every(1000, () => sampleSpot());
  try {
    const {createBoard}=await import('./world-board.mjs');
    const marketBase=new URL(CONFIG.worldMarketsUrl);marketBase.search='';
    board=createBoard({fetchMarket:ticker=>fetchJson(new URL('market/'+encodeURIComponent(ticker),marketBase),
      {timeoutMs:3500,headers:WORLD_PROXY_HEADERS})});
    every(4000,board.tick);
    void board.tick();
  } catch { console.warn('[board] initialization failed'); }
  if(board)try {
    const {openHyper5,binanceKlines}=await import('./hyper5.mjs');
    const marketBase=new URL(CONFIG.worldMarketsUrl);marketBase.search='';
    hyper5=openHyper5({file:path.join(DATA_DIR,'hyper5-calls.ndjson'),markets:board.snapshot,
      klines:binanceKlines(url=>fetchJson(url,{timeoutMs:8000}),CONFIG.binanceVisionBase),
      fetchMarket:ticker=>fetchJson(new URL('market/'+encodeURIComponent(ticker),marketBase),
        {timeoutMs:4500,headers:WORLD_PROXY_HEADERS})});
    every(2000,hyper5.tick);
    every(15000,hyper5.settle);
  } catch { console.warn('[hyper5] initialization failed'); }
  if(CONFIG.worldEnabled)try {
    const {openSports}=await import('./sports.mjs');
    sports=openSports({file:path.join(DATA_DIR,'sports-calls.ndjson'),get:fetchJson,kalshiBase:CONFIG.kalshiBase,
      worldBase:new URL('./',CONFIG.worldMarketsUrl).href,worldHeaders:WORLD_PROXY_HEADERS});
    every(2000,sports.tick);
    every(15000,sports.settle);
  } catch { console.warn('[sports] initialization failed'); }
  if(CONFIG.worldEnabled)try {
    const {openCap70,worldQuote}=await import('./cap70.mjs');
    cap70=openCap70({file:path.join(DATA_DIR,'cap70-calls.ndjson'),btcFile:path.join(DATA_DIR,'btc70-markets.ndjson'),get:fetchJson,binanceBase:CONFIG.binanceVisionBase,
      worldBase:new URL('./',CONFIG.worldMarketsUrl).href,worldHeaders:WORLD_PROXY_HEADERS,
      ask:CONFIG.worldApiKey?worldQuote({get:fetchJson,key:CONFIG.worldApiKey,cash:CONFIG.worldCashMint,headers:WORLD_PROXY_HEADERS}):null});
    void cap70.start();
    every(1000,cap70.tick);
    every(15000,cap70.settle);
  } catch { console.warn('[cap70] initialization failed'); }
  // Automatic buyer. CAP70_BUYER: practice (default), off, or live. Live also needs WORLD_LIVE_OK=yes, set only once World has agreed to live orders from this key and place,
  // and a wallet. Until all three are there it only practises. It is separate from WORLD_AUTO_TRADE, which stays off.
  const buyerMode=envChoice('CAP70_BUYER','practice',['practice','off','live']);
  if(cap70&&CONFIG.worldApiKey&&buyerMode!=='off')try {
    const {openBuyer}=await import('./cap70-buyer.mjs');
    buyer=openBuyer({file:path.join(DATA_DIR,'cap70-buys.ndjson'),cap70,key:CONFIG.worldApiKey,get:fetchJson,Socket:WsLib||globalThis.WebSocket,rpc:CONFIG.solanaRpcUrl,
      worldBase:new URL('./',CONFIG.worldMarketsUrl).href,worldHeaders:WORLD_PROXY_HEADERS,want:buyerMode,agreed:envBool('WORLD_LIVE_OK',false),
      wallet:worldKeypair?{address:worldKeypair.pubKeyBase58,sign:bytes=>crypto.sign(null,bytes,worldKeypair.privKey)}:null,funds:async()=>{const b=await fetchWorldWalletBalances({force:true});return b.error?null:b},
      onBuy:c=>void notifyPhone({title:'Bought $1 of '+c.coin+' '+c.side,body:c.id+' for '+(100*c.paid/c.got).toFixed(1)+'c a share',tags:'zap'}).catch(()=>{})});
    buyer.start();
    every(1000,buyer.tick);
    every(300,buyer.stock);
    every(15000,buyer.settle);
    every(60000,buyer.count);
    every(600000,buyer.rehearse);
    setTimeout(buyer.rehearse,90000).unref();
  } catch { console.warn('[buyer] initialization failed'); }
  await startShadow();
  await startP5B();
  await startP6();
  await startQuotes();
  await startDiverge();
  if (envBool('WORLD_FORWARD_PAPER',false) && CONFIG.worldEnabled && !CONFIG.worldAutoTrade && DATA_DIR===CONFIG.dataDir) {
    try {
      const {startForward}=await import('./world-forward.mjs');
      forwardPaper=startForward({key:process.env.WORLD_API_KEY?.trim(),dir:DATA_DIR,autoTrade:CONFIG.worldAutoTrade,continuous:true});
    } catch { console.warn('[world-forward] unavailable, check paper configuration'); }
  }
  every(3000, pollKalshi);
  every(20000, refreshWorldMarkets);
  every(60000, () => refreshBars(state.bars1m.length < 350));
  every(10000, refreshBook);
  every(30000, () => { if (dirty) saveNow(); });
  every(60000, maybeTrain);
  every(300000, () => {
    const r = getRecordSummary();
    console.log(`[health] stale=${state.isStale} bars=${state.bars1m.length} trades=${state.wsTrades.length} ptb=${state.priceToBeat}(${state.ptbSource}) trained=${state.modelTrained} pending=${state.pendingSettles.length} record=${r.w}W-${r.l}L rss=${Math.round(process.memoryUsage().rss / 1e6)}MB`);
  });
  maybeTrain();   // in a worker: the tick, feeds and HTTP keep running

  const rec = getRecordSummary();
}

main().catch((err) => {
  console.error('[fatal]', (err && err.stack) || err);
  shutdown('fatal', 1);
});
