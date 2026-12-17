#!/usr/bin/env python3
"""Download Binance USDT-M futures 1h klines and funding-rate history (monthly
bulk files from data.binance.vision), verify each zip against Binance's own
.CHECKSUM file, and build one complete-hourly-grid .npz per symbol.

Run:  python3 -I -B fetch_data.py            (idempotent; cached zips are re-verified)

Outputs (all under ./data, git-ignored):
  data/raw/<SYM>/*.zip          raw monthly files
  data/hourly/<SYM>.npz         open_ms, open, high, low, close, base_vol, quote_vol,
                                trades, taker_buy_quote, missing, funding (per-hour accrual)
  data/manifest.json            coverage summary (bars, gaps, funding events)

Downloaded files are treated as untrusted data: they are only parsed as CSV numbers.
"""
import sys
import os
import io
import csv
import json
import time
import zipfile
import hashlib
import urllib.request
import concurrent.futures as cf
from datetime import datetime, timezone

sys.dont_write_bytecode = True
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "data")
RAW = os.path.join(DATA, "raw")
HOURLY = os.path.join(DATA, "hourly")

SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT", "LTCUSDT", "DOGEUSDT", "BNBUSDT", "ADAUSDT"]
FIRST_MONTH = (2020, 10)  # indicator warm-up; evaluation starts 2021-01-01
LAST_MONTH = (2026, 11)   # latest complete month on 2026-12-17
BASE = "https://data.binance.vision/data/futures/um/monthly"
HOUR_MS = 3_600_000
UA = {"User-Agent": "research-script/1.0"}


def _ssl_context():
    """python.org builds on macOS ship without a CA bundle; use certifi's or the
    system one. Certificate verification is never disabled."""
    import ssl
    for cafile in (_certifi_path(), "/etc/ssl/cert.pem"):
        if cafile and os.path.exists(cafile):
            return ssl.create_default_context(cafile=cafile)
    return ssl.create_default_context()


def _certifi_path():
    try:
        import certifi
        return certifi.where()
    except Exception:  # noqa: BLE001
        return None


SSL_CTX = _ssl_context()


def month_list():
    y, m = FIRST_MONTH
    out = []
    while (y, m) <= LAST_MONTH:
        out.append(f"{y:04d}-{m:02d}")
        m += 1
        if m == 13:
            y, m = y + 1, 1
    return out


def http_get(url, retries=5):
    last = None
    for k in range(retries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=60, context=SSL_CTX) as resp:
                return resp.read()
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1.5 * (k + 1))
    raise RuntimeError(f"GET failed {url}: {last}")


def url_for(kind, sym, ym):
    if kind == "klines":
        return f"{BASE}/klines/{sym}/1h/{sym}-1h-{ym}.zip"
    return f"{BASE}/fundingRate/{sym}/{sym}-fundingRate-{ym}.zip"


def fetch_one(kind, sym, ym):
    d = os.path.join(RAW, sym)
    os.makedirs(d, exist_ok=True)
    url = url_for(kind, sym, ym)
    path = os.path.join(d, os.path.basename(url))
    expected = http_get(url + ".CHECKSUM").decode("ascii", "replace").split()[0].strip().lower()
    if os.path.exists(path):
        with open(path, "rb") as f:
            if hashlib.sha256(f.read()).hexdigest() == expected:
                return path, expected, "cached"
    blob = http_get(url)
    got = hashlib.sha256(blob).hexdigest()
    if got != expected:
        raise RuntimeError(f"checksum mismatch {url}: {got} != {expected}")
    with open(path + ".part", "wb") as f:
        f.write(blob)
    os.replace(path + ".part", path)
    time.sleep(0.05)
    return path, expected, "downloaded"


def read_csv_from_zip(path):
    with zipfile.ZipFile(path) as z:
        names = [n for n in z.namelist() if n.endswith(".csv")]
        if len(names) != 1:
            raise RuntimeError(f"unexpected zip content {path}: {z.namelist()}")
        text = z.read(names[0]).decode("ascii", "replace")
    rows = list(csv.reader(io.StringIO(text)))
    if rows and rows[0] and not rows[0][0].strip().lstrip("-").isdigit():
        rows = rows[1:]  # header present in newer files
    return [r for r in rows if r]


def utc_ms(y, m, d=1):
    return int(datetime(y, m, d, tzinfo=timezone.utc).timestamp() * 1000)


def build_symbol(sym, months):
    start_ms = utc_ms(*FIRST_MONTH)
    ly, lm = LAST_MONTH
    end_ms = utc_ms(ly + (lm == 12), 1 if lm == 12 else lm + 1)  # exclusive
    n = (end_ms - start_ms) // HOUR_MS
    open_ms = start_ms + HOUR_MS * np.arange(n, dtype=np.int64)
    cols = {k: np.full(n, np.nan) for k in ["open", "high", "low", "close", "base_vol", "quote_vol", "trades", "taker_buy_quote"]}
    seen = np.zeros(n, dtype=bool)
    bad_align = 0
    for ym in months:
        for r in read_csv_from_zip(os.path.join(RAW, sym, f"{sym}-1h-{ym}.zip")):
            t = int(r[0])
            if t > 10**14:  # microseconds (spot files since 2025); futures should be ms
                t //= 1000
            if t % HOUR_MS:
                bad_align += 1
                continue
            i = (t - start_ms) // HOUR_MS
            if i < 0 or i >= n:
                continue
            cols["open"][i] = float(r[1]); cols["high"][i] = float(r[2])
            cols["low"][i] = float(r[3]); cols["close"][i] = float(r[4])
            cols["base_vol"][i] = float(r[5]); cols["quote_vol"][i] = float(r[7])
            cols["trades"][i] = float(r[8]); cols["taker_buy_quote"][i] = float(r[10])
            seen[i] = True
    if not seen[0]:
        raise RuntimeError(f"{sym}: first bar missing")
    # Bars absent from the bulk dump: fill from Binance's public futures REST klines
    # (same contract). A few days in 2022 are missing from the monthly files for some symbols.
    rest_filled = np.zeros(n, dtype=bool)
    gaps = np.flatnonzero(~seen)
    if len(gaps):
        br = np.flatnonzero(np.diff(gaps) > 1)
        for a, b in zip(np.r_[gaps[0], gaps[br + 1]], np.r_[gaps[br], gaps[-1]]):
            url = (f"https://fapi.binance.com/fapi/v1/klines?symbol={sym}&interval=1h"
                   f"&startTime={int(open_ms[a])}&endTime={int(open_ms[b])}&limit=1500")
            try:
                rows = json.loads(http_get(url).decode("utf-8"))
            except Exception as e:  # noqa: BLE001
                print(f"  {sym}: REST gap fill failed ({e}); leaving flat bars")
                continue
            for r in rows:
                t = int(r[0])
                i = (t - start_ms) // HOUR_MS
                if t % HOUR_MS or i < a or i > b:
                    continue
                cols["open"][i] = float(r[1]); cols["high"][i] = float(r[2])
                cols["low"][i] = float(r[3]); cols["close"][i] = float(r[4])
                cols["base_vol"][i] = float(r[5]); cols["quote_vol"][i] = float(r[7])
                cols["trades"][i] = float(r[8]); cols["taker_buy_quote"][i] = float(r[10])
                seen[i] = True
                rest_filled[i] = True
            time.sleep(0.5)
    missing = ~seen
    # forward-fill missing bars as flat bars at the previous close, zero volume
    for i in np.flatnonzero(missing):
        c = cols["close"][i - 1]
        for k in ["open", "high", "low", "close"]:
            cols[k][i] = c
        for k in ["base_vol", "quote_vol", "trades", "taker_buy_quote"]:
            cols[k][i] = 0.0

    # funding: each settlement's rate accrues evenly over the hours since the previous one
    ev = []
    for ym in months:
        p = os.path.join(RAW, sym, f"{sym}-fundingRate-{ym}.zip")
        if not os.path.exists(p):
            continue
        for r in read_csv_from_zip(p):
            t = int(r[0])
            interval = int(float(r[1])) if len(r) >= 3 and r[1].strip() else 8
            rate = float(r[-1])
            ev.append((int(round(t / HOUR_MS)) * HOUR_MS, interval, rate))
    ev.sort()
    funding = np.zeros(n)
    covered = np.zeros(n, dtype=bool)
    prev_t = None
    for t, interval, rate in ev:
        h = interval if prev_t is None else max(1, min(interval, (t - prev_t) // HOUR_MS))
        i1 = (t - start_ms) // HOUR_MS
        i0 = i1 - h
        prev_t = t
        a, b = max(i0, 0), min(i1, n)
        if a < b:
            funding[a:b] += rate / h
            covered[a:b] = True
    os.makedirs(HOURLY, exist_ok=True)
    np.savez(os.path.join(HOURLY, f"{sym}.npz"), open_ms=open_ms, missing=missing, funding=funding,
             funding_covered=covered, rest_filled=rest_filled, **cols)
    return {
        "bars": int(n), "missing_bars": int(missing.sum()), "bars_filled_from_rest": int(rest_filled.sum()),
        "misaligned_rows_dropped": int(bad_align),
        "first_open_utc": datetime.fromtimestamp(open_ms[0] / 1000, timezone.utc).isoformat(),
        "last_open_utc": datetime.fromtimestamp(open_ms[-1] / 1000, timezone.utc).isoformat(),
        "funding_events": len(ev), "funding_hours_uncovered": int((~covered).sum()),
        "funding_mean_8h_equiv_pct": float(funding[covered].mean() * 8 * 100) if covered.any() else None,
    }


def main():
    months = month_list()
    jobs = [(k, s, ym) for s in SYMBOLS for ym in months for k in ("klines", "funding")]
    status = {"downloaded": 0, "cached": 0}
    failures = []
    with cf.ThreadPoolExecutor(max_workers=4) as ex:
        futs = {ex.submit(fetch_one, *j): j for j in jobs}
        for f in cf.as_completed(futs):
            j = futs[f]
            try:
                _, _, st = f.result()
                status[st] += 1
            except Exception as e:  # noqa: BLE001
                failures.append({"job": list(j), "error": str(e)})
    print(f"files: {status}, failures: {len(failures)}")
    klines_fail = [x for x in failures if x["job"][0] == "klines"]
    if klines_fail:
        print(json.dumps(klines_fail[:10], indent=1))
        sys.exit(1)
    summary = {"source": BASE, "symbols": {}, "months": [months[0], months[-1]],
               "funding_download_failures": failures, "built_utc": datetime.now(timezone.utc).isoformat()}
    for s in SYMBOLS:
        summary["symbols"][s] = build_symbol(s, months)
        print(s, summary["symbols"][s])
    with open(os.path.join(DATA, "manifest.json"), "w") as f:
        json.dump(summary, f, indent=1)


if __name__ == "__main__":
    main()
