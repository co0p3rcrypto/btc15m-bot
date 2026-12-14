// Extracted verbatim from btc_15m_predictor_22.html (#quant-core-src)
'use strict';


    // --- NZ (Pacific/Auckland) time formatting --------------------------------
    const nzFmtHM = new Intl.DateTimeFormat('en-NZ', { timeZone: 'Pacific/Auckland', hour: '2-digit', minute: '2-digit', hour12: false });
    const nzFmtHMS = new Intl.DateTimeFormat('en-NZ', { timeZone: 'Pacific/Auckland', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    function fmtNZ(ms, withSec = false) {
      return (withSec ? nzFmtHMS : nzFmtHM).format(new Date(ms)).replace(/^24:/, '00:');
    }

    function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

    // -------------------------------------------------------------------------
    // ENTRY-GATE TIMING PARITY (pure; shared by live arming, chart markers and
    // the OOS A-gate). The live gate has always tightened its PTB-Z cushion and
    // its probability-conviction floor as the 15m window matures; the OOS gate
    // used a flat floor, which made the reported benchmark looser than the bot.
    // These helpers are the single source of truth for both paths.
    // -------------------------------------------------------------------------
    function gateTimeProgress(remMins) {
      const r = Number.isFinite(remMins) ? Math.max(0.35, remMins) : 7.5;
      return clamp((15 - r) / 15, 0, 1);
    }
    function gateDynamicZ(entryTiming, timeProgress) {
      const tp = clamp(Number.isFinite(timeProgress) ? timeProgress : 0, 0, 1);
      const extra = entryTiming === 'turbo' ? 0.12 : entryTiming === 'hyper' ? 0.25 : 0.55;
      return tp * extra;
    }
    // Live `minProbConviction` (percentage points above 50/50) as a 0-1 floor.
    function gateProbConvictionFloor(entryTiming, timeProgress, dp = 0) {
      const tp = clamp(Number.isFinite(timeProgress) ? timeProgress : 0, 0, 1);
      const isTurbo = entryTiming === 'turbo';
      const base = isTurbo ? 5 : 6;
      const span = isTurbo ? 4 : 10;
      const probAdj = (entryTiming === 'turbo' || entryTiming === 'hyper') ? -3
        : entryTiming === 'aggro' ? 0 : entryTiming === 'early' ? 1 : 3;
      const pct = Math.max(3, Math.round(base + tp * span) + probAdj) + (Number.isFinite(dp) ? dp * 100 : 0);
      return clamp(pct / 100, 0.03, 0.30);
    }

    // -------------------------------------------------------------------------
    // FRACTIONAL KELLY STAKE SIZING (pure). Sized for a small manual bankroll:
    // half-Kelly by default, capped at maxStakeFrac of the bankroll, priced off
    // the actual share cost (1-99c) and the same fee model as the OOS EV
    // (0.05 * c * (1-c) per $1 contract). Returns whole contracts only, so the
    // UI can show an executable order ("3 contracts · $1.80").
    //   edge per $1 contract = p - c - fee
    //   full Kelly f* = (p - c) / (1 - c)
    // -------------------------------------------------------------------------
    function kellyStake(opts) {
      const o = opts || {};
      const p = clamp(Number.isFinite(o.prob) ? o.prob : (Number.isFinite(o.probPct) ? o.probPct / 100 : 0.5), 0.01, 0.99);
      const priceCents = clamp(Math.round(Number.isFinite(o.priceCents) ? o.priceCents : 50), 1, 99);
      const c = priceCents / 100;
      const bankrollUsd = Math.max(1, Number.isFinite(o.bankrollUsd) ? o.bankrollUsd : 20);
      const feeRate = Number.isFinite(o.feeRate) ? o.feeRate : 0.05;
      const fee = feeRate * c * (1 - c);
      const edge = p - c - fee;
      const edgeCents = edge * 100;
      const fullKelly = Math.max(0, (p - c) / Math.max(1e-6, 1 - c));
      const fraction = clamp(Number.isFinite(o.fraction) ? o.fraction : 0.5, 0.05, 1);
      const maxStakeFrac = clamp(Number.isFinite(o.maxStakeFrac) ? o.maxStakeFrac : 0.10, 0.005, 0.5);
      const minEdgeCents = Number.isFinite(o.minEdgeCents) ? o.minEdgeCents : 0;
      const targetFrac = Math.min(fullKelly * fraction, maxStakeFrac);
      const budgetUsd = edgeCents > minEdgeCents ? bankrollUsd * targetFrac : 0;
      const contracts = Math.max(0, Math.floor(budgetUsd / c + 1e-9));
      const stakeUsd = +(contracts * c).toFixed(2);
      const evUsd = +(contracts * edge).toFixed(2);
      return {
        priceCents, bankrollUsd, edgeCents: +edgeCents.toFixed(2),
        fullKelly: +fullKelly.toFixed(4), fraction, targetFrac: +(contracts ? stakeUsd / bankrollUsd : 0).toFixed(4),
        contracts, stakeUsd, evUsd,
        viable: contracts > 0 && edgeCents > minEdgeCents,
      };
    }


    function normCDF(x) {
      const t = 1 / (1 + 0.2316419 * Math.abs(x));
      const d = 0.3989423 * Math.exp(-x * x / 2);
      const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
      return x > 0 ? 1 - p : p;
    }

    // --- Technical analysis primitives ----------------------------------------
    function calcEMA(values, period) {
      if (!values.length) return [];
      const k = 2 / (period + 1);
      const out = [values[0]];
      for (let i = 1; i < values.length; i++) out.push(values[i] * k + out[i - 1] * (1 - k));
      return out;
    }

    function calcRSI(closes, period = 14) {
      if (closes.length <= period) return 50;
      let gains = 0, losses = 0;
      for (let i = closes.length - period; i < closes.length; i++) {
        const diff = closes[i] - closes[i - 1];
        if (diff >= 0) gains += diff;
        else losses -= diff;
      }
      if (losses === 0) return 100;
      const rs = (gains / period) / (losses / period);
      return 100 - (100 / (1 + rs));
    }

    function calcRSISeries(closes, period = 14) {
      const n = closes.length;
      const out = new Array(n).fill(50);
      if (n <= period) return out;
      let avgGain = 0, avgLoss = 0;
      for (let i = 1; i <= period; i++) {
        const d = closes[i] - closes[i - 1];
        if (d >= 0) avgGain += d; else avgLoss -= d;
      }
      avgGain /= period;
      avgLoss /= period;
      out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
      for (let i = period + 1; i < n; i++) {
        const d = closes[i] - closes[i - 1];
        const g = d > 0 ? d : 0;
        const l = d < 0 ? -d : 0;
        avgGain = (avgGain * (period - 1) + g) / period;
        avgLoss = (avgLoss * (period - 1) + l) / period;
        out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
      }
      return out;
    }

    function computeVPVR(bars, endIdx, lookback = 60, numBins = 16) {
      const start = Math.max(0, endIdx - lookback + 1);
      let minP = Infinity, maxP = -Infinity;
      for (let i = start; i <= endIdx; i++) {
        if (bars[i].low < minP) minP = bars[i].low;
        if (bars[i].high > maxP) maxP = bars[i].high;
      }
      const curClose = bars[endIdx].close;
      if (!Number.isFinite(minP) || !Number.isFinite(maxP) || maxP <= minP) {
        return { pocPrice: curClose, vpvrSupport: curClose, vpvrResistance: curClose };
      }
      const step = (maxP - minP) / numBins;
      const bins = new Float64Array(numBins);
      for (let i = start; i <= endIdx; i++) {
        const b = bars[i];
        const bLo = Math.max(0, Math.floor((b.low - minP) / step));
        const bHi = Math.min(numBins - 1, Math.floor((b.high - minP) / step));
        const span = bHi - bLo + 1;
        const share = (b.volume || 1) / span;
        for (let k = bLo; k <= bHi; k++) bins[k] += share;
      }
      let pocBin = 0;
      for (let k = 1; k < numBins; k++) if (bins[k] > bins[pocBin]) pocBin = k;
      const pocPrice = minP + (pocBin + 0.5) * step;

      let bestSupVol = -1, vpvrSupport = minP;
      let bestResVol = -1, vpvrResistance = maxP;
      for (let k = 0; k < numBins; k++) {
        const center = minP + (k + 0.5) * step;
        if (center <= curClose && bins[k] > bestSupVol) { bestSupVol = bins[k]; vpvrSupport = center; }
        if (center >= curClose && bins[k] > bestResVol) { bestResVol = bins[k]; vpvrResistance = center; }
      }
      return { pocPrice, vpvrSupport, vpvrResistance };
    }

    // --- Kaufman Efficiency Ratio & 5m realized ATR (pure, bars[0..idx]) ------
    function calcKaufmanER(bars, idx, n) {
      if (!bars || idx < n || n < 2) return 0.5;
      const net = Math.abs(bars[idx].close - bars[idx - n].close);
      let path = 0;
      for (let i = idx - n + 1; i <= idx; i++) {
        path += Math.abs(bars[i].close - bars[i - 1].close);
      }
      if (path <= 1e-9) return 0.5;
      return clamp(net / path, 0, 1);
    }

    // Realized 5-minute ATR aggregated from trailing 25 one-minute bars
    // (five 5m bars incl. true-range gaps). Falls back to sqrt-time scaling
    // when history is too short.
    function calcAtr5mFrom1m(bars, idx, atr1m) {
      const fallback = Math.max(atr1m * 2.2, atr1m * Math.sqrt(5));
      if (!bars || idx < 25) return fallback;
      let sum = 0, groups = 0;
      for (let g = 0; g < 5; g++) {
        const end = idx - g * 5;
        const start = end - 4;
        if (start - 1 < 0) break;
        let hi = -Infinity, lo = Infinity;
        for (let k = start; k <= end; k++) {
          if (bars[k].high > hi) hi = bars[k].high;
          if (bars[k].low < lo) lo = bars[k].low;
        }
        const prevClose = bars[start - 1].close;
        sum += Math.max(hi - lo, Math.abs(hi - prevClose), Math.abs(lo - prevClose));
        groups++;
      }
      if (!groups) return fallback;
      return Math.max(atr1m * 1.6, sum / groups);
    }

    // =========================================================================
    // REGIME-ADAPTIVE ENTRY GATE (pure; identical in live arming, chart
    // markers and Deep-Train OOS evaluation — strict parity).
    //   TREND  — require EMA structure + ER direction alignment (continuation)
    //   CHOP   — require a range edge / sweep / absorption (mean-reversion)
    //   EXPAND — require real-time taker-flow alignment (vol expansion)
    // Universal guards: anti-chase overextension (5m ATR), CVD divergence
    // against the call, and failed 3m ORB breakouts. Entry-timing profile
    // (hyper/aggro/early/late) weights the anti-chase tolerance.
    // =========================================================================
    function computeRegimeGate(feat, direction, entryTiming) {
      const regime = feat.regime || 'CHOP';
      const isLong = direction === 'LONG';
      const dirSign = isLong ? 1 : -1;
      const profMaxAdj = entryTiming === 'turbo' ? 0.6 : entryTiming === 'hyper' ? 0.4 : entryTiming === 'aggro' ? 0.2 : entryTiming === 'early' ? 0.0 : -0.4;
      const maxDistAtr5 = (regime === 'TREND' ? 4.0 : regime === 'EXPAND' ? 3.0 : 2.4) + profMaxAdj;
      const distAtr5 = (feat.distPtbAtr5 ?? 0) * dirSign;
      const stretchVwap = (feat.vwapDistAtr ?? 0) * dirSign;
      if (distAtr5 > maxDistAtr5 && stretchVwap > 1.8) return { armed: false, reason: 'Overextended ATR', regime };
      const cvdDiv = feat.cvdDiv ?? 0;
      if (isLong && cvdDiv <= -0.95) return { armed: false, reason: 'CVD Divergence', regime };
      if (!isLong && cvdDiv >= 0.95) return { armed: false, reason: 'CVD Divergence', regime };
      if (regime !== 'TREND') {
        const trapAgainst = (feat.orbTrapDir ?? 0) === -dirSign && Math.abs(feat.orbBias ?? 0) >= 0.7;
        if (trapAgainst) return { armed: false, reason: 'Failed 3m ORB', regime };
      }
      const chaseDir = (feat.chaseStretch ?? 0) * dirSign;
      const freshDir = (feat.freshness ?? 0) * dirSign;
      const cvdN5Dir = (feat.cvdN5 ?? 0) * dirSign;
      const cvdNormDir = (feat.cvdNorm ?? 0) * dirSign;
      const erTrendDir = (feat.erTrend ?? 0) * dirSign;
      if (regime === 'TREND') {
        const emaAligned = isLong ? feat.e9 > feat.e21 : feat.e9 < feat.e21;
        const erAligned = isLong ? (feat.erTrend ?? 0) > 0.05 : (feat.erTrend ?? 0) < -0.05;
        if (!emaAligned || !erAligned) return { armed: false, reason: 'No Trend Alignment', regime };
        if (entryTiming === 'hyper' && (cvdN5Dir < -0.08 || (feat.er15 ?? 0.5) < 0.22)) {
          return { armed: false, reason: 'Trend: Flow / ER Weak', regime };
        }
      } else if (regime === 'CHOP') {
        const turboChopFlow = entryTiming === 'turbo' && (((feat.cvdNorm ?? 0) * dirSign >= 0.20) || ((feat.orbBias ?? 0) * dirSign >= 0.45));
        const hasEdge = turboChopFlow || (isLong
          ? ((feat.posInRange ?? 0.5) <= 0.42 || (feat.sweepSignal ?? 0) === 1 || (feat.wickReject ?? 0) >= 0.75 || (feat.cvdAbsorption ?? 0) >= 0.6)
          : ((feat.posInRange ?? 0.5) >= 0.58 || (feat.sweepSignal ?? 0) === -1 || (feat.wickReject ?? 0) <= -0.75 || (feat.cvdAbsorption ?? 0) <= -0.6));
        if (!hasEdge) {
          return { armed: false, reason: (feat.er15 ?? 0.5) < 0.20 ? 'Low ER Chop' : 'Chop: No Range Edge', regime };
        }
      } else {
        const flowAligned = isLong ? (feat.cvdNorm ?? 0) > 0.10 : (feat.cvdNorm ?? 0) < -0.10;
        if (!flowAligned) return { armed: false, reason: 'Flow Misaligned', regime };
      }
      if (entryTiming === 'hyper' && chaseDir > 1.45 && freshDir < 0.10) {
        return { armed: false, reason: 'Late Chase / Exhausted', regime };
      }
      if (entryTiming === 'hyper' && !isLong && cvdN5Dir < -0.05 && cvdNormDir < -0.05 && erTrendDir < 0.18) {
        return { armed: false, reason: 'Short: Flow / ER Misaligned', regime };
      }
      if (entryTiming === 'hyper' && isLong && cvdN5Dir < 0.02 && cvdNormDir < 0.05) {
        return { armed: false, reason: 'Long: Flow / ER Misaligned', regime };
      }
      if (entryTiming === 'hyper' && regime === 'CHOP' && freshDir < 0.05) {
        return { armed: false, reason: 'Chop: Stale / Retraced Move', regime };
      }
      if (entryTiming === 'hyper' && regime === 'EXPAND' && cvdN5Dir < -0.05) {
        return { armed: false, reason: 'Expand: Flow Faded', regime };
      }
      return { armed: true, reason: null, regime };
    }

    // =========================================================================
    // SHARED FEATURE EXTRACTOR (100% identical in Training & Live Scoring)
    // Strictly accesses ONLY bars[0..idx] (zero future leakage).
    // cvdNormOverride: LIVE ONLY — raw signed taker CVD (BTC) over the trailing
    // 12 minutes from the Coinbase `matches` feed. It is normalized here by the
    // exact same formula (avgVol * 4) as the candle-flow proxy, so live
    // inference shares the training distribution. Pass null in
    // training/backtest.
    // cvdDivOverride: LIVE ONLY — raw signed taker CVD deltas (BTC) over the
    // trailing 1m / 5m / 15m from the Coinbase `matches` feed
    // ({ d1m, d5m, d15m }). Each delta is normalized here by the exact same
    // avgVol * (N/3) scale as the candle-flow proxy deltas, so the CVD
    // divergence / absorption features keep a shared distribution. Pass null
    // in training/backtest/chart markers.
    // =========================================================================
    // MULTI-TIMEFRAME SWING STRUCTURE (5m / 15m) — pure, bars[0..idx] only.
    // Aggregates the visible 1m bars into N-second bars, finds FRACTAL pivots
    // that are already CONFIRMED at idx (a pivot needs `conf` aggregated bars to
    // its right, so it can only be detected conf bars after it formed — strict
    // zero future leakage), then derives:
    //   mss   — Break of Structure: latest close trading through the most
    //           recent confirmed swing high (+) / low (-), ATR-scaled.
    //   sweep — Liquidity sweep: wick pierced a prior swing point but the close
    //           rejected back through it (bullish sweep of lows + / of highs -).
    //   hi/lo — nearest confirmed swing high / low prices (structure levels).
    // =========================================================================
    function computeSwingStructure(bars, idx, atr, tfSec, conf, maxPivots) {
      const lastTime = bars[idx].time;
      const startT = Math.floor(lastTime / tfSec) * tfSec - (maxPivots + conf + 6) * tfSec;
      const agg = [];
      let cur = null;
      for (let i = 0; i <= idx; i++) {
        const t = bars[i].time;
        if (t < startT) continue;
        const bucket = Math.floor(t / tfSec) * tfSec;
        if (!cur || cur.time !== bucket) {
          if (cur) agg.push(cur);
          cur = { time: bucket, open: bars[i].open, high: bars[i].high, low: bars[i].low, close: bars[i].close };
        } else {
          if (bars[i].high > cur.high) cur.high = bars[i].high;
          if (bars[i].low < cur.low) cur.low = bars[i].low;
          cur.close = bars[i].close;
        }
      }
      if (cur) agg.push(cur);
      const nA = agg.length;
      const pivotsHi = [], pivotsLo = [];
      // Confirmed fractal pivots only: j must have `conf` bars to its right
      // already inside bars[0..idx] (via aggregation) — never the future.
      for (let j = conf; j < nA - conf; j++) {
        let isHi = true, isLo = true;
        for (let k = 1; k <= conf; k++) {
          if (agg[j].high <= agg[j - k].high || agg[j].high <= agg[j + k].high) isHi = false;
          if (agg[j].low >= agg[j - k].low || agg[j].low >= agg[j + k].low) isLo = false;
          if (!isHi && !isLo) break;
        }
        if (isHi) pivotsHi.push(agg[j]);
        if (isLo) pivotsLo.push(agg[j]);
      }
      const lastBar = agg[nA - 1];
      const close = lastBar.close;
      let mss = 0, sweep = 0;
      const lastHi = pivotsHi.length ? pivotsHi[pivotsHi.length - 1] : null;
      const lastLo = pivotsLo.length ? pivotsLo[pivotsLo.length - 1] : null;
      if (lastHi && close > lastHi.high) mss += clamp((close - lastHi.high) / Math.max(1, atr), 0.4, 1.6);
      if (lastLo && close < lastLo.low) mss -= clamp((lastLo.low - close) / Math.max(1, atr), 0.4, 1.6);
      // Sweep: the most recent aggregated bar wicked through a PRIOR pivot
      // but closed back on the other side (failed break / stop-run).
      const recent = agg.slice(Math.max(0, nA - 3));
      for (const r of recent) {
        for (let p = pivotsHi.length - 1; p >= 0; p--) {
          if (pivotsHi[p].time >= r.time) continue;
          if (r.high > pivotsHi[p].high && r.close < pivotsHi[p].high) sweep = -1;
          break;
        }
        for (let p = pivotsLo.length - 1; p >= 0; p--) {
          if (pivotsLo[p].time >= r.time) continue;
          if (r.low < pivotsLo[p].low && r.close > pivotsLo[p].low) sweep = 1;
          break;
        }
      }
      let swingHi = null, swingLo = null;
      for (let p = pivotsHi.length - 1; p >= 0; p--) {
        if (pivotsHi[p].high > close) { swingHi = pivotsHi[p].high; break; }
      }
      for (let p = pivotsLo.length - 1; p >= 0; p--) {
        if (pivotsLo[p].low < close) { swingLo = pivotsLo[p].low; break; }
      }
      return {
        mss, sweep, swingHi, swingLo,
        nHi: pivotsHi.length, nLo: pivotsLo.length
      };
    }

    // Fair Value Gap (3-bar imbalance) proximity, strictly bars[0..idx].
    // Bullish FVG at i: bars[i-1].low > bars[i+1].high (gap-up displacement).
    // Bearish FVG at i: bars[i-1].high < bars[i+1].low. A gap is MITIGATED
    // once any later bar trades back through its midpoint; only unmitigated
    // gaps near the current close contribute. Returns a signed score:
    // + when an unmitigated bullish FVG sits just below price (support),
    // - when an unmitigated bearish FVG sits just above (resistance).
    function computeFvgProximity(bars, idx, atr) {
      let score = 0;
      const cur = bars[idx];
      for (let i = Math.max(1, idx - 30); i <= idx - 1; i++) {
        const a = bars[i - 1], c = bars[i + 1];
        if (!a || !c) continue;
        const bullGapTop = a.low, bullGapBot = c.high;
        const bearGapBot = a.high, bearGapTop = c.low;
        if (bullGapTop > bullGapBot && bullGapTop - bullGapBot > atr * 0.12) {
          const mid = (bullGapTop + bullGapBot) / 2;
          let mitigated = false;
          for (let k = i + 2; k <= idx; k++) if (bars[k].low <= mid) { mitigated = true; break; }
          if (!mitigated && cur.close >= bullGapBot && cur.close - bullGapBot < atr * 2) {
            score += 1 / (1 + Math.max(0, cur.close - bullGapBot) / Math.max(1, atr));
          }
        }
        if (bearGapTop > bearGapBot && bearGapTop - bearGapBot > atr * 0.12) {
          const mid = (bearGapTop + bearGapBot) / 2;
          let mitigated = false;
          for (let k = i + 2; k <= idx; k++) if (bars[k].high >= mid) { mitigated = true; break; }
          if (!mitigated && cur.close <= bearGapTop && bearGapTop - cur.close < atr * 2) {
            score -= 1 / (1 + Math.max(0, bearGapTop - cur.close) / Math.max(1, atr));
          }
        }
      }
      return clamp(score, -1.5, 1.5);
    }

    function computeSharedFeatures(bars, idx, ptb, remMins, obRatioOverride = null, cvdNormOverride = null, ema9Arr = null, ema21Arr = null, ema50Arr = null, rsiArr = null, cvdDivOverride = null) {
      if (!bars || idx < 24 || idx >= bars.length) return null;
      const cur = bars[idx];

      let e9, e9Prev3, e21, e50;
      if (ema9Arr && ema21Arr && ema50Arr) {
        e9 = ema9Arr[idx];
        e9Prev3 = ema9Arr[Math.max(0, idx - 3)];
        e21 = ema21Arr[idx];
        e50 = ema50Arr[idx];
      } else {
        const winStart = Math.max(0, idx - 80);
        const closes = [];
        for (let i = winStart; i <= idx; i++) closes.push(bars[i].close);
        const a9 = calcEMA(closes, 9);
        const a21 = calcEMA(closes, 21);
        const a50 = calcEMA(closes, 50);
        e9 = a9[a9.length - 1];
        e9Prev3 = a9[Math.max(0, a9.length - 4)];
        e21 = a21[a21.length - 1];
        e50 = a50[a50.length - 1];
      }

      // 24-bar local VWAP, support, resistance, avg volume
      let pv24 = 0, v24 = 0, support = Infinity, resistance = -Infinity;
      for (let i = idx - 23; i <= idx; i++) {
        const b = bars[i];
        pv24 += ((b.high + b.low + b.close) / 3) * b.volume;
        v24 += b.volume;
        if (b.low < support) support = b.low;
        if (b.high > resistance) resistance = b.high;
      }
      const vwap = v24 > 0 ? pv24 / v24 : cur.close;
      const avgVol = Math.max(0.01, v24 / 24);
      const posInRange = (cur.close - support) / Math.max(1, resistance - support);

      // Intraday session VWAP (up to trailing 180 bars from 0..idx)
      const sessStart = Math.max(0, idx - 179);
      let pvSess = 0, vSess = 0;
      for (let i = sessStart; i <= idx; i++) {
        const b = bars[i];
        pvSess += ((b.high + b.low + b.close) / 3) * b.volume;
        vSess += b.volume;
      }
      const sessionVwap = vSess > 0 ? pvSess / vSess : vwap;

      // RSI(14)
      let rsi;
      if (rsiArr) {
        rsi = rsiArr[idx];
      } else {
        const rsiStart = Math.max(0, idx - 30);
        const rc = [];
        for (let i = rsiStart; i <= idx; i++) rc.push(bars[i].close);
        rsi = calcRSI(rc, 14);
      }

      // ATR(14) on 1m bars
      let atrSum = 0;
      for (let i = idx - 13; i <= idx; i++) {
        const tr = Math.max(
          bars[i].high - bars[i].low,
          Math.abs(bars[i].high - bars[i - 1].close),
          Math.abs(bars[i].low - bars[i - 1].close)
        );
        atrSum += tr;
      }
      const atr1m = Math.max(6, atrSum / 14);
      const atr5m = calcAtr5mFrom1m(bars, idx, atr1m);

      // Realized volatility ratio (5m vs 20m baseline)
      let sumR5 = 0, sumR5Sq = 0;
      for (let i = idx - 4; i <= idx; i++) {
        const r = (bars[i].close - bars[i - 1].close) / Math.max(1, bars[i - 1].close);
        sumR5 += r; sumR5Sq += r * r;
      }
      const var5 = Math.max(0, sumR5Sq / 5 - (sumR5 / 5) ** 2);

      let sumR20 = 0, sumR20Sq = 0;
      for (let i = idx - 19; i <= idx; i++) {
        const r = (bars[i].close - bars[i - 1].close) / Math.max(1, bars[i - 1].close);
        sumR20 += r; sumR20Sq += r * r;
      }
      const var20 = Math.max(1e-12, sumR20Sq / 20 - (sumR20 / 20) ** 2);
      const volRatio = clamp(Math.sqrt(var5) / Math.sqrt(var20), 0.35, 2.5);

      // Bollinger Band (20, 2) %B & Squeeze Breakout
      let sum20 = 0;
      for (let i = idx - 19; i <= idx; i++) sum20 += bars[i].close;
      const mean20 = sum20 / 20;
      let sq20 = 0;
      for (let i = idx - 19; i <= idx; i++) sq20 += (bars[i].close - mean20) ** 2;
      const std20 = Math.max(0.5, Math.sqrt(sq20 / 20));
      const bbUpper = mean20 + 2 * std20;
      const bbLower = mean20 - 2 * std20;
      const bbPctB = clamp((cur.close - bbLower) / Math.max(1e-6, bbUpper - bbLower), -0.4, 1.4);
      const bbWidth = (4 * std20) / Math.max(1, mean20);

      const bwLook = Math.min(20, idx - 19);
      let bwSum = bbWidth, bwCount = 1;
      for (let k = 1; k <= bwLook; k++) {
        const j = idx - k;
        if (j < 19) break;
        let s = 0;
        for (let m = j - 19; m <= j; m++) s += bars[m].close;
        const mn = s / 20;
        let v = 0;
        for (let m = j - 19; m <= j; m++) v += (bars[m].close - mn) ** 2;
        bwSum += (4 * Math.sqrt(v / 20)) / Math.max(1, mn);
        bwCount++;
      }
      const avgBbWidth = bwSum / bwCount;
      const bbSqueezeRatio = clamp(bbWidth / Math.max(1e-6, avgBbWidth), 0.35, 2.5);
      let squeezeBreakout = 0;
      if (bbSqueezeRatio < 1.05 && cur.volume > avgVol * 1.05) {
        if (bbPctB > 0.88 && cur.close > cur.open) squeezeBreakout = 1;
        else if (bbPctB < 0.12 && cur.close < cur.open) squeezeBreakout = -1;
      }

      // Kaufman Efficiency Ratio (15m / 30m lookbacks) + regime classification
      const er15 = calcKaufmanER(bars, idx, 15);
      const er30 = idx >= 30 ? calcKaufmanER(bars, idx, 30) : er15;
      const net15Atr = clamp((cur.close - bars[idx - 15].close) / Math.max(1, atr1m * 2), -3, 3);
      const erTrend = clamp(er15 * net15Atr, -2.5, 2.5);
      let regime = 'CHOP';
      if (volRatio >= 1.5 || bbSqueezeRatio >= 1.35) regime = 'EXPAND';
      else if ((er30 >= 0.34 && er15 >= 0.26) || er30 >= 0.44) regime = 'TREND';

      // Microstructure: Wick-to-body rejection at swing highs/lows
      const barRng = Math.max(0.01, cur.high - cur.low);
      const closePos = (cur.close - cur.low) / barRng;
      const lowerWickRatio = (Math.min(cur.open, cur.close) - cur.low) / barRng;
      const upperWickRatio = (cur.high - Math.max(cur.open, cur.close)) / barRng;
      let wickReject = (lowerWickRatio - upperWickRatio) * 0.6;
      if (cur.low <= support + atr1m * 0.45 && lowerWickRatio >= 0.38 && closePos >= 0.48) {
        wickReject = clamp(lowerWickRatio * 2.4, 0.5, 2.0);
      } else if (cur.high >= resistance - atr1m * 0.45 && upperWickRatio >= 0.38 && closePos <= 0.52) {
        wickReject = -clamp(upperWickRatio * 2.4, 0.5, 2.0);
      } else {
        wickReject = clamp(wickReject, -1.5, 1.5);
      }

      // ---------------------------------------------------------------------
      // 3-Minute Opening Range Breakout + liquidity sweep / trap detection.
      // Strictly bars[0..idx]: scans only the current 15m window (and the
      // prior window's high/low) already visible at idx.
      // ---------------------------------------------------------------------
      const wStartSec = Math.floor(cur.time / 900) * 900;
      let winHi = cur.high, winLo = cur.low;
      let orHigh = -Infinity, orLow = Infinity, orBars = 0;
      if (cur.time < wStartSec + 180) { orHigh = cur.high; orLow = cur.low; orBars = 1; }
      let prevWinHigh = -Infinity, prevWinLow = Infinity;
      for (let j = idx - 1; j >= 0; j--) {
        const t = bars[j].time;
        if (t < wStartSec) {
          if (t >= wStartSec - 900) {
            prevWinHigh = Math.max(prevWinHigh, bars[j].high);
            prevWinLow = Math.min(prevWinLow, bars[j].low);
            continue;
          }
          break;
        }
        winHi = Math.max(winHi, bars[j].high);
        winLo = Math.min(winLo, bars[j].low);
        if (t < wStartSec + 180) {
          orHigh = Math.max(orHigh, bars[j].high);
          orLow = Math.min(orLow, bars[j].low);
          orBars++;
        }
      }
      const orbReady = orBars >= 2;
      let orbBias = 0, orbTrapDir = 0, orbContDir = 0, sweepSignal = 0;
      if (orbReady) {
        const breakEps = atr1m * 0.05;
        const upBreakSeen = winHi > orHigh + breakEps;
        const dnBreakSeen = winLo < orLow - breakEps;
        if (upBreakSeen) {
          if (cur.close > orHigh + breakEps) {
            orbContDir = 1;
            orbBias += clamp((cur.close - orHigh) / Math.max(1, atr1m * 0.8), 0.3, 1.6);
          } else {
            orbTrapDir = -1;
            orbBias -= clamp((orHigh - cur.close) / Math.max(1, atr1m * 0.8), 0.3, 1.6);
          }
        }
        if (dnBreakSeen) {
          if (cur.close < orLow - breakEps) {
            orbContDir = -1;
            orbBias -= clamp((orLow - cur.close) / Math.max(1, atr1m * 0.8), 0.3, 1.6);
          } else if (orbTrapDir === 0) {
            orbTrapDir = 1;
            orbBias += clamp((cur.close - orLow) / Math.max(1, atr1m * 0.8), 0.3, 1.6);
          }
        }
        // Liquidity sweep: wick through the prior 15m / opening-range
        // extremes, then close back through the swept level (failed break).
        const keyLow = Math.min(orLow, Number.isFinite(prevWinLow) ? prevWinLow : orLow);
        const keyHigh = Math.max(orHigh, Number.isFinite(prevWinHigh) ? prevWinHigh : orHigh);
        const sweptLow = winLo <= keyLow - atr1m * 0.15;
        const reclaimedLow = cur.close > keyLow + atr1m * 0.05;
        const sweptHigh = winHi >= keyHigh + atr1m * 0.15;
        const reclaimedHigh = cur.close < keyHigh - atr1m * 0.05;
        if (sweptLow && reclaimedLow && cur.close >= cur.open) sweepSignal = 1;
        else if (sweptHigh && reclaimedHigh && cur.close <= cur.open) sweepSignal = -1;
        if (sweepSignal === 1) orbBias += 0.8;
        else if (sweepSignal === -1) orbBias -= 0.8;
        orbBias = clamp(orbBias, -2, 2);
      }

      // 3-bar / 5-bar acceleration vs exhaustion
      const ret3 = (cur.close - bars[idx - 3].close) / atr1m;
      const ret5 = (cur.close - bars[idx - 5].close) / atr1m;
      const prev2 = (bars[idx - 3].close - bars[idx - 5].close) / atr1m;
      let accel = clamp(ret3 - prev2 * 1.35, -3.0, 3.0);
      const b1 = bars[idx - 1], b2 = bars[idx - 2];
      const threeGreen = cur.close > cur.open && b1.close > b1.open && b2.close > b2.open;
      const threeRed = cur.close < cur.open && b1.close < b1.open && b2.close < b2.open;
      const curBody = Math.abs(cur.close - cur.open);
      const prevBody = Math.abs(b1.close - b1.open);
      if (threeGreen && ret5 > 2.4 && curBody < prevBody * 0.7 && rsi > 66) accel = Math.min(accel, -0.6);
      else if (threeRed && ret5 < -2.4 && curBody < prevBody * 0.7 && rsi < 34) accel = Math.max(accel, 0.6);

      // Dynamic VPVR-lite Support/Resistance proximity
      const vpvr = computeVPVR(bars, idx, 60, 16);
      const srSpan = Math.max(atr1m * 2, vpvr.vpvrResistance - vpvr.vpvrSupport);
      const srProximity = clamp(((cur.close - vpvr.vpvrSupport) - (vpvr.vpvrResistance - cur.close)) / srSpan, -1.5, 1.5);
      const pocDistAtr = clamp((cur.close - vpvr.pocPrice) / (atr1m * 3.0), -2.5, 2.5);

      // Time-remaining interaction
      const safeRem = Math.max(0.35, remMins);
      const timeProgress = clamp((15 - safeRem) / 15, 0, 1);
      const regimePhase = safeRem > 10 ? 'Early' : safeRem > 4 ? 'Mid' : 'Late';
      const expectedMove = Math.max(8, atr1m * Math.sqrt(safeRem) * 0.92);
      const ptbZ = clamp((cur.close - ptb) / expectedMove, -3.0, 3.0);

      // Volatility-normalized distances & anti-chase stretch (1m / 5m ATR)
      const distPtbAtr1 = clamp((cur.close - ptb) / Math.max(1, atr1m), -12, 12);
      const distPtbAtr5 = clamp((cur.close - ptb) / Math.max(1, atr5m), -12, 12);
      const distVwapAtr5 = clamp((cur.close - sessionVwap) / Math.max(1, atr5m), -12, 12);
      const chaseStretch = clamp(Math.abs(cur.close - ptb) / Math.max(1, atr5m) - 1.1, 0, 2.5) * (cur.close >= ptb ? 1 : -1);

      // Normalized candle-flow CVD over last 12 1m bars (training + live fallback).
      // Live taker flow override is normalized by the exact same scale here.
      // v11: per-bar taker delta. Real Binance taker flow (2·takerBuyVol −
      // volume) when the bar carries a finite takerBuyVol; otherwise the exact
      // v10 close-direction candle approximation. Same [−volume, +volume] range.
      const barDelta = (b) => (Number.isFinite(b.takerBuyVol)
        ? (2 * b.takerBuyVol - b.volume)
        : ((b.close - b.open) / Math.max(0.01, b.high - b.low)) * b.volume);
      let cvdRaw = 0;
      for (let i = idx - 11; i <= idx; i++) cvdRaw += barDelta(bars[i]);
      if (cvdNormOverride !== null && Number.isFinite(cvdNormOverride)) {
        cvdRaw = cvdNormOverride;
      }
      const cvdNorm = clamp(cvdRaw / (avgVol * 4), -3, 3);
      const obRatio = obRatioOverride !== null ? obRatioOverride : (0.5 + clamp(cvdNorm * 0.08, -0.18, 0.18));

      // ---------------------------------------------------------------------
      // Multi-window taker-flow deltas for real-time CVD divergence &
      // absorption: candle-flow proxy by default (training + chart markers),
      // replaced by the live Coinbase `matches` CVD deltas via cvdDivOverride.
      // Each delta is normalized by the exact same avgVol * (N/3) scale so
      // live inference shares the proxy distribution (strict parity).
      // ---------------------------------------------------------------------
      let flowRaw1 = 0, flowRaw5 = 0, flowRaw15 = 0;
      for (let i = idx - 14; i <= idx; i++) {
        const ff = barDelta(bars[i]);
        if (i >= idx) flowRaw1 += ff;
        if (i >= idx - 4) flowRaw5 += ff;
        flowRaw15 += ff;
      }
      if (cvdDivOverride && Number.isFinite(cvdDivOverride.d1m) && Number.isFinite(cvdDivOverride.d5m) && Number.isFinite(cvdDivOverride.d15m)) {
        flowRaw1 = cvdDivOverride.d1m;
        flowRaw5 = cvdDivOverride.d5m;
        flowRaw15 = cvdDivOverride.d15m;
      }
      const cvdN1 = clamp(flowRaw1 / Math.max(0.01, avgVol / 3), -3, 3);
      const cvdN5 = clamp(flowRaw5 / Math.max(0.01, avgVol * 5 / 3), -3, 3);
      const cvdN15 = clamp(flowRaw15 / Math.max(0.01, avgVol * 5), -3, 3);
      const slope1 = (cur.close - bars[idx - 1].close) / Math.max(1, atr1m);
      const slope5 = (cur.close - bars[idx - 5].close) / Math.max(1, atr1m);
      const slope15 = (cur.close - bars[idx - 15].close) / Math.max(1, atr1m);
      let div1 = 0, div5 = 0, div15 = 0;
      if (slope1 > 0.25 && cvdN1 < -0.35) div1 = -0.5;
      else if (slope1 < -0.25 && cvdN1 > 0.35) div1 = 0.5;
      if (slope5 > 0.6 && cvdN5 < -0.25) div5 = -(0.6 + Math.min(1.2, slope5 * 0.35));
      else if (slope5 < -0.6 && cvdN5 > 0.25) div5 = 0.6 + Math.min(1.2, -slope5 * 0.35);
      if (slope15 > 1.0 && cvdN15 < -0.3) div15 = -(0.5 + Math.min(0.8, slope15 * 0.2));
      else if (slope15 < -1.0 && cvdN15 > 0.3) div15 = 0.5 + Math.min(0.8, -slope15 * 0.2);
      const cvdDiv = clamp(div1 * 0.35 + div5 + div15 * 0.6, -2, 2);
      // Passive limit-wall absorption: strong one-way taker flow with a flat
      // price → the passive side is absorbing the aggression (counter signal).
      let cvdAbsorption = 0;
      if (Math.abs(slope5) < 0.55 && Math.abs(cvdN5) > 0.85) {
        cvdAbsorption = -Math.sign(cvdN5) * clamp(Math.abs(cvdN5) - 0.4, 0.3, 1.5);
      }

      let reversals = 0;
      for (let i = idx - 13; i < idx; i++) {
        const d1 = bars[i].close - bars[i].open;
        const d2 = bars[i + 1].close - bars[i + 1].open;
        if ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) reversals++;
      }

      const vwapDistAtr = clamp((cur.close - sessionVwap) / (atr1m * 3.0), -3.0, 3.0);
      const ema21DistAtr = clamp((cur.close - e21) / (atr1m * 3.0), -3.0, 3.0);
      const ema50DistAtr = clamp((cur.close - e50) / (atr1m * 5.0), -3.0, 3.0);
      const emaSlopeNorm = clamp((e9 - e9Prev3) / atr1m, -2.5, 2.5);
      const bbSignal = clamp((bbPctB - 0.5) * 2.0 + squeezeBreakout * 0.75, -2.5, 2.5);
      const volMomentum = clamp((volRatio - 1.0) * Math.tanh(ret3 * 0.6), -2.0, 2.0);
      const accelEarly = clamp((accel * (1 - timeProgress * 0.55)) / 2.0, -2.0, 2.0);
      const vpvrBias = clamp(pocDistAtr * 0.55 + srProximity * 0.45, -2.0, 2.0);

      // ---------------------------------------------------------------------
      // INSTITUTIONAL MULTI-TIMEFRAME TA EXTENSIONS (all bars[0..idx] pure):
      // 5m/15m swing structure & MSS, session VWAP σ bands, FVG imbalance,
      // EMA ribbon compression / pullback entry, delta acceleration climax.
      // ---------------------------------------------------------------------
      // Session VWAP σ bands (±1σ / ±2σ) over the same trailing window as the
      // session VWAP — distinguishes healthy TREND band-walks from CHOP
      // +2σ exhaustion fades.
      let vwapVar = 0;
      for (let i = sessStart; i <= idx; i++) {
        const b = bars[i];
        const tp = (b.high + b.low + b.close) / 3;
        vwapVar += b.volume * (tp - sessionVwap) ** 2;
      }
      const vwapSigma = Math.max(atr1m * 0.4, vSess > 0 ? Math.sqrt(vwapVar / vSess) : atr1m);
      const vwapBandPos = clamp((cur.close - sessionVwap) / Math.max(1e-6, vwapSigma), -3.0, 3.0);
      let bandRegime = 0;
      if (regime === 'TREND') {
        // Band-walk: sustained 1σ+ excursion WITH directional efficiency is
        // continuation evidence in the walk direction.
        const dirAlign = Math.sign(vwapBandPos) === Math.sign(erTrend !== 0 ? erTrend : (cur.close - ptb));
        bandRegime = clamp(Math.sign(vwapBandPos) * Math.min(2.0, Math.max(0, Math.abs(vwapBandPos) - 0.7)) * (dirAlign ? 1 : 0.35), -2.0, 2.0);
      } else {
        // Mean-reversion: beyond ~+1σ in CHOP/EXPAND is fade evidence.
        bandRegime = clamp(-Math.sign(vwapBandPos) * Math.min(2.0, Math.max(0, Math.abs(vwapBandPos) - 0.8)), -2.0, 2.0);
      }

      // 5m / 15m confirmed swing structure: BOS + liquidity sweeps.
      const struct5 = computeSwingStructure(bars, idx, atr5m, 300, 2, 6);
      const struct15 = computeSwingStructure(bars, idx, atr5m, 900, 1, 5);
      const mssStruct = clamp(struct5.mss * 0.65 + struct15.mss * 0.35, -2.5, 2.5);
      const liqSweep = clamp(struct5.sweep + struct15.sweep * 0.5, -1.5, 1.5);
      const swingHiProxAtr = struct5.swingHi !== null ? clamp((struct5.swingHi - cur.close) / Math.max(1, atr5m), 0, 3) : 3;
      const swingLoProxAtr = struct5.swingLo !== null ? clamp((cur.close - struct5.swingLo) / Math.max(1, atr5m), 0, 3) : 3;

      // Unmitigated FVG / imbalance proximity near current price.
      const fvgProx = computeFvgProximity(bars, idx, atr1m);

      // EMA ribbon compression (spread normalized by ATR) & pullback entry
      // score: clean pullbacks into the 9/21 EMA or 3m ORB level in an
      // aligned trend vs chasing an extended candle.
      const emaSpreadAtr = clamp((Math.max(e9, e21, e50) - Math.min(e9, e21, e50)) / Math.max(1, atr1m), 0, 3);
      let pullbackScore = 0;
      if (e9 > e21) {
        if (cur.close >= e21 - atr1m * 0.4 && cur.close <= e9 + atr1m * 0.6) pullbackScore = clamp(1.2 - emaSpreadAtr * 0.25, 0.2, 1.2);
        else if (cur.close > e9 + atr1m * 1.2) pullbackScore = -1.0; // chasing extension
      } else if (e9 < e21) {
        if (cur.close <= e21 + atr1m * 0.4 && cur.close >= e9 - atr1m * 0.6) pullbackScore = clamp(-1.2 + emaSpreadAtr * 0.25, -1.2, -0.2);
        else if (cur.close < e9 - atr1m * 1.2) pullbackScore = 1.0;
      }
      if (orbReady && orbTrapDir === 0 && orbContDir !== 0) {
        const orbMid = (orHigh + orLow) / 2;
        if (Math.abs(cur.close - orbMid) < atr1m * 1.2) pullbackScore += orbContDir * 0.3;
      }
      pullbackScore = clamp(pullbackScore, -2.0, 2.0);

      // Delta acceleration vs exhaustion climax: 1m taker-flow rate against
      // the 5m rate, with a climax flip when an extended candle (2.2+ ATR)
      // stops being absorbed (decelerating delta = exhaustion).
      const deltaAccelRaw = cvdN1 - cvdN5 / 5;
      let climax = 0;
      if (ret5 > 2.2 && deltaAccelRaw < -0.25) climax = -1.0;
      else if (ret5 < -2.2 && deltaAccelRaw > 0.25) climax = 1.0;
      const deltaClimax = clamp(deltaAccelRaw * 0.55 + climax * 0.8, -2.0, 2.0);

      // ---------------------------------------------------------------------
      // CHOP vs TREND SEPARATION (v7) — all strictly bars[0..idx] + the
      // window PTB (the window's own open, known at window start). These
      // separate a real early drive from a 12-minute mean-reversion fade:
      //   lnVR      — Lo–MacKinlay variance ratio VR(5) of trailing ≤40 1m
      //               log returns (ln; < 0 = mean-reverting tape, > 0 =
      //               persistent / trending tape).
      //   ac1       — lag-1 autocorrelation of those same 1m returns.
      //   winEff    — in-window efficiency since the PTB: signed net move /
      //               close-to-close path length (±1 = clean one-way drive,
      //               ~0 = noisy back-and-forth).
      //   ptbCrosses— number of 1m closes that crossed the PTB this window.
      //   freshness — signed share of the in-window excursion still held
      //               (±1 = sitting at the window extreme, 0 = fully
      //               retraced), scaled down when price hugs the PTB.
      //   htfTrend  — 60m Kaufman ER × sqrt-time-normalized 60m net move.
      //   tapeMR    — composite mean-reversion score (+ = fade-prone tape),
      //               used by the regime-aware CHOP gate and as the
      //               PTB-Z × tapeMR interaction feature for the IRLS leg.
      // ---------------------------------------------------------------------
      let lnVR = 0, ac1 = 0;
      const vrN = Math.min(40, idx - 6);
      if (vrN >= 15) {
        let m1 = 0;
        for (let i = idx - vrN + 1; i <= idx; i++) m1 += Math.log(Math.max(1e-9, bars[i].close) / Math.max(1e-9, bars[i - 1].close));
        m1 /= vrN;
        let v1 = 0, cov1 = 0, prevR = null;
        for (let i = idx - vrN + 1; i <= idx; i++) {
          const r = Math.log(Math.max(1e-9, bars[i].close) / Math.max(1e-9, bars[i - 1].close)) - m1;
          v1 += r * r;
          if (prevR !== null) cov1 += r * prevR;
          prevR = r;
        }
        let v5 = 0, n5 = 0;
        for (let i = idx - vrN + 5; i <= idx; i++) {
          const r5 = Math.log(Math.max(1e-9, bars[i].close) / Math.max(1e-9, bars[i - 5].close)) - 5 * m1;
          v5 += r5 * r5; n5++;
        }
        if (v1 > 1e-14 && n5 > 0) {
          lnVR = clamp(Math.log(Math.max(1e-6, (v5 / n5) / (5 * (v1 / vrN)))), -1.5, 1.5);
          ac1 = clamp(cov1 / v1, -1, 1);
        }
      }
      let wsIdx = idx;
      while (wsIdx > 0 && bars[wsIdx - 1].time >= wStartSec) wsIdx--;
      let winPath = Math.abs(bars[wsIdx].close - ptb);
      let ptbCrosses = 0;
      let prevSide = Math.sign(bars[wsIdx].close - ptb);
      for (let j = wsIdx + 1; j <= idx; j++) {
        winPath += Math.abs(bars[j].close - bars[j - 1].close);
        const sd = Math.sign(bars[j].close - ptb);
        if (sd !== 0) {
          if (prevSide !== 0 && sd !== prevSide) ptbCrosses++;
          prevSide = sd;
        }
      }
      const winEff = clamp((cur.close - ptb) / Math.max(atr1m * 0.25, winPath), -1, 1);
      let freshness = 0;
      if (cur.close > ptb) {
        const exc = Math.max(atr1m * 0.25, winHi - ptb);
        freshness = (1 - clamp((winHi - cur.close) / exc, 0, 1)) * clamp((cur.close - ptb) / Math.max(1, atr1m), 0, 1);
      } else if (cur.close < ptb) {
        const exc = Math.max(atr1m * 0.25, ptb - winLo);
        freshness = -(1 - clamp((cur.close - winLo) / exc, 0, 1)) * clamp((ptb - cur.close) / Math.max(1, atr1m), 0, 1);
      }
      const n60 = Math.min(60, idx - 1);
      const er60 = calcKaufmanER(bars, idx, n60);
      const net60 = (cur.close - bars[idx - n60].close) / Math.max(1, atr1m * Math.sqrt(n60));
      const htfTrend = clamp(er60 * net60 * 2, -2.5, 2.5);
      const tapeMR = clamp(-0.5 * (lnVR / 0.35) - 0.5 * (ac1 / 0.16) + 0.15 * (ptbCrosses - 1) - (er15 - 0.3) * 1.5, -2.5, 2.5);
      const ptbZxMR = clamp(ptbZ * tapeMR, -5, 5);

      // ---------------------------------------------------------------------
      // v11 TRUE 1h / 4h HIGHER-TIMEFRAME CONTEXT (strictly bars[0..idx]).
      //   htf1hBias — 1m bars aggregated into clock-aligned 1h bars (the
      //               current hour is the partial bar visible at idx; nothing
      //               after idx is read). EMA(8) − EMA(21) of the 1h closes,
      //               normalized by the 1h ATR(14). Up to 72 trailing hours.
      //   htf4hPos  — close position inside the trailing 240-bar (4h)
      //               high–low range, centered: −1 = at the 4h low, +1 = high.
      // ---------------------------------------------------------------------
      let htf1hBias = 0;
      {
        const hStart = Math.max(1, idx - 72 * 60);
        const hb = [];
        let curH = null;
        for (let i = hStart; i <= idx; i++) {
          const b = bars[i];
          const hk = Math.floor(b.time / 3600) * 3600;
          if (!curH || curH.t !== hk) {
            if (curH) hb.push(curH);
            curH = { t: hk, h: b.high, l: b.low, c: b.close, pc: bars[i - 1].close };
          } else {
            if (b.high > curH.h) curH.h = b.high;
            if (b.low < curH.l) curH.l = b.low;
            curH.c = b.close;
          }
        }
        if (curH) hb.push(curH);
        if (hb.length >= 3) {
          const kf = 2 / 9, ks = 2 / 22;
          let ef = hb[0].c, es = hb[0].c;
          for (let k = 1; k < hb.length; k++) { ef = hb[k].c * kf + ef * (1 - kf); es = hb[k].c * ks + es * (1 - ks); }
          let trSum = 0, trN = 0;
          for (let k = Math.max(0, hb.length - 14); k < hb.length; k++) {
            const x = hb[k];
            trSum += Math.max(x.h - x.l, Math.abs(x.h - x.pc), Math.abs(x.l - x.pc));
            trN++;
          }
          const atr1h = Math.max(atr1m * 2, trSum / Math.max(1, trN));
          htf1hBias = clamp((ef - es) / atr1h, -3, 3);
        }
      }
      let htf4hPos = 0;
      {
        let hi4 = -Infinity, lo4 = Infinity;
        for (let i = Math.max(0, idx - 239); i <= idx; i++) {
          if (bars[i].high > hi4) hi4 = bars[i].high;
          if (bars[i].low < lo4) lo4 = bars[i].low;
        }
        if (hi4 > lo4) htf4hPos = clamp(2 * (cur.close - lo4) / (hi4 - lo4) - 1, -1, 1);
      }

      const contFeatures = [
        ptbZ,
        ptbZ * timeProgress,
        vwapDistAtr,
        ema21DistAtr,
        ema50DistAtr,
        bbSignal,
        volMomentum,
        accelEarly,
        wickReject,
        vpvrBias,
        erTrend,
        orbBias,
        cvdDiv,
        chaseStretch,
        mssStruct,
        liqSweep,
        swingHiProxAtr,
        swingLoProxAtr,
        vwapBandPos,
        bandRegime,
        fvgProx,
        emaSpreadAtr,
        pullbackScore,
        deltaClimax,
        lnVR,
        ac1,
        ptbZxMR,
        winEff,
        freshness,
        htfTrend,
        htf1hBias,
        htf4hPos
      ];

      const ptbVoteThresh = safeRem > 10 ? 0.35 : safeRem > 4 ? 0.22 : 0.16;
      const confluences = [
        { name: 'EMA 9/21 Trend', vote: (e9 > e21 * 1.00015 && emaSlopeNorm > -0.25) ? 1 : ((e9 < e21 * 0.99985 && emaSlopeNorm < 0.25) ? -1 : 0) },
        { name: 'VWAP Stretch', vote: (cur.close - sessionVwap) > atr1m * 0.35 ? 1 : ((sessionVwap - cur.close) > atr1m * 0.35 ? -1 : 0) },
        { name: 'RSI Extremes', vote: rsi > 55 ? 1 : (rsi < 45 ? -1 : 0) },
        { name: 'Orderbook Lean', vote: obRatio > 0.53 ? 1 : (obRatio < 0.47 ? -1 : 0) },
        { name: 'CVD Taker Flow', vote: cvdNorm > 0.25 ? 1 : (cvdNorm < -0.25 ? -1 : 0) },
        { name: 'Candle & Wick', vote: (closePos > 0.62 || wickReject > 0.65) ? 1 : ((closePos < 0.38 || wickReject < -0.65) ? -1 : 0) },
        { name: 'Price vs PTB', vote: ptbZ > ptbVoteThresh ? 1 : (ptbZ < -ptbVoteThresh ? -1 : 0) },
        { name: 'BB %B / Squeeze', vote: squeezeBreakout !== 0 ? squeezeBreakout : (bbPctB > 0.66 ? 1 : (bbPctB < 0.34 ? -1 : 0)) },
        { name: 'Vol Regime', vote: (cur.volume > avgVol * 1.15 || volRatio > 1.15) ? (cur.close >= cur.open ? 1 : -1) : 0 },
        { name: 'VPVR S/R Sweep', vote: ((wickReject >= 0.65 && cur.low <= Math.max(support, vpvr.vpvrSupport) + atr1m * 0.45) || (cur.close > vpvr.pocPrice + atr1m * 0.35 && cur.close > vpvr.vpvrSupport)) ? 1 : (((wickReject <= -0.65 && cur.high >= Math.min(resistance, vpvr.vpvrResistance) - atr1m * 0.45) || (cur.close < vpvr.pocPrice - atr1m * 0.35 && cur.close < vpvr.vpvrResistance)) ? -1 : 0) },
        { name: 'Accel / Exhaust', vote: accel > 0.45 ? 1 : (accel < -0.45 ? -1 : 0) },
        { name: 'ER Efficiency', vote: erTrend > 0.40 ? 1 : (erTrend < -0.40 ? -1 : 0) },
        { name: '3m ORB / Sweep', vote: sweepSignal !== 0 ? sweepSignal : (orbBias > 0.55 ? 1 : (orbBias < -0.55 ? -1 : 0)) },
        { name: 'CVD Divergence', vote: cvdDiv > 0.55 ? 1 : (cvdDiv < -0.55 ? -1 : 0) },
        { name: 'Absorption / Wall', vote: cvdAbsorption > 0.45 ? 1 : (cvdAbsorption < -0.45 ? -1 : 0) }
      ];

      return {
        cur, e9, e21, e50, vwap, sessionVwap, rsi, support, resistance,
        vpvrSupport: vpvr.vpvrSupport, vpvrResistance: vpvr.vpvrResistance, pocPrice: vpvr.pocPrice,
        posInRange, atr1m, atr5m, ptbZ, vwapDistAtr, ema21DistAtr, ema50DistAtr,
        cvdNorm, obRatio, reversals, volRatio, bbPctB, bbSqueezeRatio, squeezeBreakout,
        wickReject, accel, ret3, ret5, regimePhase, timeProgress, confluences,
        votes: confluences.map(x => x.vote),
        contFeatures,
        aboveEma50: cur.close > e50,
        er15, er30, erTrend, regime,
        distPtbAtr1, distPtbAtr5, distVwapAtr5, chaseStretch,
        orbHigh: orbReady ? orHigh : cur.high, orbLow: orbReady ? orLow : cur.low, orBars, orbReady,
        prevWinHigh: Number.isFinite(prevWinHigh) ? prevWinHigh : cur.high,
        prevWinLow: Number.isFinite(prevWinLow) ? prevWinLow : cur.low,
        orbBias, orbTrapDir, orbContDir, sweepSignal,
        cvdDiv, cvdAbsorption, cvdN1, cvdN5, cvdN15,
        vwapSigma, vwapBandPos, bandRegime,
        mssStruct, liqSweep, swingHi: struct5.swingHi, swingLo: struct5.swingLo,
        swingHiProxAtr, swingLoProxAtr, fvgProx,
        emaSpreadAtr, pullbackScore, deltaClimax,
        swingHi5: struct5.swingHi, swingLo5: struct5.swingLo,
        lnVR, ac1, winEff, ptbCrosses, freshness, htfTrend, tapeMR,
        htf1hBias, htf4hPos
      };
    }

    function standardizeFeatures(contFeatures, featMean, featStd) {
      const out = new Array(contFeatures.length);
      for (let i = 0; i < contFeatures.length; i++) {
        const std = featStd[i] && featStd[i] > 1e-5 ? featStd[i] : 1.0;
        const mean = featMean[i] || 0;
        out[i] = clamp((contFeatures[i] - mean) / std, -3.5, 3.5);
      }
      return out;
    }

    function solveLinearSystem(A, b) {
      const n = b.length;
      const M = A.map((row, i) => [...row, b[i]]);
      for (let col = 0; col < n; col++) {
        let pivot = col, maxVal = Math.abs(M[col][col]);
        for (let row = col + 1; row < n; row++) {
          const val = Math.abs(M[row][col]);
          if (val > maxVal) { maxVal = val; pivot = row; }
        }
        if (pivot !== col) { const tmp = M[col]; M[col] = M[pivot]; M[pivot] = tmp; }
        const diag = Math.abs(M[col][col]) < 1e-8 ? 1e-8 : M[col][col];
        for (let row = col + 1; row < n; row++) {
          const factor = M[row][col] / diag;
          for (let k = col; k <= n; k++) M[row][k] -= factor * M[col][k];
        }
      }
      const x = new Array(n).fill(0);
      for (let i = n - 1; i >= 0; i--) {
        let sum = M[i][n];
        for (let j = i + 1; j < n; j++) sum -= M[i][j] * x[j];
        const diag = Math.abs(M[i][i]) < 1e-8 ? 1e-8 : M[i][i];
        x[i] = sum / diag;
      }
      return x;
    }

    // regime (optional, v11): 'CHOP' samples use model.plattChop when the
    // trained model carries one; everything else uses the global Platt pair.
    function scoreFeaturesProb(votes, contFeatures, model, regime) {
      const wVotes = model.weights || [];
      const wCont = model.contWeights || [];
      const mean = model.featMean || [];
      const std = model.featStd || [];
      let rawZ = model.bias || 0;
      const nVotes = Math.min(votes ? votes.length : 11, 24);
      for (let i = 0; i < nVotes; i++) rawZ += (votes[i] || 0) * 0.20 * (wVotes[i] ?? 0);
      if (wCont.length && contFeatures && contFeatures.length) {
        const zc = standardizeFeatures(contFeatures, mean, std);
        for (let j = 0; j < wCont.length; j++) rawZ += zc[j] * (wCont[j] || 0);
      } else if (contFeatures && contFeatures.length) {
        rawZ += (contFeatures[0] || 0) * 0.9;
      }
      // ---------------------------------------------------------------------
      // Non-linear ensemble blend: GBDT log-odds (alpha) + IRLS log-odds
      // (1 - alpha), then Platt calibration on the blended log-odds. When no
      // GBDT is trained (fresh boot / reset / pre-Deep-Train) the terminal
      // falls back to the pure linear IRLS path — bit-identical legacy
      // behaviour.
      // ---------------------------------------------------------------------
      let blendZ = rawZ;
      const gbdt = model.gbdt;
      const alpha = model.blendAlpha;
      if (gbdt && Array.isArray(gbdt.trees) && gbdt.trees.length && Number.isFinite(alpha) && alpha > 0) {
        const zG = gbdtPredictLogit(gbdt, votes, contFeatures);
        const a = clamp(alpha, 0, 1);
        blendZ = a * zG + (1 - a) * rawZ;
      }
      // <= 70c decision-zone calibration: low-conviction calls (the only ones
      // that can quote at/below the 70c share cap) get their own Platt pair,
      // fit on the same pooled out-of-fold logits restricted to |z| <= 0.85
      // (p in roughly 30-70%). Falls back to the regime/global pair when the
      // model predates it or the OOF subset was too small.
      const cheap = (model.plattCheap && Number.isFinite(model.plattCheap.a) && Number.isFinite(model.plattCheap.b) && Math.abs(blendZ) <= 0.85)
        ? model.plattCheap : null;
      const pc = cheap ? null
        : (regime === 'CHOP' && model.plattChop && Number.isFinite(model.plattChop.a) && Number.isFinite(model.plattChop.b)) ? model.plattChop : null;
      const cal = cheap || pc || null;
      const calZ = clamp(cal ? cal.a * blendZ + cal.b
        : (model.plattA ?? 1.0) * blendZ + (model.plattB ?? 0.0), -10, 10);
      return { rawZ: blendZ, prob: 1 / (1 + Math.exp(-calZ)) };
    }

    // Full L2-Regularized IRLS (Newton-Raphson over 15 votes + 32 standardized
    // continuous features + bias). `weights` (optional, one per sample) applies
    // exponential recency weighting so recent 15m windows dominate the fit.
    function fitLogisticIRLS(samples, l2 = 8.0, iters = 10, weights = null) {
      const nVotes = (samples[0] && Array.isArray(samples[0].votes)) ? samples[0].votes.length : 11;
      const nCont = (samples[0] && samples[0].contFeatures) ? samples[0].contFeatures.length : 10;
      const n = samples.length;
      if (n < 30) {
        return {
          weights: Array(nVotes).fill(0),
          contWeights: Array(nCont).fill(0),
          bias: 0,
          featMean: Array(nCont).fill(0),
          featStd: Array(nCont).fill(1)
        };
      }
      const hasW = Array.isArray(weights) && weights.length === n;
      const wSum = hasW ? weights.reduce((s, v) => s + v, 0) : n;
      const normW = hasW ? wSum / n : 1; // normalize so mean weight = 1

      const featMean = new Array(nCont).fill(0);
      const featStd = new Array(nCont).fill(1);
      let meanDen = 0;
      for (let s = 0; s < n; s++) {
        const w = hasW ? weights[s] / normW : 1;
        meanDen += w;
        for (let j = 0; j < nCont; j++) featMean[j] += w * (samples[s].contFeatures[j] || 0);
      }
      for (let j = 0; j < nCont; j++) featMean[j] /= Math.max(1e-9, meanDen);
      for (let s = 0; s < n; s++) {
        const w = hasW ? weights[s] / normW : 1;
        for (let j = 0; j < nCont; j++) {
          const d = (samples[s].contFeatures[j] || 0) - featMean[j];
          featStd[j] += w * d * d;
        }
      }
      for (let j = 0; j < nCont; j++) featStd[j] = Math.max(0.05, Math.sqrt(featStd[j] / Math.max(1e-9, meanDen)));

      const dim = nVotes + nCont + 1;
      const X = new Array(n);
      for (let s = 0; s < n; s++) {
        const row = new Array(dim);
        for (let j = 0; j < nVotes; j++) row[j] = (samples[s].votes[j] || 0) * 0.20;
        const zc = standardizeFeatures(samples[s].contFeatures, featMean, featStd);
        for (let j = 0; j < nCont; j++) row[nVotes + j] = zc[j];
        row[dim - 1] = 1.0;
        X[s] = row;
      }

      const theta = new Array(dim).fill(0);
      for (let it = 0; it < iters; it++) {
        const grad = new Array(dim).fill(0);
        const H = Array.from({ length: dim }, () => new Array(dim).fill(0));
        for (let i = 0; i < dim - 1; i++) H[i][i] = l2;
        H[dim - 1][dim - 1] = 0.5;

        for (let s = 0; s < n; s++) {
          const row = X[s];
          let z = 0;
          for (let i = 0; i < dim; i++) z += row[i] * theta[i];
          z = clamp(z, -12, 12);
          const p = 1 / (1 + Math.exp(-z));
          const y = samples[s].actualUp ? 1 : 0;
          const err = (p - y) * (hasW ? weights[s] / normW : 1);
          const wt = Math.max(1e-4, p * (1 - p)) * (hasW ? weights[s] / normW : 1);
          for (let i = 0; i < dim; i++) {
            grad[i] += err * row[i];
            const wri = wt * row[i];
            for (let j = i; j < dim; j++) H[i][j] += wri * row[j];
          }
        }
        for (let i = 0; i < dim; i++) {
          grad[i] += (i < dim - 1 ? l2 : 0.5) * theta[i];
          for (let j = 0; j < i; j++) H[i][j] = H[j][i];
        }
        const step = solveLinearSystem(H, grad);
        for (let i = 0; i < dim - 1; i++) theta[i] = clamp(theta[i] - step[i], -2.5, 2.5);
        theta[dim - 1] = clamp(theta[dim - 1] - step[dim - 1], -0.6, 0.6);
      }

      return {
        weights: theta.slice(0, nVotes),
        contWeights: theta.slice(nVotes, nVotes + nCont),
        bias: theta[dim - 1],
        featMean,
        featStd
      };
    }

    function fitPlattScaling(valSamples, model) {
      let a = 1.0, b = 0.0;
      if (valSamples.length < 30) return { a, b };
      for (let ep = 0; ep < 25; ep++) {
        let ga = 0, gb = 0, ha = 1.0, hb = 1.0;
        for (const sp of valSamples) {
          const { rawZ } = scoreFeaturesProb(sp.votes, sp.contFeatures, { ...model, plattA: 1.0, plattB: 0.0 });
          const p = 1 / (1 + Math.exp(-clamp(a * rawZ + b, -10, 10)));
          const y = sp.actualUp ? 1 : 0;
          const err = p - y;
          const wt = Math.max(1e-4, p * (1 - p));
          ga += err * rawZ; gb += err;
          ha += wt * rawZ * rawZ; hb += wt;
        }
        a = clamp(a - ga / ha, 0.35, 2.2);
        b = clamp(b - gb / hb, -0.5, 0.5);
      }
      return { a, b };
    }

    // =========================================================================
    // GRADIENT-BOOSTED DECISION TREE ENSEMBLE (XGBoost-style Newton boosting
    // on the logistic log-loss) — pure JS, single source, used verbatim by
    // the main thread AND the Deep-Train 2026 Blob Web Worker.
    //   - depth-3 regularized trees with shrinkage (learning rate) and L2
    //     leaf regularization (lambda), per-tree column + row subsampling
    //   - quantile-binned split search (24 candidate thresholds/feature)
    //   - exponential recency sample weights (recent 15m windows dominate)
    //   - gain-based feature importance accumulation
    // Trained on the same design matrix as the IRLS: 15 votes (×0.20) plus
    // the 32 standardized continuous TA features (24 v6 + 6 v7 CHOP/TREND + 2 v11 1h/4h).
    // =========================================================================
    const GBDT_VOTE_NAMES = ['EMA 9/21', 'VWAP Stretch', 'RSI Extremes', 'Orderbook', 'CVD Flow', 'Candle & Wick', 'Price vs PTB', 'BB %B', 'Vol Regime', 'VPVR S/R', 'Accel / Exhaust', 'ER Efficiency', '3m ORB / Sweep', 'CVD Divergence', 'Absorption'];
    const GBDT_CONT_NAMES = ['PTB-Z', 'PTB-Z×t', 'VWAP Dist', 'EMA21 Dist', 'EMA50 Dist', 'BB %B', 'Vol Momentum', 'Accel Early', 'Wick Reject', 'VPVR Bias', 'ER Trend', 'ORB Bias', 'CVD Divergence', 'Chase Stretch', 'MSS 5m/15m', 'Liq Sweep', 'Swing Hi Prox', 'Swing Lo Prox', 'VWAP Band Pos', 'Band Regime', 'FVG Prox', 'EMA Ribbon', 'Pullback Entry', 'Delta Climax', 'Var Ratio 5', 'Ret AutoCorr', 'PTB-Z×MeanRev', 'Window Eff', 'Move Freshness', 'HTF Trend 60m', 'HTF 1h EMA Bias', 'HTF 4h Range Pos'];

    function gbdtFeatureNames() {
      return GBDT_VOTE_NAMES.concat(GBDT_CONT_NAMES);
    }

    // Build the raw design row for one sample (votes ×0.20 ++ contFeatures).
    function gbdtBuildRow(gbdt, votes, contFeatures) {
      const nVotes = gbdt.nVotes;
      const nCont = gbdt.nCont;
      const row = new Array(nVotes + nCont);
      for (let j = 0; j < nVotes; j++) row[j] = (votes ? votes[j] : 0) * 0.20;
      for (let j = 0; j < nCont; j++) {
        const v = contFeatures ? contFeatures[j] : 0;
        const std = gbdt.featStd[j] > 1e-5 ? gbdt.featStd[j] : 1.0;
        row[nVotes + j] = clamp((v - gbdt.featMean[j]) / std, -3.5, 3.5);
      }
      return row;
    }

    function gbdtPredictLogit(gbdt, votes, contFeatures) {
      const row = gbdtBuildRow(gbdt, votes, contFeatures);
      let z = gbdt.base;
      for (let t = 0; t < gbdt.trees.length; t++) {
        let node = gbdt.trees[t];
        while (node && typeof node.f === 'number') {
          node = row[node.f] <= node.thr ? node.l : node.r;
        }
        if (node && typeof node.v === 'number') z += node.v;
      }
      return clamp(z, -12, 12);
    }

    function fitGBDTEnsemble(samples, weights, opts) {
      const o = opts || {};
      const nTrees = o.nTrees || 48;
      const maxDepth = o.maxDepth || 3;
      const lr = o.lr || 0.08;
      const lambda = o.lambda != null ? o.lambda : 1.0;   // L2 leaf regularization
      const minChildWeight = o.minChildWeight != null ? o.minChildWeight : 0.6;
      const minSamples = o.minSamples || 12;
      const colSample = o.colSample || 0.75;
      const rowSample = o.rowSample || 0.85;
      const nBins = o.nBins || 24;
      // Early stopping on a held-out (chronologically later) validation set:
      // the unweighted validation Brier of sigmoid(F) is tracked after every
      // tree; boosting stops after `earlyStopRounds` trees without a new
      // minimum and (with truncateToBest) the ensemble is cut back to the
      // best iteration. valCurve[t] = validation Brier after t+1 trees.
      const valSet = Array.isArray(o.valSamples) && o.valSamples.length ? o.valSamples : null;
      const earlyStopRounds = o.earlyStopRounds || 0;
      const truncateToBest = !!o.truncateToBest;

      // ---------------------------------------------------------------------
      // Deterministic seeded RNG (mulberry32). Replaces Math.random() in row
      // and column subsampling so (a) every Deep-Train on the same corpus is
      // bit-reproducible on both the main thread and the Blob worker, and
      // (b) diagnostics (α, Brier, feature importance) can be compared run
      // to run without subsampling noise.
      // ---------------------------------------------------------------------
      let __rseed = ((o.seed != null ? o.seed : 0x33D6B12F) >>> 0) || 1;
      const rng = () => {
        __rseed = (__rseed + 0x6D2B79F5) >>> 0;
        let t = __rseed;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };

      const n = samples.length;
      if (n < 60) return null;
      const nVotes = (samples[0] && Array.isArray(samples[0].votes)) ? samples[0].votes.length : 15;
      const nCont = (samples[0] && samples[0].contFeatures) ? samples[0].contFeatures.length : 24;
      const d = nVotes + nCont;

      const hasW = Array.isArray(weights) && weights.length === n;
      const wSum = hasW ? weights.reduce((s, v) => s + v, 0) : n;
      const normW = hasW ? wSum / n : 1;
      const sw = new Float64Array(n);
      for (let s = 0; s < n; s++) sw[s] = hasW ? weights[s] / normW : 1;

      // Weighted feature mean/std for the continuous block
      const featMean = new Array(nCont).fill(0);
      const featStd = new Array(nCont).fill(1);
      let mDen = 0;
      for (let s = 0; s < n; s++) { mDen += sw[s]; for (let j = 0; j < nCont; j++) featMean[j] += sw[s] * (samples[s].contFeatures[j] || 0); }
      for (let j = 0; j < nCont; j++) featMean[j] /= Math.max(1e-9, mDen);
      for (let s = 0; s < n; s++) { for (let j = 0; j < nCont; j++) { const dd = (samples[s].contFeatures[j] || 0) - featMean[j]; featStd[j] += sw[s] * dd * dd; } }
      for (let j = 0; j < nCont; j++) featStd[j] = Math.max(0.05, Math.sqrt(featStd[j] / Math.max(1e-9, mDen)));

      const gbdtShell = { nVotes, nCont, featMean, featStd, base: 0, lr, trees: [] };
      // Design matrix (n × d)
      const X = new Array(n);
      for (let s = 0; s < n; s++) X[s] = gbdtBuildRow(gbdtShell, samples[s].votes, samples[s].contFeatures);

      // Quantile candidate thresholds per feature (subsampled for speed)
      const thrStep = Math.max(1, Math.floor(n / 2400));
      const thresholds = new Array(d);
      const binOf = new Array(d);
      for (let f = 0; f < d; f++) {
        const vals = [];
        for (let s = 0; s < n; s += thrStep) vals.push(X[s][f]);
        vals.sort((a, b) => a - b);
        const th = [];
        for (let b = 1; b < nBins; b++) {
          const v = vals[Math.min(vals.length - 1, Math.floor(b * vals.length / nBins))];
          if (!th.length || v > th[th.length - 1]) th.push(v);
        }
        thresholds[f] = th;
        const bins = new Int8Array(n);
        for (let s = 0; s < n; s++) {
          const v = X[s][f];
          let b = 0;
          while (b < th.length && v > th[b]) b++;
          bins[s] = b;
        }
        binOf[f] = bins;
      }
      const maxBins = nBins;

      // Weighted base log-odds
      let yW = 0, totW = 0;
      for (let s = 0; s < n; s++) { yW += sw[s] * (samples[s].actualUp ? 1 : 0); totW += sw[s]; }
      const pBase = clamp(yW / Math.max(1e-9, totW), 0.05, 0.95);
      const base = Math.log(pBase / (1 - pBase));

      // Running margin F (log-odds), boosted tree by tree
      const F = new Float64Array(n).fill(base);
      const gainAcc = new Float64Array(d);
      const trees = [];
      // Validation margins (rows standardized with the TRAIN mean/std only).
      const nV = valSet ? valSet.length : 0;
      const XV = valSet ? valSet.map(sp => gbdtBuildRow(gbdtShell, sp.votes, sp.contFeatures)) : null;
      const yV = valSet ? valSet.map(sp => (sp.actualUp ? 1 : 0)) : null;
      const FV = valSet ? new Float64Array(nV).fill(base) : null;
      const valCurve = [];
      const gainByTree = [];
      let bestVal = Infinity, bestIter = 0;

      for (let t = 0; t < nTrees; t++) {
        // Row subsampling (stochastic gradient boosting — deterministic seed)
        const rows = [];
        for (let s = 0; s < n; s++) if (rng() < rowSample) rows.push(s);
        if (rows.length < minSamples * 4) { for (let s = 0; s < n; s++) rows.push(s); }

        // Gradients (g = p - y) and hessians (h = p(1-p)) of the logistic loss
        const G = new Float64Array(n), Hh = new Float64Array(n);
        for (const s of rows) {
          const p = 1 / (1 + Math.exp(-clamp(F[s], -12, 12)));
          G[s] = sw[s] * (p - (samples[s].actualUp ? 1 : 0));
          Hh[s] = sw[s] * Math.max(1e-4, p * (1 - p));
        }

        // Column subsample for this tree (deterministic seed)
        const feats = [];
        for (let f = 0; f < d; f++) if (rng() < colSample) feats.push(f);
        if (feats.length < Math.max(4, Math.floor(d * 0.3))) {
          for (let f = 0; f < d; f++) if (!feats.includes(f) && rng() < 0.5) feats.push(f);
        }

        // Recursive histogram split (Newton leaf values, L2 regularized)
        const buildNode = (nodeRows, depth) => {
          let gTot = 0, hTot = 0;
          for (const s of nodeRows) { gTot += G[s]; hTot += Hh[s]; }
          if (depth >= maxDepth || nodeRows.length < minSamples * 2 || hTot < minChildWeight * 2) {
            return { v: -lr * gTot / (hTot + lambda) };
          }
          let bestGain = 1e-4, bestF = -1, bestBin = -1;
          for (const f of feats) {
            const th = thresholds[f];
            if (!th.length) continue;
            const bins = binOf[f];
            const hg = new Float64Array(maxBins + 1), hh = new Float64Array(maxBins + 1), hn = new Int32Array(maxBins + 1);
            for (const s of nodeRows) { const b = bins[s]; hg[b] += G[s]; hh[b] += Hh[s]; hn[b]++; }
            let cg = 0, ch = 0, cn = 0;
            for (let b = 0; b < th.length; b++) {
              cg += hg[b]; ch += hh[b]; cn += hn[b];
              const rg = gTot - cg, rh = hTot - ch, rn = nodeRows.length - cn;
              if (cn < minSamples || rn < minSamples) continue;
              if (ch < minChildWeight || rh < minChildWeight) continue;
              const gain = cg * cg / (ch + lambda) + rg * rg / (rh + lambda) - gTot * gTot / (hTot + lambda);
              if (gain > bestGain) { bestGain = gain; bestF = f; bestBin = b; }
            }
          }
          if (bestF < 0) return { v: -lr * gTot / (hTot + lambda) };
          gainAcc[bestF] += bestGain;
          const th = thresholds[bestF];
          const bins = binOf[bestF];
          const leftRows = [], rightRows = [];
          for (const s of nodeRows) (bins[s] <= bestBin ? leftRows : rightRows).push(s);
          const thrVal = th[bestBin];
          return {
            f: bestF,
            thr: thrVal,
            l: buildNode(leftRows, depth + 1),
            r: buildNode(rightRows, depth + 1)
          };
        };
        const gainBefore = gainAcc.slice();
        const tree = buildNode(rows, 0);
        trees.push(tree);
        const gDelta = new Float64Array(d);
        for (let f = 0; f < d; f++) gDelta[f] = gainAcc[f] - gainBefore[f];
        gainByTree.push(gDelta);

        // Update running margins for ALL training rows (learning-rate scaled)
        for (let s = 0; s < n; s++) {
          let node = tree;
          while (node && typeof node.f === 'number') node = X[s][node.f] <= node.thr ? node.l : node.r;
          if (node && typeof node.v === 'number') F[s] += node.v;
        }

        if (valSet) {
          let bs = 0;
          for (let s = 0; s < nV; s++) {
            let node = tree;
            while (node && typeof node.f === 'number') node = XV[s][node.f] <= node.thr ? node.l : node.r;
            if (node && typeof node.v === 'number') FV[s] += node.v;
            const pv = 1 / (1 + Math.exp(-clamp(FV[s], -12, 12)));
            bs += (pv - yV[s]) ** 2;
          }
          const vb = bs / nV;
          valCurve.push(vb);
          if (vb < bestVal - 1e-7) { bestVal = vb; bestIter = t + 1; }
          else if (earlyStopRounds > 0 && t + 1 - bestIter >= earlyStopRounds) break;
        }
      }

      if (valSet && truncateToBest && bestIter > 0 && bestIter < trees.length) {
        // Cut the ensemble back to the validation-optimal iteration and
        // drop the gain of the discarded trees from the importance table.
        for (let t = bestIter; t < trees.length; t++) {
          const gd = gainByTree[t];
          for (let f = 0; f < d; f++) gainAcc[f] -= gd[f];
        }
        trees.length = bestIter;
      }

      const totalGain = gainAcc.reduce((s, v) => s + v, 0) || 1;
      const featureImportance = [];
      for (let f = 0; f < d; f++) {
        if (gainAcc[f] > 0) {
          featureImportance.push({
            idx: f,
            name: f < nVotes ? (GBDT_VOTE_NAMES[f] || 'V' + f) : (GBDT_CONT_NAMES[f - nVotes] || 'C' + (f - nVotes)),
            gain: gainAcc[f],
            pct: gainAcc[f] / totalGain
          });
        }
      }
      featureImportance.sort((a, b) => b.gain - a.gain);

      return {
        nVotes, nCont, featMean, featStd,
        base, lr, nTrees: trees.length,
        trees,
        featureImportance: featureImportance.slice(0, 12),
        valCurve: valSet ? valCurve : null,
        bestIter: valSet ? bestIter : trees.length,
        bestValBrier: valSet ? bestVal : null
      };
    }

    // Platt scaling fit directly on log-odds. Used for the pooled
    // out-of-fold calibration, where every sample's logit was produced by the
    // fold model that never saw it. Same diagonal-Newton update and the same
    // clamps as fitPlattScaling, so both calibrators behave identically.
    function fitPlattOnLogits(zs, ys) {
      let a = 1.0, b = 0.0;
      const n = zs.length;
      if (n < 30) return { a, b };
      for (let ep = 0; ep < 25; ep++) {
        let ga = 0, gb = 0, ha = 1.0, hb = 1.0;
        for (let i = 0; i < n; i++) {
          const z = zs[i];
          const p = 1 / (1 + Math.exp(-clamp(a * z + b, -10, 10)));
          const err = p - ys[i];
          const wt = Math.max(1e-4, p * (1 - p));
          ga += err * z; gb += err;
          ha += wt * z * z; hb += wt;
        }
        a = clamp(a - ga / ha, 0.35, 2.2);
        b = clamp(b - gb / hb, -0.5, 0.5);
      }
      return { a, b };
    }

    // =========================================================================
    // REGIME-AWARE A-GATE ADJUSTMENT (pure; shared by Deep-Train gate tuning,
    // the OOS evaluation AND live computeGradeForSignal / chart markers).
    // calConfig.regimeAdj[regime] = { dz, dp, mrMax, freshMin } is tuned by
    // Deep-Train on out-of-fold validation data:
    //   dz       — additive PTB-Z requirement offset for that regime
    //   dp       — additive model-probability requirement offset
    //   mrMax    — (CHOP) block when the tape mean-reversion score exceeds it
    //   freshMin — (CHOP) block when the in-window move has retraced so far
    //              that its signed freshness (call direction) is below it
    // A calConfig without regimeAdj (older saved models) → all-zero offsets,
    // i.e. exactly the v6 gate.
    // =========================================================================
    function regimeGateAdjust(calConfig, feat, direction) {
      const regime = (feat && feat.regime) || 'CHOP';
      const ra = calConfig && calConfig.regimeAdj ? calConfig.regimeAdj[regime] : null;
      if (!ra) return { dz: 0, dp: 0, blocked: false, reason: null, regime };
      const dirSign = direction === 'LONG' ? 1 : -1;
      let blocked = false, reason = null;
      if (Number.isFinite(ra.mrMax) && (feat.tapeMR ?? 0) > ra.mrMax) {
        blocked = true; reason = 'Chop: Mean-Reverting Tape';
      } else if (Number.isFinite(ra.freshMin) && (feat.freshness ?? 0) * dirSign < ra.freshMin) {
        blocked = true; reason = 'Chop: Stale / Retraced Move';
      }
      return {
        dz: Number.isFinite(ra.dz) ? ra.dz : 0,
        dp: Number.isFinite(ra.dp) ? ra.dp : 0,
        blocked, reason, regime
      };
    }

    // Pre-test gate tuning only. The final OOS replay uses live Grade A rules.
    // Historical tuning rule
    // set to v6 (calibrated PTB-Z + probability floor, EMA50 mode, 3m-Hyper
    // 4-vote confluence floor, computeRegimeGate) plus the regime-aware
    // offsets above. Returns { pass, dir }.
    function evaluateAGate(sp, pHat, calConfig, entryTiming) {
      const dir = pHat >= 0.5 ? 'LONG' : 'SHORT';
      const cfg = dir === 'LONG' ? calConfig.up : calConfig.dn;
      const adj = regimeGateAdjust(calConfig, sp, dir);
      // Time-progress parity with the live gate: remMins is stored on live
      // snapshots, and derived from the sample's eval/window index during
      // walk-forward training. The PTB-Z cushion and conviction floor both
      // tighten as the 15m window matures, exactly as computeGradeForSignal
      // does on the bot.
      const remMins = Number.isFinite(sp.remMins) ? sp.remMins
        : (Number.isFinite(sp.evalIdx) && Number.isFinite(sp.winStartIdx))
          ? 15 - (sp.evalIdx - sp.winStartIdx) : 7.5;
      const tp = gateTimeProgress(remMins);
      const zReq = Math.max(0.02, cfg.ptbZ + adj.dz + gateDynamicZ(entryTiming, tp));
      const pReq = clamp(cfg.p + adj.dp, 0.5, 0.95);
      const pFloor = gateProbConvictionFloor(entryTiming, tp, adj.dp);
      if (Math.abs(pHat - 0.5) < pFloor) return { pass: false, dir };
      if (dir === 'LONG' && (sp.ptbZ < zReq || pHat < pReq)) return { pass: false, dir };
      if (dir === 'SHORT' && (sp.ptbZ > -zReq || (1 - pHat) < pReq)) return { pass: false, dir };
      if (cfg.ema === 'trend' && ((dir === 'LONG' && !sp.aboveEma50) || (dir === 'SHORT' && sp.aboveEma50))) return { pass: false, dir };
      // 3m-Hyper live-gate parity: 15-vote confluence floor (dominantHits >= 4
      // AND netMargin >= 1), same as v6.
      if (entryTiming === 'hyper') {
        let bullH = 0, bearH = 0;
        for (let vI = 0; vI < (sp.votes ? sp.votes.length : 0); vI++) {
          const v = sp.votes[vI];
          if (v === 1) bullH++; else if (v === -1) bearH++;
        }
        const domH = Math.max(bullH, bearH);
        if (domH < 4 || domH - Math.min(bullH, bearH) < 1) return { pass: false, dir };
        const absZ = Math.abs(sp.ptbZ ?? 0), dS = dir === 'LONG' ? 1 : -1;
        const fr = (sp.freshness ?? 0) * dS, ch = (sp.chaseStretch ?? 0) * dS;
        if (absZ < 0.36 && ch > 1.35 && fr < 0.15) return { pass: false, dir };
        if (absZ >= 0.36 && ch > 1.60 && fr < 0.10) return { pass: false, dir };
      }
      if (adj.blocked) return { pass: false, dir };
      const gate = computeRegimeGate(sp, dir, entryTiming);
      if (!gate.armed) return { pass: false, dir };
      return { pass: true, dir };
    }

    // =========================================================================
    // v9 LIVE POST-LOSS AUTOPSY & BOUNDED ONLINE LEARNING (pure functions;
    // used only by the live settlement path — never by Deep-Train / OOS).
    // =========================================================================
    const AUTOPSY_MODES = {
      LATE_REVERSAL: { label: 'Late-window reversal', fix: 'Late flip: require a larger PTB cushion for late entries' },
      CHOP_MEANREV: { label: 'CHOP mean-reversion', fix: 'CHOP fade: raise the CHOP PTB-Z bar (live nudge applied)' },
      FLOW_DIVERGENCE: { label: 'Weak / divergent flow', fix: 'Flow against call: demand CVD alignment before arming' },
      BORDERLINE_PTBZ: { label: 'Borderline PTB-Z entry', fix: 'Entry barely cleared PTB-Z: raise the base PTB-Z floor' },
      IMMEDIATE_FADE: { label: 'Chased exhausted move', fix: 'Faded right after entry: avoid stretched / stale moves' },
      TREND_EXHAUSTION: { label: 'TREND exhaustion', fix: 'TREND call was stretched / low-ER: require fresh efficiency and a smaller PTB stretch' },
      EXPAND_FADE: { label: 'EXPAND fade', fix: 'Expansion lost its taker flow: demand CVD continuation before arming' },
      MARKET_FADE: { label: 'Fought the market', fix: 'Cheap share vs a confident market: require more model edge over the odds' },
      MODEL_MISS: { label: 'Model miss (no clear tell)', fix: 'No single tell: let the surprise-weighted update absorb it' }
    };

    // v23: per-regime PTB-Z cushion a winning entry normally keeps. CHOP needs
    // the widest cushion (price oscillates through PTB), TREND the smallest.
    const AUTOPSY_ZCUSHION = { TREND: 0.05, EXPAND: 0.08, CHOP: 0.10 };

    // snap: entry snapshot { direction, ptb, entryPrice, armTime (s), prob
    //   (model UP %), ptbZ, zReq, regime, tapeMR, freshness, cvdNorm, cvdDiv,
    //   remMins, votes[15], contFeatures[] }
    // pathBars: 1m bars from the arm minute to the window close (settled).
    // model: { weights, contWeights, featMean, featStd } at entry.
    function diagnoseCallLoss(snap, pathBars, outcomeUp, model) {
      const dirSign = snap.direction === 'LONG' ? 1 : -1;
      const ptb = snap.ptb;
      const bars = Array.isArray(pathBars) ? pathBars : [];
      let onSide = 0, crosses = 0, lastCrossFromEnd = -1, prevSide = Math.sign((snap.entryPrice || ptb) - ptb) * dirSign;
      for (let k = 0; k < bars.length; k++) {
        const sd = Math.sign(bars[k].close - ptb) * dirSign;
        if (sd > 0) onSide++;
        if (sd !== 0 && prevSide !== 0 && sd !== prevSide) { crosses++; lastCrossFromEnd = bars.length - 1 - k; }
        if (sd !== 0) prevSide = sd;
      }
      const fracOnSide = bars.length ? onSide / bars.length : 0;
      const zCushion = Math.abs(snap.ptbZ || 0) - (snap.zReq || 0);
      const flowDir = (snap.cvdNorm || 0) * dirSign;
      const divDir = (snap.cvdDiv || 0) * dirSign;
      // v23 regime-specific tells (all fields are entry-time snapshot values or
      // the settled path: no look-ahead into the next window).
      const regime = snap.regime === 'TREND' || snap.regime === 'EXPAND' ? snap.regime : 'CHOP';
      const freshDir = (snap.freshness || 0) * dirSign;
      const chaseDir = (snap.chaseStretch || 0) * dirSign;
      const er15 = Number.isFinite(snap.er15) ? snap.er15 : null;
      const share = Number(snap.entryShareCents);
      const hasShare = Number.isFinite(share) && share >= 1 && share <= 99;
      const scores = {
        LATE_REVERSAL: (fracOnSide >= 0.6 && lastCrossFromEnd >= 0 && lastCrossFromEnd <= 3) ? 3.0 : 0,
        TREND_EXHAUSTION: regime === 'TREND' && fracOnSide >= 0.35 && (chaseDir > 0.6 || (er15 !== null && er15 < 0.30) || freshDir < 0.15)
          ? 2.6 + (chaseDir > 1.2 ? 0.4 : 0) : 0,
        CHOP_MEANREV: regime === 'CHOP' && (crosses >= 2 || (snap.tapeMR || 0) > 0.5) ? 2.5 + ((snap.tapeMR || 0) > 1 ? 0.5 : 0) : 0,
        EXPAND_FADE: regime === 'EXPAND' && fracOnSide < 0.6 && (flowDir < 0.20 || divDir <= -0.3) ? 2.4 + (divDir <= -0.3 ? 0.3 : 0) : 0,
        BORDERLINE_PTBZ: zCushion < AUTOPSY_ZCUSHION[regime] ? 2.2 : 0,
        MARKET_FADE: hasShare && share <= 40 ? 2.1 + (share <= 25 ? 0.4 : 0) : 0,
        FLOW_DIVERGENCE: (flowDir < 0.10 || divDir <= -0.3) ? 2.0 + (divDir <= -0.3 ? 0.5 : 0) : 0,
        IMMEDIATE_FADE: fracOnSide < 0.3 ? 1.8 + (freshDir < 0.3 ? 0.3 : 0) : 0,
        MODEL_MISS: 1.0
      };
      const ranked = Object.keys(scores).filter(k => scores[k] > 0).sort((a, b) => scores[b] - scores[a]);
      const mode = ranked[0];
      const secondary = ranked.slice(1).filter(k => k !== 'MODEL_MISS').slice(0, 2);

      // Confluences that voted FOR the losing call, ranked by live weight.
      const names = (typeof GBDT_VOTE_NAMES !== 'undefined') ? GBDT_VOTE_NAMES : [];
      const wrongVotes = [];
      (snap.votes || []).forEach((v, i) => {
        if (v === dirSign) wrongVotes.push({ i, name: names[i] || ('V' + i), weight: +(((model && model.weights) ? model.weights[i] : 0) || 0).toFixed(2) });
      });
      wrongVotes.sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));

      // Continuous features whose IRLS contribution pushed toward the call.
      const cn = (typeof GBDT_CONT_NAMES !== 'undefined') ? GBDT_CONT_NAMES : [];
      const wrongFeatures = [];
      if (model && Array.isArray(model.contWeights) && Array.isArray(snap.contFeatures)) {
        const zc = standardizeFeatures(snap.contFeatures, model.featMean || [], model.featStd || []);
        for (let j = 0; j < model.contWeights.length && j < zc.length; j++) {
          const contrib = zc[j] * (model.contWeights[j] || 0) * dirSign;
          if (contrib > 0.05) wrongFeatures.push({ j, name: cn[j] || ('C' + j), contrib: +contrib.toFixed(2) });
        }
        wrongFeatures.sort((a, b) => b.contrib - a.contrib);
      }
      const topV = wrongVotes.slice(0, 3), topF = wrongFeatures.slice(0, 2);
      const conf = Number.isFinite(snap.prob) ? (dirSign > 0 ? snap.prob : 100 - snap.prob) : null;
      const line = `${AUTOPSY_MODES[mode].label}`
        + (conf != null ? ` · P ${Math.round(conf)}%` : '')
        + (hasShare ? ` · paid ${Math.round(share)}¢` : '')
        + (topV.length ? ` · wrong: ${topV.map(x => x.name).join(', ')}` : '')
        + (topF.length ? ` · ${topF.map(x => x.name).join(', ')}` : '')
        + ` · ${AUTOPSY_MODES[mode].fix}`;
      return {
        mode, label: AUTOPSY_MODES[mode].label, suggestion: AUTOPSY_MODES[mode].fix,
        regime, direction: dirSign > 0 ? 'LONG' : 'SHORT',
        secondary: secondary.map(k => AUTOPSY_MODES[k].label),
        wrongVotes: topV, wrongFeatures: topF, line,
        stats: { fracOnSide: +fracOnSide.toFixed(2), ptbCrosses: crosses, lastCrossMinsBeforeClose: lastCrossFromEnd, zCushion: +zCushion.toFixed(2), flowDir: +flowDir.toFixed(2), cvdDivDir: +divDir.toFixed(2), chaseDir: +chaseDir.toFixed(2), freshDir: +freshDir.toFixed(2), er15: er15 === null ? null : +er15.toFixed(2), shareCents: hasShare ? Math.round(share) : null }
      };
    }

    // Surprise-weighted, L2-anchored online logistic update of the live
    // IRLS vote / continuous weights from ONE settled call.
    //   err = p − y (p = model UP probability at entry, y = outcome)
    //   g   = err · |err|  → a confident miss (p 0.85, wrong) moves ~3× more
    //                        than a 52/48 coin-flip miss
    //   w  ← w − η·g·x − λ·(w − anchor), clamped to anchor ± band
    // Drivers of a false A-call (wrongVotes / wrongFeatures from the autopsy)
    // get a 1.5× step. Bias, featMean/Std, GBDT and Platt are untouched.
    // v23 market-odds surprise. snap.entryShareCents = price (1-99¢) paid for
    // the CALLED side at arm (Kalshi ask, else the model-implied estimate).
    // The step is scaled by how much MORE wrong the model was than the market
    // on this outcome: a loss the market also priced as unlikely (tail event)
    // moves the weights less; a loss where we bought a cheap share against a
    // confident market moves them more; a win the market under-priced while
    // the model was even less sure nudges toward the market's information.
    // No share price -> scale 1 (identical to the v9 update).
    function marketSurpriseScale(snap, outcomeUp) {
      const c = Number(snap && snap.entryShareCents);
      if (!Number.isFinite(c) || c < 1 || c > 99) return { scale: 1, mktSideP: null, edge: null };
      const pUp = clamp((Number.isFinite(snap.prob) ? snap.prob : 50) / 100, 0.02, 0.98);
      const dirSign = snap.direction === 'SHORT' ? -1 : snap.direction === 'LONG' ? 1 : (pUp >= 0.5 ? 1 : -1);
      const modelSideP = dirSign > 0 ? pUp : 1 - pUp;
      const mktSideP = c / 100;
      const sideWon = ((outcomeUp ? 1 : -1) === dirSign) ? 1 : 0;
      const modelErr = Math.abs(sideWon - modelSideP);
      const mktErr = Math.abs(sideWon - mktSideP);
      return { scale: clamp(1 + 0.9 * (modelErr - mktErr), 0.55, 1.6), mktSideP, edge: +(modelSideP - mktSideP).toFixed(3) };
    }

    function onlineLearnUpdate(model, snap, outcomeUp, opts) {
      const o = opts || {};
      const etaV = o.etaV ?? 0.30, etaC = o.etaC ?? 0.012, lam = o.lambda ?? 0.05;
      const bandV = o.bandV ?? 0.35, bandC = o.bandC ?? 0.25;
      const p = clamp((Number.isFinite(snap.prob) ? snap.prob : 50) / 100, 0.02, 0.98);
      const y = outcomeUp ? 1 : 0;
      const err = p - y;
      const ms = o.marketScale === false ? { scale: 1, edge: null } : marketSurpriseScale(snap, outcomeUp);
      const g = err * Math.abs(err) * ms.scale;
      const boostV = new Set((o.wrongVoteIdx || []));
      const boostC = new Set((o.wrongFeatIdx || []));
      // v23 drift guard: the L2 pull toward the Deep-Train anchor grows
      // quadratically as a weight approaches the edge of its band (x4 at the
      // edge, unchanged near the anchor), so a typical losing streak settles
      // inside the band instead of parking every weight at anchor ± band.
      const pull = (dist, band) => Math.min(0.25, lam * (1 + 3 * Math.pow(Math.min(1, Math.abs(dist) / Math.max(1e-6, band)), 2)));
      const weights = (model.weights || []).slice();
      const anchorW = model.anchorWeights || weights;
      let maxDelta = 0;
      (snap.votes || []).forEach((v, i) => {
        const w0 = weights[i] ?? anchorW[i] ?? 0.5;
        const a = anchorW[i] ?? w0;
        const step = etaV * g * (v * 0.20) * (boostV.has(i) ? 1.5 : 1);
        let w1 = w0 - step - pull(w0 - a, bandV) * (w0 - a);
        w1 = clamp(w1, Math.max(-2.5, a - bandV), Math.min(2.5, a + bandV));
        maxDelta = Math.max(maxDelta, Math.abs(w1 - w0));
        weights[i] = w1;
      });
      const contWeights = (model.contWeights || []).slice();
      const anchorC = model.anchorContWeights || contWeights;
      if (Array.isArray(snap.contFeatures) && contWeights.length) {
        const zc = standardizeFeatures(snap.contFeatures, model.featMean || [], model.featStd || []);
        for (let j = 0; j < contWeights.length && j < zc.length; j++) {
          const w0 = contWeights[j] || 0, a = anchorC[j] ?? w0;
          const step = etaC * g * zc[j] * (boostC.has(j) ? 1.5 : 1);
          let w1 = w0 - step - pull(w0 - a, bandC) * (w0 - a);
          w1 = clamp(w1, a - bandC, a + bandC);
          maxDelta = Math.max(maxDelta, Math.abs(w1 - w0));
          contWeights[j] = w1;
        }
      }
      return { weights, contWeights, surprise: Math.abs(err), maxDelta, marketScale: +ms.scale.toFixed(3), edgeVsMarket: ms.edge };
    }

    // Live regime entry-threshold nudge after clustered losses (v23).
    //  - Two layers per regime: a regime-wide dz and a per-direction dz
    //    (LONG / SHORT), so a run of failed TREND shorts tightens TREND shorts
    //    without starving TREND longs.
    //  - Every settled call decays all nudges (x0.85); a win decays its regime
    //    x0.6 and its direction x0.5.
    //  - A loss making >= 2 of the regime's last 4 calls losses adds +0.02
    //    (cap 0.08); >= 2 of the last 4 same-direction calls adds +0.03 to that
    //    direction (cap 0.10). Rows without a direction use the v9 rule.
    //  - Time decay (half-life 6h, stamped by nowMs) so a nudge that blocks
    //    every new entry can't freeze itself in place: no settles, still decays.
    // Read it with regimeLossDz() (combined cap 0.15). Live gating only.
    const REGIME_LOSS_HALF_LIFE_MS = 6 * 3600000;
    function regimeLossDecay(ts, nowMs) {
      if (!Number.isFinite(ts) || !Number.isFinite(nowMs) || nowMs <= ts) return 1;
      return Math.pow(0.5, (nowMs - ts) / REGIME_LOSS_HALF_LIFE_MS);
    }
    function updateRegimeLossAdj(adj, regime, win, direction, nowMs) {
      const now = Number.isFinite(nowMs) ? nowMs : null;
      const out = {};
      for (const r of ['TREND', 'CHOP', 'EXPAND']) {
        const cur = (adj && adj[r]) || { dz: 0, recent: [] };
        const tf = now !== null ? regimeLossDecay(cur.ts, now) : 1;
        const dirIn = (cur.dir && typeof cur.dir === 'object') ? cur.dir : {};
        out[r] = {
          dz: +((Number.isFinite(cur.dz) ? cur.dz : 0) * 0.85 * tf).toFixed(4),
          recent: (Array.isArray(cur.recent) ? cur.recent : []).slice(-5),
          ts: now !== null ? now : (Number.isFinite(cur.ts) ? cur.ts : null),
          dir: {}
        };
        for (const d of ['LONG', 'SHORT']) {
          const cd = dirIn[d] || { dz: 0, recent: [] };
          out[r].dir[d] = { dz: +((Number.isFinite(cd.dz) ? cd.dz : 0) * 0.85 * tf).toFixed(4), recent: (Array.isArray(cd.recent) ? cd.recent : []).slice(-5) };
        }
      }
      const r = out[regime] ? regime : 'CHOP';
      const d = direction === 'LONG' || direction === 'SHORT' ? direction : null;
      out[r].recent.push(win ? 1 : 0);
      out[r].recent = out[r].recent.slice(-6);
      if (d) { out[r].dir[d].recent.push(win ? 1 : 0); out[r].dir[d].recent = out[r].dir[d].recent.slice(-6); }
      if (win) {
        out[r].dz = +(out[r].dz * 0.6).toFixed(4);
        if (d) out[r].dir[d].dz = +(out[r].dir[d].dz * 0.5).toFixed(4);
      } else {
        const losses = out[r].recent.slice(-4).filter(x => x === 0).length;
        if (!d) {
          if (losses >= 2) out[r].dz = Math.min(0.12, +(out[r].dz + 0.03).toFixed(4));
        } else {
          if (losses >= 2) out[r].dz = Math.min(0.08, +(out[r].dz + 0.02).toFixed(4));
          const dLoss = out[r].dir[d].recent.slice(-4).filter(x => x === 0).length;
          if (dLoss >= 2) out[r].dir[d].dz = Math.min(0.10, +(out[r].dir[d].dz + 0.03).toFixed(4));
        }
      }
      for (const k of Object.keys(out)) {
        if (out[k].dz < 0.005) out[k].dz = 0;
        for (const dd of ['LONG', 'SHORT']) if (out[k].dir[dd].dz < 0.005) out[k].dir[dd].dz = 0;
      }
      return out;
    }
    // Effective live PTB-Z nudge for (regime, direction) at nowMs: regime dz +
    // direction dz, time-decayed, capped at 0.15. Accepts v9-shaped adj.
    function regimeLossDz(adj, regime, direction, nowMs) {
      const a = adj && adj[regime];
      if (!a) return 0;
      let dz = Number.isFinite(a.dz) ? a.dz : 0;
      const dd = a.dir && (direction === 'LONG' || direction === 'SHORT') ? a.dir[direction] : null;
      if (dd && Number.isFinite(dd.dz)) dz += dd.dz;
      return clamp(dz * regimeLossDecay(a.ts, nowMs), 0, 0.15);
    }

    // Compact loss-autopsy list (newest first, max 20) rebuilt from settled
    // journal rows that carry an autopsy. Pure: safe in the Web Worker.
    function rebuildLossAutopsies(journalRows, maxN = 20) {
      return (Array.isArray(journalRows) ? journalRows : [])
        .filter(r => r && Number.isFinite(r.ts) && r.autopsy && r.autopsy.line)
        .slice()
        .sort((a, b) => b.ts - a.ts)
        .slice(0, maxN)
        .map(r => ({
          ts: r.ts,
          // ts is stamped at settlement, just after the window closes, so
          // the settled window started one 15m slot earlier.
          label: fmtNZ(Math.floor(r.ts / 900000) * 900000 - 900000),
          call: r.predictedDir === 'LONG' ? 'UP' : 'DOWN',
          regime: r.regime || '--',
          mode: r.autopsy.mode || null,
          line: r.autopsy.line
        }));
    }

    // Replays settled live calls from the IndexedDB journal through the same
    // surprise-weighted, anchored onlineLearnUpdate() the live settle uses.
    // Pure (no window / document / state / localStorage): the caller decides
    // WHICH rows to pass, so nothing is ever learned twice.
    //   opts.fromAnchors (default true): start from anchorWeights /
    //     anchorContWeights when their shapes match the live vectors (a clean
    //     rebuild); false = continue from the current live weights
    //     (incremental replay of rows the live learner never applied).
    // Rows replay oldest → newest with exponential time decay (half-life 3
    // days, floor 0.25) on both learning rates, so tonight's losses move the
    // weights more than last week's. A-grade rows among the newest 12 also
    // feed updateRegimeLossAdj() so clustered regime losses raise lossDz.
    function replayJournalLearning(model, journalRows, nowMs, opts) {
      const o = opts || {};
      const m = model || {};
      const HALF_LIFE_DAYS = 3, DECAY_FLOOR = 0.25, REGIME_TAIL = 12;
      const now = Number.isFinite(nowMs) ? nowMs : 0;
      const w = Array.isArray(m.weights) ? m.weights : [];
      const cw = Array.isArray(m.contWeights) ? m.contWeights : [];
      const anchorsMatch = Array.isArray(m.anchorWeights) && m.anchorWeights.length === w.length
        && Array.isArray(m.anchorContWeights) && m.anchorContWeights.length === cw.length;
      const fromAnchors = o.fromAnchors !== false && anchorsMatch;
      let cur = {
        weights: (fromAnchors ? m.anchorWeights : w).slice(),
        contWeights: (fromAnchors ? m.anchorContWeights : cw).slice(),
        anchorWeights: Array.isArray(m.anchorWeights) ? m.anchorWeights : null,
        anchorContWeights: Array.isArray(m.anchorContWeights) ? m.anchorContWeights : null,
        featMean: m.featMean || [],
        featStd: m.featStd || []
      };
      let adj = m.regimeLossAdj || null;
      const rows = (Array.isArray(journalRows) ? journalRows : [])
        .filter(r => r && Number.isFinite(r.ts) && Array.isArray(r.votes) && r.votes.length)
        .slice()
        .sort((a, b) => a.ts - b.ts);
      const nCont = cur.contWeights.length;
      const appliedTs = [];
      rows.forEach((row, k) => {
        const ageDays = Math.max(0, (now - row.ts) / 86400000);
        const decay = Math.max(DECAY_FLOOR, Math.pow(0.5, ageDays / HALF_LIFE_DAYS));
        // Older rows (pre-v16) have no contFeatures; rows from a different
        // feature-vector size are skipped for the continuous part only.
        const cf = Array.isArray(row.contFeatures) && row.contFeatures.length === nCont ? row.contFeatures : null;
        const ap = row.autopsy || null;
        const upd = onlineLearnUpdate(cur, {
          votes: row.votes,
          contFeatures: cf,
          prob: Number.isFinite(row.prob) ? row.prob : 50,
          direction: row.predictedDir === 'SHORT' ? 'SHORT' : row.predictedDir === 'LONG' ? 'LONG' : undefined,
          entryShareCents: Number.isFinite(row.entryShareCents) ? row.entryShareCents : null
        }, !!row.actualUp, {
          etaV: 0.30 * decay,
          etaC: 0.012 * decay,
          wrongVoteIdx: ap && Array.isArray(ap.wrongVotes) ? ap.wrongVotes.map(x => x.i) : [],
          wrongFeatIdx: ap && Array.isArray(ap.wrongFeatures) ? ap.wrongFeatures.map(x => x.j) : []
        });
        cur = Object.assign({}, cur, { weights: upd.weights, contWeights: upd.contWeights });
        appliedTs.push(row.ts);
        if (row.grade === 'A' && k >= rows.length - REGIME_TAIL) {
          adj = updateRegimeLossAdj(adj, row.regime || 'CHOP', !!row.win, row.predictedDir, row.ts);
        }
      });
      return {
        weights: cur.weights,
        contWeights: cur.contWeights,
        regimeLossAdj: adj,
        appliedCount: appliedTs.length,
        appliedTs,
        fromAnchors,
        lossAutopsies: rebuildLossAutopsies(journalRows)
      };
    }

    // =========================================================================
    // MULTI-FOLD WALK-FORWARD TRAINING (v7)
    //  1. Collect every clean 15m window (evalIdx = i + mOff - 1: last CLOSED
    //     1m bar — zero look-ahead).
    //  2. Hold out the final ~22% of windows (1-window purge gap) as the OOS
    //     test split — same split as v6, so A-call counts stay comparable.
    //  3. On the remaining 78%, run K = 4 expanding-window walk-forward folds
    //     (train [0, vs-1) · purge 1 window · validate [vs, ve)), validation
    //     blocks tiling windows 40% → 78%. With exponential recency weights
    //     (anchored at each fold's newest TRAIN window) the folds select:
    //       - IRLS recency half-life × L2 strength (pooled OOF Brier)
    //       - GBDT capacity/regularization config and tree count (early
    //         stopping on the pooled OOF validation-Brier curve)
    //       - blend α and Platt A/B on the pooled out-of-fold logits
    //       - PTB-Z/EMA gate grid and regime-aware gate offsets on the pooled
    //         out-of-fold calibrated probabilities
    //  4. Refit IRLS + GBDT on ALL pre-test windows with the selected
    //     hyper-parameters, so the live model includes the most recent
    //     market structure; evaluate once on the untouched test split.
    // onProgress(stage, pct) optional.
    // =========================================================================
    // Chronological, closed-minute OOS replay. Keep per-sample calibration
    // separate from the one executable decision allowed in each market.
    function createOosReplay(timing, options = {}) {
      const minRem = Math.max(5, Math.min(13, Number(options.minRemMins) || 5));
      const cap = Math.min(70, Math.max(50, Number(options.maxShareCents) || 70)) / 100;
      const minutes = (timing === 'turbo' ? [2,3,4,6] : timing === 'late' ? [10]
        : timing === 'hyper' ? [3,5,8] : [5,8]).filter(m => 15-m >= minRem);
      const taken = new Set();
      const sides = { LONG: [0,0], SHORT: [0,0] };
      let losses = null;
      function first(sp, probability, config) {
        const rem = sp.remMins;
        if (!Number.isInteger(sp.windowTime) || sp.windowTime % 900 !== 0 ||
            taken.has(sp.windowTime) || !(rem >= minRem && rem < 15) ||
            !(sp.reversals >= 0 && sp.reversals < 6) || sp.isStale ||
            !Number.isFinite(probability) || !Number.isFinite(sp.ptbZ)) return null;
        const pct = clamp(Math.round(probability*100),6,94);
        const long = pct >= 50, dir = long ? 'LONG' : 'SHORT', sign = long ? 1 : -1;
        const stats = sides[dir];
        if ((options.sideMode === 'short' && long) ||
            (options.sideMode === 'auto' && stats[0] >= 15 && stats[1]/stats[0] < 0.52) ||
            (options.biasAlignment && (sp.e9 >= sp.e21) !== long)) return null;
        const cfg = (long ? config?.up : config?.dn) || {ema:'any',ptbZ:0.35};
        const adj = regimeGateAdjust(config,sp,dir);
        const tp = gateTimeProgress(rem);
        const now = (sp.windowTime + (15-rem)*60)*1000;
        const dz = regimeLossDz(losses,sp.regime,dir,now);
        const z = Math.max(0.02,(cfg.ptbZ || (timing==='turbo'?0.14:0.35))+adj.dz+dz)
          + gateDynamicZ(timing,tp);
        if (adj.blocked || !(sign*(sp.close-sp.ptb)>0) || sign*sp.ptbZ < z ||
            Math.abs(pct-50)<gateProbConvictionFloor(timing,tp,adj.dp)*100) return null;
        const ema = sign*(sp.close-sp.e50);
        if (cfg.ema !== 'any' && !(cfg.ema==='trend' ? ema>0 : ema<0)) return null;
        const bull = sp.votes.filter(v=>v===1).length, bear = sp.votes.filter(v=>v===-1).length;
        const hits = timing==='hyper'||timing==='turbo' ? 4 : (rem<=6?6:5)+(timing==='late'?1:0);
        if (Math.max(bull,bear)<hits || bull===bear || !computeRegimeGate(sp,dir,timing).armed) return null;
        // Existing OOS ask and fee proxy. Never interpret this as a live fill.
        const up = clamp(normCDF(sp.ptbZ*0.92),0.01,0.99);
        const ask = clamp((long ? up : 1-up)+0.005,0.01,0.99);
        const cost = ask + 0.05*ask*(1-ask);
        if (!(cost <= cap)) return null;
        taken.add(sp.windowTime);
        // Subsequent samples in this window cannot read the settled outcome.
        const win = long === sp.actualUp;
        stats[0]++; if (win) stats[1]++;
        losses = updateRegimeLossAdj(losses,sp.regime,win,dir,(sp.windowTime+900)*1000);
        return {dir,cost};
      }
      return { minutes, first };
    }

    function runWalkForwardTrainOnBars(bars1m, entryTiming, onProgress, options = {}) {
      const prog = (stage, pct) => { if (typeof onProgress === 'function') onProgress(stage, pct); };
      prog('Collecting windows', 6);
      const closes = bars1m.map(b => b.close);
      const ema9 = calcEMA(closes, 9);
      const ema21 = calcEMA(closes, 21);
      const ema50 = calcEMA(closes, 50);
      const rsiArr = calcRSISeries(closes, 14);

      const env = typeof process === 'undefined' ? {} : process.env;
      const replay = createOosReplay(entryTiming, {
        minRemMins: env.MIN_REM_MINS, maxShareCents: env.MAX_SHARE_CENTS,
        sideMode: (env.SIDE_MODE || 'both').trim().toLowerCase(),
        biasAlignment: /^(1|yes|true|on)$/i.test((env.BIAS_ALIGN || '').trim()), ...options
      });
      const sampleMinutes = replay.minutes;
      const windowIds = [];
      const samplesByWindow = new Map();

      for (let i = 30; i < bars1m.length - 15; i++) {
        if (bars1m[i].time % 900 !== 0) continue;
        if (bars1m[i + 14].time !== bars1m[i].time + 840) continue;
        const ptb = bars1m[i].open;
        const winTime = bars1m[i].time;
        const actualUp = bars1m[i + 14].close >= ptb;
        const list = [];
        for (const mOff of sampleMinutes) {
          const evalIdx = i + mOff - 1; // last CLOSED 1m bar at elapsed minute mOff (was i+mOff = bar still open => 1 min of future)
          const remMins = 15 - mOff;
          const feat = computeSharedFeatures(bars1m, evalIdx, ptb, remMins, null, null, ema9, ema21, ema50, rsiArr);
          if (!feat) continue;
          list.push({
            time: bars1m[i + 14].time,
            windowTime: winTime,
            evalIdx: i + mOff,
            winStartIdx: i,
            votes: feat.votes,
            contFeatures: feat.contFeatures,
            ptbZ: feat.ptbZ,
            aboveEma50: feat.aboveEma50, remMins, ptb, close: feat.cur.close, e50: feat.e50, reversals: feat.reversals,
            actualUp,
            regime: feat.regime, er15: feat.er15, er30: feat.er30, erTrend: feat.erTrend,
            cvdNorm: feat.cvdNorm, cvdDiv: feat.cvdDiv, cvdAbsorption: feat.cvdAbsorption,
            orbTrapDir: feat.orbTrapDir, orbBias: feat.orbBias,
            distPtbAtr5: feat.distPtbAtr5, vwapDistAtr: feat.vwapDistAtr,
            posInRange: feat.posInRange, sweepSignal: feat.sweepSignal,
            wickReject: feat.wickReject, e9: feat.e9, e21: feat.e21,
            rsi: feat.rsi, accel: feat.accel, atr1m: feat.atr1m,
            tapeMR: feat.tapeMR, freshness: feat.freshness, chaseStretch: feat.chaseStretch,
            cvdN5: feat.cvdN5, winEff: feat.winEff, ptbCrosses: feat.ptbCrosses, lnVR: feat.lnVR
          });
        }
        if (list.length) {
          windowIds.push(winTime);
          samplesByWindow.set(winTime, list);
        }
      }
      const nW = windowIds.length;
      if (nW < 20) return null;

      const collect = (from, to) => {
        const out = [];
        for (let w = Math.max(0, from); w < to; w++) {
          const arr = samplesByWindow.get(windowIds[w]);
          if (arr) out.push(...arr);
        }
        return out;
      };

      // Final OOS test split (unchanged from v6): last ~22% of windows after a
      // 1-window purge gap. Everything before it is the model-selection zone.
      const valEndW = Math.floor(nW * 0.78);
      const testStartW = valEndW + 1;
      const preSamples = collect(0, valEndW);
      const testSamples = collect(testStartW, nW);
      if (preSamples.length < 60 || testSamples.length < 15) return null;

      // Expanding walk-forward folds over the pre-test zone.
      const cvStartW = Math.floor(nW * 0.40);
      const K_FOLDS = 4;
      const folds = [];
      for (let k = 0; k < K_FOLDS; k++) {
        const vs = cvStartW + Math.floor((valEndW - cvStartW) * k / K_FOLDS);
        const ve = cvStartW + Math.floor((valEndW - cvStartW) * (k + 1) / K_FOLDS);
        const tr = collect(0, vs - 1); // window vs-1 is the purge gap
        const va = collect(vs, ve);
        if (tr.length >= 60 && va.length >= 15) folds.push({ tr, va, vs, ve });
      }
      if (!folds.length) return null;

      // Exponential recency weights, anchored at the newest TRAIN window of
      // the set being fit (never a validation/test window), floored at 0.05.
      const recencyWeights = (arr, halfLifeDays) => {
        let tMax = 0;
        for (const sp of arr) if ((sp.windowTime || 0) > tMax) tMax = sp.windowTime || 0;
        const hl = halfLifeDays * 86400;
        return arr.map(sp => Math.max(0.05, 0.5 ** ((tMax - (sp.windowTime || tMax)) / hl)));
      };
      const ysOf = (arr) => arr.map(sp => (sp.actualUp ? 1 : 0));
      const sigm = (z) => 1 / (1 + Math.exp(-clamp(z, -10, 10)));
      const irlsLogit = (fit, sp) => scoreFeaturesProb(sp.votes, sp.contFeatures, { ...fit, gbdt: null, blendAlpha: 0, plattA: 1.0, plattB: 0.0 }).rawZ;

      // ---- Stage 1: IRLS recency half-life × L2 (pooled OOF Brier) --------
      prog('CV IRLS', 14);
      const HL_GRID = [2.5, 6];
      const L2_GRID = [8, 3, 20];
      let bestIr = null;
      let gi = 0;
      for (const hl of HL_GRID) {
        for (const l2 of L2_GRID) {
          let se = 0, cnt = 0;
          const zByFold = [];
          for (const fd of folds) {
            const fit = fitLogisticIRLS(fd.tr, l2, 8, recencyWeights(fd.tr, hl));
            const zs = fd.va.map(sp => irlsLogit(fit, sp));
            for (let s = 0; s < zs.length; s++) { se += (sigm(zs[s]) - (fd.va[s].actualUp ? 1 : 0)) ** 2; cnt++; }
            zByFold.push(zs);
          }
          const br = cnt ? se / cnt : Infinity;
          // v6 defaults (hl 2.5d, l2 ~8) stay unless a candidate is better by > 2e-4.
          if (!bestIr || br < bestIr.brier - 2e-4) bestIr = { hl, l2, brier: br, zByFold };
          gi++;
          prog('CV IRLS', 14 + Math.round(16 * gi / (HL_GRID.length * L2_GRID.length)));
        }
      }
      const HALF_LIFE_DAYS = bestIr.hl;
      const IRLS_L2 = bestIr.l2;

      // ---- Stage 2: GBDT capacity / regularization + early stopping -------
      // Each config boosts up to GBDT_MAX_TREES on every fold while tracking
      // the fold's validation Brier per tree (early stop after 50 trees with
      // no new minimum); curves are pooled (n-weighted) across folds and the
      // config + tree count with the lowest pooled validation Brier wins.
      // Config 0 is the v6 capacity (depth 2, lr 0.05, λ 2.5) and is kept
      // unless another config beats it by > 2e-4 Brier.
      prog('CV GBDT', 32);
      const GBDT_MAX_TREES = 320;
      const GBDT_GRID = [
        { tag: 'd2·lr.05·λ2.5', maxDepth: 2, lr: 0.05, lambda: 2.5, minChildWeight: 1.2, minSamples: 16, colSample: 0.70, rowSample: 0.80 },
        { tag: 'd2·lr.04·λ8', maxDepth: 2, lr: 0.04, lambda: 8, minChildWeight: 4, minSamples: 48, colSample: 0.60, rowSample: 0.70 },
        { tag: 'd3·lr.035·λ8', maxDepth: 3, lr: 0.035, lambda: 8, minChildWeight: 4, minSamples: 48, colSample: 0.60, rowSample: 0.70 },
        { tag: 'd4·lr.025·λ15', maxDepth: 4, lr: 0.025, lambda: 15, minChildWeight: 8, minSamples: 96, colSample: 0.50, rowSample: 0.70 }
      ];
      const GBDT_SEED = 0x33D6B12F;
      const foldW = folds.map(fd => recencyWeights(fd.tr, HALF_LIFE_DAYS));
      let bestG = null;
      for (let c = 0; c < GBDT_GRID.length; c++) {
        const cfg = GBDT_GRID[c];
        const models = [];
        let ok = true;
        for (let k = 0; k < folds.length; k++) {
          const m = fitGBDTEnsemble(folds[k].tr, foldW[k], {
            ...cfg, nTrees: GBDT_MAX_TREES, nBins: 24, seed: GBDT_SEED,
            valSamples: folds[k].va, earlyStopRounds: 50
          });
          if (!m || !m.valCurve || !m.valCurve.length) { ok = false; break; }
          models.push(m);
          prog('CV GBDT', 32 + Math.round(26 * (c * folds.length + k + 1) / (GBDT_GRID.length * folds.length)));
        }
        if (!ok) continue;
        let totN = 0;
        for (let k = 0; k < folds.length; k++) totN += folds[k].va.length;
        const maxLen = Math.max(...models.map(m => m.valCurve.length));
        let bT = 1, bB = Infinity;
        for (let t = 0; t < maxLen; t++) {
          let s = 0;
          for (let k = 0; k < folds.length; k++) {
            const cv = models[k].valCurve;
            s += folds[k].va.length * cv[Math.min(t, cv.length - 1)];
          }
          const pooled = s / Math.max(1, totN);
          if (pooled < bB - 1e-7) { bB = pooled; bT = t + 1; }
        }
        if (!bestG || bB < bestG.brier - 2e-4) bestG = { c, cfg, nTrees: Math.max(8, bT), brier: bB, models };
      }

      // ---- Stage 3: blend α + Platt on pooled out-of-fold logits ----------
      prog('Blend & Platt', 60);
      const oofSp = [], oofZI = [], oofZG = [];
      for (let k = 0; k < folds.length; k++) {
        const zI = bestIr.zByFold[k];
        const gm = bestG ? { ...bestG.models[k], trees: bestG.models[k].trees.slice(0, bestG.nTrees) } : null;
        for (let s = 0; s < folds[k].va.length; s++) {
          const sp = folds[k].va[s];
          oofSp.push(sp);
          oofZI.push(zI[s]);
          oofZG.push(gm ? gbdtPredictLogit(gm, sp.votes, sp.contFeatures) : 0);
        }
      }
      const oofY = ysOf(oofSp);
      const blendZ = (a) => oofZI.map((zi, s) => (bestG && a > 0 ? a * oofZG[s] + (1 - a) * zi : zi));
      let bestAlpha = 0, bestPlatt = { a: 1.0, b: 0.0 }, bestValBrier = Infinity;
      let platt0 = { a: 1.0, b: 0.0 }, platt1 = { a: 1.0, b: 0.0 };
      const alphaGrid = [];
      for (let a = 0; a <= 10; a++) alphaGrid.push(a / 10);
      for (const alpha of (bestG ? alphaGrid : [0])) {
        const zs = blendZ(alpha);
        const pl = fitPlattOnLogits(zs, oofY);
        if (alpha === 0) platt0 = pl;
        if (alpha === 1) platt1 = pl;
        let bs = 0;
        for (let s = 0; s < zs.length; s++) bs += (sigm(pl.a * zs[s] + pl.b) - oofY[s]) ** 2;
        const vb = zs.length ? bs / zs.length : Infinity;
        if (vb < bestValBrier - 5e-4 || (Math.abs(vb - bestValBrier) <= 5e-4 && alpha < bestAlpha)) {
          bestValBrier = vb; bestAlpha = alpha; bestPlatt = pl;
        }
      }
      const valBrierScore = bestValBrier;

      // v11 regime-split calibration: a separate Platt pair for CHOP, fit on
      // the CHOP subset of the same pooled out-of-fold blended logits (needs
      // n >= 80, otherwise CHOP keeps the global pair).
      let plattChop = null, chopOofN = 0;
      {
        const zb = blendZ(bestAlpha);
        const zc = [], yc = [];
        for (let s2 = 0; s2 < oofSp.length; s2++) if (oofSp[s2].regime === 'CHOP') { zc.push(zb[s2]); yc.push(oofY[s2]); }
        chopOofN = zc.length;
        if (chopOofN >= 80) plattChop = fitPlattOnLogits(zc, yc);
      }

      // <= 70c decision-zone calibration: the share cap means only low- to
      // mid-conviction calls are ever executable, so fit a dedicated Platt
      // pair on the pooled out-of-fold logits in that zone (|z| <= 0.85,
      // p ≈ 30-70%). Staying inside the zone is what makes the calibration
      // honest: high-confidence calls do not pull the slope around.
      let plattCheap = null, cheapOofN = 0;
      {
        const zb = blendZ(bestAlpha);
        const zc = [], yc = [];
        for (let s2 = 0; s2 < oofSp.length; s2++) if (Math.abs(zb[s2]) <= 0.85) { zc.push(zb[s2]); yc.push(oofY[s2]); }
        cheapOofN = zc.length;
        if (cheapOofN >= 120) plattCheap = fitPlattOnLogits(zc, yc);
      }

      // ---- Stage 4: final refit on ALL pre-test windows -------------------
      prog('Final refit', 68);
      const preW = recencyWeights(preSamples, HALF_LIFE_DAYS);
      const fit = fitLogisticIRLS(preSamples, IRLS_L2, 10, preW);
      const gbdt = bestG
        ? fitGBDTEnsemble(preSamples, preW, { ...bestG.cfg, nTrees: bestG.nTrees, nBins: 24, seed: GBDT_SEED })
        : null;
      if (gbdt) { delete gbdt.valCurve; delete gbdt.bestValBrier; }
      const model = { ...fit, gbdt: gbdt && bestAlpha > 0 ? gbdt : null, blendAlpha: gbdt ? bestAlpha : 0, plattA: bestPlatt.a, plattB: bestPlatt.b, plattChop, plattCheap };

      const isTurbo = entryTiming === 'turbo';
      const isHyper = entryTiming === 'hyper';
      const isAggro = entryTiming === 'aggro';
      const isLate = entryTiming === 'late';
      // 3m-Hyper loosening: required model probability drops 0.54 → 0.535 so
      // the calibrated gate fires on marginally softer conviction.
      const pReq = isTurbo ? 0.53 : isHyper ? 0.525 : isAggro ? 0.58 : 0.64;

      // Gate tuning runs on the pooled OUT-OF-FOLD calibrated probabilities
      // (≈ 38% of all windows instead of v6's single 23% validation block).
      prog('Gate tuning', 76);
      const oofBlend = blendZ(bestAlpha);
      const calFor = (sp, z) => {
        if (plattCheap && Math.abs(z) <= 0.85) return plattCheap;
        if (sp.regime === 'CHOP' && plattChop) return plattChop;
        return bestPlatt;
      };
      const valScored = oofSp.map((sp, s) => {
        const pl = calFor(sp, oofBlend[s]);
        return { sp, pHat: sigm(pl.a * oofBlend[s] + pl.b) };
      });

      const __cheap = (sp, dir) => {
        const pb = clamp(normCDF((sp.ptbZ ?? 0) * 0.92), 0.01, 0.99);
        const ask = clamp((dir === 'LONG' ? pb : 1 - pb) + 0.005, 0.01, 0.99);
        return ask + 0.05 * ask * (1 - ask) <= 0.70;
      };
      const calibrateZ = (side) => {
        let best = { ptbZ: isTurbo ? 0.14 : isHyper ? 0.24 : isAggro ? 0.45 : 0.85, ema: 'any', score: -1 };
        const zGrid = isTurbo ? [0.05, 0.10, 0.16, 0.24] : isLate ? [0.65, 0.85, 1.05, 1.25] : isHyper ? [0.14, 0.17, 0.20, 0.23, 0.26, 0.30] : isAggro ? [0.35, 0.45, 0.55, 0.65] : [0.55, 0.70, 0.85, 1.05];
        for (const zMin of zGrid) {
          for (const emaMode of ['any', 'trend']) {
            let n = 0, w = 0;
            for (const { sp, pHat } of valScored) {
              if (side === 'LONG' && (sp.ptbZ < zMin || pHat < pReq)) continue;
              if (side === 'SHORT' && (sp.ptbZ > -zMin || (1 - pHat) < pReq)) continue;
              if (emaMode === 'trend' && ((side === 'LONG' && !sp.aboveEma50) || (side === 'SHORT' && sp.aboveEma50))) continue;
              if (isHyper && !__cheap(sp, side)) continue;
              n++;
              if ((side === 'LONG') === sp.actualUp) w++;
            }
            if (n >= 15) {
              const wr = w / n;
              const lcb = isTurbo
                ? (wr >= 0.60 ? wr + Math.min(0.18, n / 2000) : wr - 0.5)
                : isHyper
                ? (wr >= 0.66 ? wr + Math.min(0.14, n / 2500) : wr - 0.5)
                : isAggro
                ? (wr >= 0.68 ? wr + Math.min(0.08, n / 4000) : wr - 0.5)
                : (wr - 0.75 * Math.sqrt((wr * (1 - wr)) / n));
              if (lcb > best.score) best = { ptbZ: zMin, ema: emaMode, score: lcb };
            }
          }
        }
        return { p: pReq, margin: (isTurbo || isHyper) ? 1 : 2, ema: best.ema, ptbZ: best.ptbZ };
      };
      const calConfig = { up: calibrateZ('LONG'), dn: calibrateZ('SHORT') };

      // 3m-Hyper <=70c EV-maximizing joint grid search (window-based band 20-32%)
      const HYPER_RATE_BAND = [0.22, 0.28];
      const __winSet = new Set();
      for (const it of valScored) __winSet.add(it.sp.windowTime);
      const __wT = __winSet.size;
      const bandLo = Math.round(HYPER_RATE_BAND[0] * __wT);
      const bandHi = Math.round(HYPER_RATE_BAND[1] * __wT);
      let hyperBaseTune = null;
      let __gpT = null, __gpS = null;
      if (isHyper && valScored.length >= 200) {
        const zGridH = [0.14, 0.17, 0.20, 0.23, 0.26, 0.30];
        __gpT = (adj) => {
          const sideStats = { LONG: {}, SHORT: {} };
          for (const emaMode of ['any', 'trend']) {
            for (const z of zGridH) {
              const cfgZ = { p: pReq, margin: 1, ema: emaMode, ptbZ: z };
              const trial = adj ? { up: cfgZ, dn: cfgZ, regimeAdj: adj } : { up: cfgZ, dn: cfgZ };
              const acc = { LONG: { n: 0, w: 0, ev: 0, wset: new Set() }, SHORT: { n: 0, w: 0, ev: 0, wset: new Set() } };
              for (const { sp, pHat } of valScored) {
                const e = evaluateAGate(sp, pHat, trial, entryTiming);
                if (!e.pass || !__cheap(sp, e.dir)) continue;
                const win = (e.dir === 'LONG') === sp.actualUp;
                const pb = clamp(normCDF((sp.ptbZ ?? 0) * 0.92), 0.01, 0.99), side = e.dir === 'LONG' ? pb : 1 - pb;
                const ask = clamp(side + 0.005, 0.01, 0.99), fee = 0.05 * ask * (1 - ask);
                const a = acc[e.dir]; a.n++; if (win) a.w++; a.ev += (win ? 1 : 0) - ask - fee;
                a.wset.add(sp.windowTime);
              }
              sideStats.LONG[emaMode + z] = acc.LONG;
              sideStats.SHORT[emaMode + z] = acc.SHORT;
            }
          }
          return sideStats;
        };
        __gpS = (sideStats) => {
          const cands = [];
          for (const eu of ['any', 'trend']) for (const ed of ['any', 'trend']) {
            for (const zu of zGridH) for (const zd of zGridH) {
              if (zu < 0.28) continue;
              const L1 = sideStats.LONG[eu + zu], S1 = sideStats.SHORT[ed + zd];
              const n = L1.n + S1.n;
              if (n < 30) continue;
              const wH = new Set(L1.wset);
              for (const wt of S1.wset) wH.add(wt);
              cands.push({
                emaMode: eu, emaDn: ed, zu, zd, n, w: L1.w + S1.w, ev: L1.ev + S1.ev,
                upN: L1.n, upW: L1.w, upEv: L1.ev, dnN: S1.n, dnW: S1.w, dnEv: S1.ev,
                wHit: wH.size, evc: (L1.ev + S1.ev) / n, wr: (L1.w + S1.w) / n
              });
            }
          }
          let bh = 0;
          for (const c of cands) if (c.wHit > bh) bh = c.wHit;
          const wMin = bh >= bandLo ? bandLo : Math.max(25, Math.round(bh * 0.65));
          const bM = (bandLo + bandHi) / 2;
          let best = null;
          for (let q = 0; q < 2 && !best; q++) {
            for (const c of cands) {
              if (q === 0) {
                if (c.upN < 5 || c.dnN < 10) continue;
                if (c.upW / c.upN < 0.68 || c.upEv / c.upN < 0.02) continue;
                if (c.dnW / c.dnN < 0.76 || c.dnEv / c.dnN < 0.04) continue;
              }
              const d0 = c.wHit >= wMin ? 0 : 1;
              if (!best || d0 < best.d0 || (d0 === best.d0 && (
                (0.6 * c.evc + 0.4 * c.wr) > (0.6 * best.evc + 0.4 * best.wr) + 1e-4 || (Math.abs((0.6 * c.evc + 0.4 * best.wr) - (0.6 * best.evc + 0.4 * best.wr)) <= 1e-4 && (
                  c.wr > best.wr + 0.002 || (Math.abs(c.wr - best.wr) <= 0.002 && Math.abs(c.wHit - bM) < Math.abs(best.wHit - bM))
                ))
              ))) best = { ...c, d0 };
            }
          }
          return best;
        };
        const best = __gpS(__gpT(null));
        if (best) {
          calConfig.up = { p: pReq, margin: 1, ema: best.emaMode, ptbZ: best.zu };
          calConfig.dn = { p: pReq, margin: 1, ema: best.emaDn, ptbZ: best.zd };
          hyperBaseTune = {
            band: [bandLo, bandHi], bandWindows: __wT, calls: best.n, windowHits: best.wHit,
            winRate: best.wr, evPerCall: best.evc, breakEven: best.wr - best.evc,
            ema: best.emaMode, emaUp: best.emaMode, emaDn: best.emaDn,
            ptbZUp: best.zu, ptbZDn: best.zd, upN: best.upN, dnN: best.dnN
          };
        }
      }

      // Regime-aware gate offsets
      const REGIMES = ['TREND', 'CHOP', 'EXPAND'];
      const looseGrid = { dz: [-0.10, -0.06, -0.03, 0, 0.05], dp: [-0.015, -0.0075, 0, 0.015], mrMax: [null], freshMin: [null] };
      const RG_GRID = isHyper ? {
        TREND:  { dz: [-0.04, 0, 0.04, 0.08], dp: [-0.01, 0, 0.015], mrMax: [null], freshMin: [null, 0.10] },
        EXPAND: { dz: [-0.06, -0.03, 0, 0.05, 0.10], dp: [-0.015, 0, 0.015], mrMax: [null], freshMin: [null] },
        CHOP:   { dz: [-0.03, 0, 0.05, 0.10], dp: [-0.01, 0, 0.02], mrMax: [null, 1.25, 0.75], freshMin: [null, 0.15] }
      } : {
        TREND: looseGrid,
        EXPAND: looseGrid,
        CHOP: { dz: [0, 0.05, 0.10, 0.18, 0.28], dp: [0, 0.015, 0.03, 0.05], mrMax: [null, 1.25, 0.75, 0.25], freshMin: [null, 0.15, 0.35] }
      };
      const byRegime = { TREND: [], CHOP: [], EXPAND: [] };
      for (const it of valScored) (byRegime[it.sp.regime] || byRegime.CHOP).push(it);
      const rgTable = {};
      for (const r of REGIMES) {
        const g = RG_GRID[r];
        const list = [];
        for (const dz of g.dz) for (const dp of g.dp) for (const mrMax of g.mrMax) for (const freshMin of g.freshMin) {
          const trial = { up: calConfig.up, dn: calConfig.dn, regimeAdj: { [r]: { dz, dp, mrMax, freshMin } } };
          let n = 0, w = 0, lv0 = 0;
          const ws = new Set();
          for (const { sp, pHat } of byRegime[r]) {
            const e = evaluateAGate(sp, pHat, trial, entryTiming);
            if (!e.pass || (isHyper && !__cheap(sp, e.dir))) continue;
            n++; ws.add(sp.windowTime);
            const win = (e.dir === 'LONG') === sp.actualUp;
            if (win) w++;
            const pb = clamp(normCDF((sp.ptbZ ?? 0) * 0.92), 0.01, 0.99), side = e.dir === 'LONG' ? pb : 1 - pb;
            const ask = clamp(side + 0.005, 0.01, 0.99), fee = 0.05 * ask * (1 - ask);
            lv0 += (win ? 1 : 0) - ask - fee;
          }
          const nn = isHyper ? ws.size : n;
          const knobs = (dz !== 0 ? 1 : 0) + (dp !== 0 ? 1 : 0) + (mrMax !== null ? 1 : 0) + (freshMin !== null ? 1 : 0);
          list.push({ dz, dp, mrMax, freshMin, n: nn, nCalls: n, w, lv: lv0, knobs });
        }
        rgTable[r] = list;
      }
      const rgBase = {};
      let nBaseVal = 0, wBaseVal = 0;
      for (const r of REGIMES) {
        rgBase[r] = rgTable[r].find(c => c.knobs === 0);
        nBaseVal += rgBase[r].n; wBaseVal += rgBase[r].w;
      }
      const nValAll = valScored.length;
      const volTarget = isHyper ? (nBaseVal >= bandLo ? clamp(nBaseVal, bandLo, bandHi) : nBaseVal) : nBaseVal;
      const knobPenalty = Math.max(1, 0.0015 * nValAll);
      const sweep = [];
      for (let lam = 0.30; lam <= 0.98 + 1e-9; lam += 0.0025) {
        let N = 0, W = 0, LV = 0, NC = 0;
        const pick = {};
        for (const r of REGIMES) {
          let bc = rgBase[r], bv = -Infinity;
          for (const c of rgTable[r]) {
            if (r === 'CHOP' && c.n < 0.2 * rgBase[r].n) continue;
            const v = c.w - lam * c.n - knobPenalty * c.knobs;
            if (v > bv + 1e-9) { bv = v; bc = c; }
          }
          pick[r] = bc; N += bc.n; W += bc.w; LV += bc.lv; NC += bc.nCalls;
        }
        sweep.push({ N, W, wr: N ? W / N : 0, dev: Math.abs(N - volTarget), lv: LV, nc: NC, pick });
      }
      let bl0 = 0, bc0 = 0, rgChoice = null;
      if (sweep.length && !isHyper) {
        const minDev = Math.min(...sweep.map(x => x.dev));
        const tol = Math.max(minDev, Math.round(0.03 * volTarget));
        const pool = sweep.filter(x => x.dev <= tol);
        for (const x of pool) if (!rgChoice || x.wr > rgChoice.wr) rgChoice = x;
      } else if (sweep.length && isHyper) {
        for (const r of REGIMES) { bl0 += rgBase[r].lv; bc0 += rgBase[r].nCalls; }
        const vf = Math.round(0.85 * nBaseVal);
        const minTrend = rgBase.TREND.n >= 4 ? Math.max(2, Math.round(0.35 * rgBase.TREND.n)) : 0;
        const minChop = rgBase.CHOP.n >= 4 ? Math.max(2, Math.round(0.35 * rgBase.CHOP.n)) : 0;
        for (const a of rgTable.TREND) for (const b of rgTable.CHOP) for (const c of rgTable.EXPAND) {
          if (a.n < minTrend || b.n < minChop) continue;
          const N = a.n + b.n + c.n;
          if (N < vf) continue;
          const nc2 = a.nCalls + b.nCalls + c.nCalls;
          if (nc2 < 15) continue;
          const LV = a.lv + b.lv + c.lv, W2 = a.w + b.w + c.w, kn = a.knobs + b.knobs + c.knobs;
          const evc = LV / nc2 - 0.004 * kn, wr2 = nc2 ? W2 / nc2 : 0;
          if (!rgChoice || evc > rgChoice.evc + 1e-6 || (Math.abs(evc - rgChoice.evc) <= 1e-6 && (N > rgChoice.N || (N === rgChoice.N && (wr2 > rgChoice.wr || (wr2 === rgChoice.wr && kn < rgChoice.kn)))))) {
            rgChoice = { N, W: W2, wr: wr2, lv: LV, nc: nc2, evc, kn, pick: { TREND: a, CHOP: b, EXPAND: c } };
          }
        }
      }
      const baseInBand = isHyper ? (nBaseVal >= bandLo && nBaseVal <= bandHi) : Math.abs(nBaseVal - volTarget) <= Math.round(0.03 * volTarget);
      const baseWr = nBaseVal ? wBaseVal / nBaseVal : 0;
      if (rgChoice && (!baseInBand || (isHyper ? rgChoice.lv / Math.max(1, rgChoice.nc) > bl0 / Math.max(1, bc0) + 0.003 : rgChoice.wr > baseWr + 0.002))) {
        calConfig.regimeAdj = {};
        for (const r of REGIMES) {
          const c = rgChoice.pick[r];
          calConfig.regimeAdj[r] = { dz: c.dz, dp: c.dp, mrMax: c.mrMax, freshMin: c.freshMin };
        }
      }
      if (isHyper && __gpS && rgChoice) {
        const best2 = __gpS(__gpT(calConfig.regimeAdj));
        if (best2) {
          calConfig.up = { p: pReq, margin: 1, ema: best2.emaMode, ptbZ: best2.zu };
          calConfig.dn = { p: pReq, margin: 1, ema: best2.emaDn, ptbZ: best2.zd };
          hyperBaseTune = {
            band: [bandLo, bandHi], bandWindows: __wT, calls: best2.n, windowHits: best2.wHit,
            winRate: best2.wr, evPerCall: best2.evc, breakEven: best2.wr - best2.evc,
            ema: best2.emaMode, emaUp: best2.emaMode, emaDn: best2.emaDn,
            ptbZUp: best2.zu, ptbZDn: best2.zd, upN: best2.upN, dnN: best2.dnN, withAdj: true
          };
        }
      }
      const gateTune = {
        hyperBase: hyperBaseTune,
        oofSamples: nValAll, oofWindows: isHyper ? __wT : 0, baseCalls: nBaseVal, baseWinRate: baseWr, volTarget,
        tunedCalls: calConfig.regimeAdj && rgChoice ? rgChoice.N : nBaseVal,
        tunedWinRate: calConfig.regimeAdj && rgChoice ? rgChoice.wr : baseWr,
        byRegime: REGIMES.map(r => {
          const c = calConfig.regimeAdj && rgChoice ? rgChoice.pick[r] : rgBase[r];
          return { regime: r, baseCalls: rgBase[r].n, baseWins: rgBase[r].w, calls: c.n, wins: c.w, dz: c.dz, dp: c.dp, mrMax: c.mrMax, freshMin: c.freshMin };
        })
      };

      prog('Evaluating OOS', 88);
      let oosWindows = 0, oosWins = 0, upTotal = 0, upWins = 0, dnTotal = 0, dnWins = 0;
      let brierSum = 0, baseBrierSum = 0, baseWins = 0, baseTotal = 0;
      const history = [];


      // Out-of-sample directional calibration buckets (predicted confidence vs actual OOS win rate)
      const buckets = [
        { label: '50–60%', n: 0, wins: 0, confSum: 0 },
        { label: '60–70%', n: 0, wins: 0, confSum: 0 },
        { label: '70–80%', n: 0, wins: 0, confSum: 0 },
        { label: '80%+', n: 0, wins: 0, confSum: 0 }
      ];
      let upDirN = 0, upDirWins = 0, dnDirN = 0, dnDirWins = 0;
      let evSum = 0, askSum = 0;
      // Backward-compatible capped metrics use the same modeled first entries.
      let execCheapN = 0, execCheapWins = 0, execCheapCost = 0, execCheapEv = 0;
      const oosByRegime = { TREND: { n: 0, wins: 0 }, CHOP: { n: 0, wins: 0 }, EXPAND: { n: 0, wins: 0 } };

      for (let idx = 0; idx < testSamples.length; idx++) {
        const sp = testSamples[idx];
        const pHat = scoreFeaturesProb(sp.votes, sp.contFeatures, model, sp.regime).prob;
        const y = sp.actualUp ? 1 : 0;
        brierSum += (pHat - y) ** 2;
        const pBase = clamp(normCDF(sp.ptbZ * 0.92), 0.05, 0.95);
        baseBrierSum += (pBase - y) ** 2;
        if ((sp.ptbZ >= 0) === sp.actualUp) baseWins++;
        baseTotal++;

        // Ungated directional read: confidence = max(pHat, 1 - pHat)
        const dirUp = pHat >= 0.5;
        const conf = dirUp ? pHat : 1 - pHat;
        const dirCorrect = dirUp === sp.actualUp;
        if (dirUp) { upDirN++; if (dirCorrect) upDirWins++; }
        else { dnDirN++; if (dirCorrect) dnDirWins++; }
        const bk = conf < 0.60 ? buckets[0] : conf < 0.70 ? buckets[1] : conf < 0.80 ? buckets[2] : buckets[3];
        bk.n++; bk.confSum += conf;
        if (dirCorrect) bk.wins++;

        const ag = replay.first(sp,pHat,calConfig);
        if (!ag) continue;
        const dir = ag.dir;
        { const rk = oosByRegime[sp.regime] || oosByRegime.CHOP; rk.n++; if ((dir === 'LONG') === sp.actualUp) rk.wins++; }

        const isWin = (dir === 'LONG') === sp.actualUp;
        const net = Number(isWin) - ag.cost;
        evSum += net; askSum += ag.cost;
        execCheapN++; if (isWin) execCheapWins++;
        execCheapCost += ag.cost; execCheapEv += net;
        oosWindows++;
        if (isWin) oosWins++;
        if (dir === 'LONG') { upTotal++; if (isWin) upWins++; }
        else { dnTotal++; if (isWin) dnWins++; }
        if (idx >= testSamples.length - 160 && history.length < 30) {
          // MAE / MFE from the entry minute to the window close (settled
          // windows only — journal diagnostics, never fed back into scoring).
          let hi = -Infinity, lo = Infinity;
          for (let k = sp.evalIdx; k <= sp.winStartIdx + 14; k++) {
            if (bars1m[k].high > hi) hi = bars1m[k].high;
            if (bars1m[k].low < lo) lo = bars1m[k].low;
          }
          const entry = sp.close;
          const dirLong = dir === 'LONG';
          const mfeUsd = dirLong ? Math.max(0, hi - entry) : Math.max(0, entry - lo);
          const maeUsd = dirLong ? Math.max(0, entry - lo) : Math.max(0, hi - entry);
          const atrE = Math.max(1, sp.atr1m);
          const cvdAligned = Math.sign(sp.cvdNorm) === (dirLong ? 1 : -1);
          history.push({
            windowTime: sp.windowTime, remMins: sp.remMins, label: fmtNZ(sp.time * 1000),
            call: dirLong ? 'UP' : 'DOWN',
            grade: 'A',
            actual: sp.actualUp ? 'UP' : 'DOWN',
            win: isWin,
            regime: sp.regime,
            profile: entryTiming,
            cvdAlign: cvdAligned ? 'ALIGNED' : (Math.abs(sp.cvdNorm) < 0.15 ? 'NEUTRAL' : 'AGAINST'),
            distPtbAtr: +(Math.abs(entry - bars1m[sp.winStartIdx].open) / atrE).toFixed(2),
            mfeUsd: +mfeUsd.toFixed(1),
            maeUsd: +maeUsd.toFixed(1),
            mfeAtr: +(mfeUsd / atrE).toFixed(2),
            maeAtr: +(maeUsd / atrE).toFixed(2),
            prob: Math.round((dirLong ? pHat : 1 - pHat) * 100)
          });
        }
      }

      const brierScore = testSamples.length > 0 ? brierSum / testSamples.length : 0.25;
      const baseBrier = testSamples.length > 0 ? baseBrierSum / testSamples.length : 0.25;
      const brierSkillPct = baseBrier > 0 ? ((baseBrier - brierScore) / baseBrier) * 100 : 0;
      const baseWinPct = baseTotal > 0 ? (baseWins / baseTotal) * 100 : 50;
      const oosWinPct = oosWindows > 0 ? (oosWins / oosWindows) * 100 : 50;
      const profitFactor = oosWins / Math.max(1, oosWindows - oosWins);

      // Per-leg test Brier (pure IRLS α=0 / pure GBDT α=1, each with its own
      // Platt fit) — reported next to the ensemble so the blend contribution
      // is transparent.
      let irlsOnlyBrier = null, gbdtOnlyBrier = null;
      if (gbdt && testSamples.length) {
        const model0 = { ...fit, gbdt: null, blendAlpha: 0, plattA: platt0.a, plattB: platt0.b };
        const model1 = { ...fit, gbdt, blendAlpha: 1, plattA: platt1.a, plattB: platt1.b };
        let s0 = 0, s1 = 0;
        for (const sp of testSamples) {
          const y = sp.actualUp ? 1 : 0;
          s0 += (scoreFeaturesProb(sp.votes, sp.contFeatures, model0).prob - y) ** 2;
          s1 += (scoreFeaturesProb(sp.votes, sp.contFeatures, model1).prob - y) ** 2;
        }
        irlsOnlyBrier = s0 / testSamples.length;
        gbdtOnlyBrier = s1 / testSamples.length;
      }
      const calibration = {
        buckets: buckets.map(b => ({
          label: b.label,
          n: b.n,
          avgConf: b.n > 0 ? b.confSum / b.n : 0,
          winRate: b.n > 0 ? b.wins / b.n : null
        })),
        upN: upDirN,
        upWinRate: upDirN > 0 ? upDirWins / upDirN : null,
        dnN: dnDirN,
        dnWinRate: dnDirN > 0 ? dnDirWins / dnDirN : null,
        n: testSamples.length,
        brier: brierScore,
        profitFactor
      };
      return {
        weights: fit.weights, contWeights: fit.contWeights,
        featMean: fit.featMean, featStd: fit.featStd,
        bias: fit.bias, plattA: bestPlatt.a, plattB: bestPlatt.b, plattChop, plattCheap,
        gbdt: gbdt && bestAlpha > 0 ? gbdt : null,
        blendAlpha: gbdt ? bestAlpha : 0,
        irlsOnlyBrier, gbdtOnlyBrier, valBrierScore,
        featureImportance: gbdt ? gbdt.featureImportance : null,
        calConfig, brierScore, baseWinPct, oosWinPct,
        skillVsBaseline: brierSkillPct,
        oosEv: oosWindows ? evSum / oosWindows : 0, oosBreakEven: oosWindows ? askSum / oosWindows : 0,
        execCheap: {
          n: execCheapN,
          winPct: execCheapN ? (execCheapWins / execCheapN) * 100 : 0,
          bePct: execCheapN ? (execCheapCost / execCheapN) * 100 : 0,
          evPerTrade: execCheapN ? (execCheapEv / execCheapN) * 100 : 0
        },
        learnStats: { windows: oosWindows, wins: oosWins, aTotal: oosWindows, aWins: oosWins, upWins, upTotal, dnWins, dnTotal },
        windowHistory: history.reverse(),
        calibration,
        // v7 model-selection report (diagnostics only; not used for scoring).
        cvReport: {
          folds: folds.map(fd => ({ trainSamples: fd.tr.length, valSamples: fd.va.length, valFromW: fd.vs, valToW: fd.ve })),
          windows: nW, preTestSamples: preSamples.length, testSamples: testSamples.length,
          irls: { halfLifeDays: HALF_LIFE_DAYS, l2: IRLS_L2, oofBrier: bestIr.brier },
          gbdt: bestG ? { config: bestG.cfg.tag, nTrees: bestG.nTrees, oofBrier: bestG.brier } : null,
          blend: { alpha: gbdt ? bestAlpha : 0, oofBrier: valBrierScore, plattA: bestPlatt.a, plattB: bestPlatt.b, plattChop, chopOofN, plattCheap, cheapOofN },
          gate: gateTune,
          oosByRegime: REGIMES.map(r => ({ regime: r, calls: oosByRegime[r].n, winRate: oosByRegime[r].n ? oosByRegime[r].wins / oosByRegime[r].n : null }))
        }
      };
    }

    // =========================================================================
    // v13 SHORT-TERM CHART ENTRIES (display-only). Grades a CLOSED 1m bar as
    // a clean 5–15m directional entry from computeSharedFeatures() on
    // bars[0..idx] only. Deliberately independent of the 15m PTB call: the
    // feature row is built with ptb = the bar's own open so PTB distance
    // can't bias it, and nothing here feeds the live call, the A-gate,
    // Deep-Train, the journal or Copy Stats.
    // =========================================================================
    const ST_ENTRY_COOLDOWN = 12;    // min 1m bars between same-direction markers
    const ST_UPGRADE_WINDOW = 2;     // a B+ may be upgraded to A within this many bars
    const ST_STALE_RESET = 15;       // opposite side allowed after a full 15m with no marker

    function scoreShortTermChartEntry(feat) {
      if (!feat || !feat.cur) return null;
      const f = feat, cur = f.cur, atr = Math.max(1e-6, f.atr1m || 0);
      const rng = Math.max(1e-6, cur.high - cur.low);
      const closePos = (cur.close - cur.low) / rng;
      const num = (v) => (Number.isFinite(v) ? v : 0);
      const pick = (dir) => {
        const s = dir === 'LONG' ? 1 : -1;
        // Require trigger candle confirmation (never fire LONG on a red dump bar
        // or SHORT on a green pump bar) and block adverse CVD divergence/climax.
        const candleOk = s > 0
          ? ((cur.close > cur.open && closePos >= 0.52) || (num(f.wickReject) >= 0.85 && closePos >= 0.55))
          : ((cur.close < cur.open && closePos <= 0.48) || (num(f.wickReject) <= -0.85 && closePos <= 0.45));
        if (!candleOk) return null;
        if (s * num(f.cvdDiv) <= -0.45 || s * num(f.deltaClimax) <= -0.85) return null;

        let best = null;
        const take = (grade, kind, why) => {
          if (!best || (grade === 'A' && best.grade !== 'A')) best = { side: dir, grade, kind, why };
        };

        // ---- Leg 1: trend / expansion pullback bounce (never chase spikes) ----
        if (f.regime === 'TREND' || f.regime === 'EXPAND') {
          const emaAligned = s * (f.e9 - f.e21) > 0;
          const biasAligned = s * num(f.erTrend) > 0.15 || s * num(f.htf1hBias) > 0.10;
          const location = s * num(f.pullbackScore) > 0 || s * num(f.mssStruct) > 0.20 || s * num(f.fvgProx) > 0.20;
          const notStretched = s * num(f.vwapBandPos) < 1.60 && (s > 0 ? f.rsi < 68 : f.rsi > 32) && s * num(f.pullbackScore) > -0.75;
          if (emaAligned && biasAligned && location && notStretched) {
            if (s * num(f.cvdNorm) > 0.15 && s * num(f.cvdN5) > 0.10) {
              take('A', 'trend', 'pullback bounce + flow');
            } else if (s * num(f.cvdNorm) > 0.08) {
              take('B', 'trend', 'pullback bounce');
            }
          }
        }

        // ---- Leg 2: pure range-chop Supply/Demand rejection (never fade trends) ----
        const flatMacro = f.regime === 'CHOP' && Math.abs(num(f.erTrend)) < 0.35 && Math.abs(num(f.htf1hBias)) < 0.45;
        if (flatMacro) {
          const atEdge = s > 0 ? num(f.posInRange) <= 0.20 : num(f.posInRange) >= 0.80;
          const trigger = s * num(f.liqSweep) > 0 || f.sweepSignal === s || s * num(f.wickReject) >= 0.85;
          const vp = s > 0 ? f.vpvrSupport : f.vpvrResistance;
          const location = s > 0
            ? (cur.low <= f.support + atr * 0.55 || (Number.isFinite(vp) && Math.abs(cur.low - vp) <= atr * 0.55) || num(f.vwapBandPos) <= -0.85)
            : (cur.high >= f.resistance - atr * 0.55 || (Number.isFinite(vp) && Math.abs(cur.high - vp) <= atr * 0.55) || num(f.vwapBandPos) >= 0.85);
          const flow = s * num(f.cvdAbsorption) >= 0.45 || s * num(f.cvdDiv) >= 0.50 || (s * num(f.cvdN1) > 0.10 && s * num(f.cvdN5) > 0.10);
          if (atEdge && trigger && location && flow) {
            take('A', 'sweep', 'supply/demand reclaim + flow');
          } else if (atEdge && trigger && location && s * num(f.cvdNorm) > -0.15) {
            take('B', 'sweep', 'supply/demand reclaim');
          }
        }
        return best;
      };
      const L = pick('LONG'), S = pick('SHORT');
      if (L && S) {
        if (L.grade === S.grade) return null;
        return L.grade === 'A' ? L : S;
      }
      return L || S || null;
    }

    // Scans CLOSED 1m bars [fromIdx..toIdx] (each scored on bars[0..idx]) and
    // applies the anti-spam rules: >= ST_ENTRY_COOLDOWN bars between
    // same-direction markers (except a B+ -> A upgrade within
    // ST_UPGRADE_WINDOW bars, which replaces the B+), and the opposite side
    // only after an EMA flip, a structure break in its favour, the last
    // marker being invalidated, or ST_STALE_RESET bars of silence.
    function scanShortTermChartEntries(bars, opts) {
      const o = opts || {};
      if (!bars || bars.length < 40) return [];
      const toIdx = Math.min(bars.length - 1, Number.isFinite(o.toIdx) ? o.toIdx : bars.length - 1);
      const fromIdx = Math.max(35, Number.isFinite(o.fromIdx) ? o.fromIdx : 35);
      const allowLong = o.sideMode !== 'short';
      const allowShort = o.sideMode !== 'long';
      const closes = bars.map(b => b.close);
      const e9a = calcEMA(closes, 9), e21a = calcEMA(closes, 21), e50a = calcEMA(closes, 50);
      const rsiA = calcRSISeries(closes, 14);
      const out = [];
      const lastBy = { LONG: null, SHORT: null };
      let lastAny = null;
      for (let idx = fromIdx; idx <= toIdx; idx++) {
        const cur = bars[idx];
        // Track invalidation of the latest marker per side using closes up to idx only.
        for (const side of ['LONG', 'SHORT']) {
          const pm = lastBy[side];
          if (pm && !pm.invalidated && (side === 'LONG' ? 1 : -1) * (cur.close - pm.entry) <= -0.5 * Math.max(1e-6, pm.atr)) pm.invalidated = true;
        }
        const feat = computeSharedFeatures(bars, idx, cur.open, 10, null, null, e9a, e21a, e50a, rsiA);
        const sig = scoreShortTermChartEntry(feat);
        if (!sig) continue;
        if ((sig.side === 'LONG' && !allowLong) || (sig.side === 'SHORT' && !allowShort)) continue;
        const s = sig.side === 'LONG' ? 1 : -1;
        const emaSign = Math.sign(feat.e9 - feat.e21);

        const prev = lastBy[sig.side];
        // A same-side marker whose entry was already invalidated (close
        // 0.5 ATR through it) needs a fresh structure break, an EMA flip in
        // its favour, or ST_STALE_RESET quiet bars before that side fires
        // again: no re-buying a falling knife every 8 bars.
        if (prev && prev.invalidated && !(s * (feat.mssStruct || 0) > 0 || (emaSign === s && prev.emaSign !== s) || idx - prev.idx >= ST_STALE_RESET)) continue;
        let replace = null;
        if (prev && idx - prev.idx < ST_ENTRY_COOLDOWN) {
          if (sig.grade === 'A' && prev.grade === 'B' && idx - prev.idx <= ST_UPGRADE_WINDOW && lastAny === prev) replace = prev;
          else continue;
        }
        if (!replace && lastAny && lastAny.side !== sig.side) {
          const ls = lastAny.side === 'LONG' ? 1 : -1;
          const flipped = emaSign === s && lastAny.emaSign !== s;
          const structure = s * (feat.mssStruct || 0) > 0;
          const invalidated = ls * (cur.close - lastAny.entry) <= -0.5 * Math.max(1e-6, lastAny.atr);
          const stale = idx - lastAny.idx >= ST_STALE_RESET;
          if (!(flipped || structure || invalidated || stale)) continue;
        }
        const m = { idx, time: cur.time, side: sig.side, grade: sig.grade, kind: sig.kind, why: sig.why,
                    entry: cur.close, atr: feat.atr1m, emaSign, regime: feat.regime };
        if (replace) { const k = out.indexOf(replace); if (k >= 0) out.splice(k, 1); }
        out.push(m);
        lastBy[sig.side] = m;
        lastAny = m;
      }
      return out;
    }
  

const QUANT_CORE_FNS = ['clamp', 'normCDF', 'gateTimeProgress', 'gateDynamicZ', 'gateProbConvictionFloor', 'kellyStake', 'fmtNZ', 'calcEMA', 'calcRSI', 'calcRSISeries', 'computeVPVR', 'calcKaufmanER', 'calcAtr5mFrom1m', 'computeSwingStructure', 'computeFvgProximity', 'computeSharedFeatures', 'computeRegimeGate', 'standardizeFeatures', 'solveLinearSystem', 'scoreFeaturesProb', 'fitLogisticIRLS', 'fitPlattScaling', 'fitGBDTEnsemble', 'gbdtPredictLogit', 'gbdtFeatureNames', 'fitPlattOnLogits', 'regimeGateAdjust', 'evaluateAGate', 'diagnoseCallLoss', 'onlineLearnUpdate', 'marketSurpriseScale', 'updateRegimeLossAdj', 'regimeLossDz', 'rebuildLossAutopsies', 'replayJournalLearning', 'runWalkForwardTrainOnBars', 'scoreShortTermChartEntry', 'scanShortTermChartEntries'];
module.exports = {
  clamp,
  normCDF,
  gateTimeProgress,
  gateDynamicZ,
  gateProbConvictionFloor,
  kellyStake,
  fmtNZ,
  calcEMA,
  calcRSI,
  calcRSISeries,
  computeVPVR,
  calcKaufmanER,
  calcAtr5mFrom1m,
  computeSwingStructure,
  computeFvgProximity,
  computeSharedFeatures,
  computeRegimeGate,
  standardizeFeatures,
  solveLinearSystem,
  scoreFeaturesProb,
  fitLogisticIRLS,
  fitPlattScaling,
  fitGBDTEnsemble,
  gbdtPredictLogit,
  gbdtFeatureNames,
  fitPlattOnLogits,
  regimeGateAdjust,
  evaluateAGate,
  diagnoseCallLoss,
  onlineLearnUpdate,
  marketSurpriseScale,
  updateRegimeLossAdj,
  regimeLossDz,
  rebuildLossAutopsies,
  replayJournalLearning,
  createOosReplay,
  runWalkForwardTrainOnBars,
  scoreShortTermChartEntry,
  scanShortTermChartEntries
};
