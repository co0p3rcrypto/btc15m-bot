// Fair values for HIP-4 BTC/ETH price outcomes from the Deribit option smile.
// Read-only: Deribit public book summary + Hyperliquid perp mids.
// digital(K) = N(d2) - vega * dSigma/dK   (smile-adjusted Black-Scholes digital)
// scalar Long  = (C(L) - C(H)) / (H - L)
// one-touch    ~ 2 * P(S_T beyond barrier)   (driftless reflection approximation)

const SQ2 = Math.SQRT2;
export function ncdf(x) { // Abramowitz-Stegun 7.1.26 via erf
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / SQ2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}
export const npdf = (x) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);

const MON = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
export function deribitExpiryMs(code) { // 18DEC26 -> 08:00 UTC
  const m = /^(\d{1,2})([A-Z]{3})(\d{2})$/.exec(code); if (!m) return null;
  return Date.UTC(2000 + +m[3], MON[m[2]], +m[1], 8, 0);
}

// chain: Deribit get_book_summary_by_currency result (kind=option)
export function buildSmiles(result) {
  const byExp = new Map();
  for (const o of result) {
    const [, exp, k, cp] = o.instrument_name.split('-');
    if (cp !== 'C' || o.mark_iv == null) continue;
    const e = byExp.get(exp) || { exp, t: deribitExpiryMs(exp), F: o.underlying_price, pts: [] };
    e.pts.push({ K: +k, iv: o.mark_iv / 100 });
    byExp.set(exp, e);
  }
  for (const e of byExp.values()) e.pts.sort((a, b) => a.K - b.K);
  return [...byExp.values()].filter((e) => e.t).sort((a, b) => a.t - b.t);
}

function ivAt(e, K) { // linear in strike, flat outside
  const p = e.pts; if (!p.length) return null;
  if (K <= p[0].K) return { iv: p[0].iv, slope: 0 };
  if (K >= p[p.length - 1].K) return { iv: p[p.length - 1].iv, slope: 0 };
  let i = 1; while (p[i].K < K) i++;
  const a = p[i - 1], b = p[i];
  const slope = (b.iv - a.iv) / (b.K - a.K);
  return { iv: a.iv + slope * (K - a.K), slope };
}

// Pick the Deribit expiry used for a settlement time: the first expiry at or after it
// (same-day 08:00 for 06:00 settlements), else the last one before it.
export function pickExpiry(smiles, tMs) {
  return smiles.find((e) => e.t >= tMs) || smiles[smiles.length - 1];
}

// S: the settlement reference now (Hyperliquid perp mark/mid). Smile is read at the
// Deribit strike with the same moneyness (K * F/S) so basis between venues cancels.
export function digital(smiles, S, K, tMs, nowMs) {
  const e = pickExpiry(smiles, tMs); const tau = (tMs - nowMs) / (365 * 864e5);
  if (!e || tau <= 0) return null;
  const Kd = K * e.F / S; const v = ivAt(e, Kd); if (!v) return null;
  const sig = v.iv, srt = sig * Math.sqrt(tau);
  const d1 = (Math.log(S / K) + 0.5 * sig * sig * tau) / srt, d2 = d1 - srt;
  const vega = S * npdf(d1) * Math.sqrt(tau); // per unit sigma
  const slope = v.slope * e.F / S; // dSigma/dK in settlement-strike units
  const p = ncdf(d2) - vega * slope;
  return { p: Math.min(1, Math.max(0, p)), iv: sig, exp: e.exp, tauH: tau * 8760 };
}

export function callPrice(smiles, S, K, tMs, nowMs) {
  const e = pickExpiry(smiles, tMs); const tau = (tMs - nowMs) / (365 * 864e5);
  const v = ivAt(e, K * e.F / S); const sig = v.iv, srt = sig * Math.sqrt(tau);
  const d1 = (Math.log(S / K) + 0.5 * sig * sig * tau) / srt, d2 = d1 - srt;
  return S * ncdf(d1) - K * ncdf(d2);
}

export function scalarLong(smiles, S, L, H, tMs, nowMs) {
  return (callPrice(smiles, S, L, tMs, nowMs) - callPrice(smiles, S, H, tMs, nowMs)) / (H - L);
}

export function oneTouch(smiles, S, B, tMs, nowMs) {
  const d = digital(smiles, S, B, tMs, nowMs); if (!d) return null;
  const pBeyond = B >= S ? d.p : 1 - d.p;
  return { ...d, p: Math.min(1, 2 * pBeyond) };
}
