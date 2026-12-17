"""Read-only Hyperliquid info-API client with a process-wide rate limit and 429 backoff.

Public POST https://api.hyperliquid.xyz/info only. No accounts, no signing.
MIN_INTERVAL is the minimum gap between requests from this process (default 0.6 s, i.e. <= 1.67 req/s).
Heavy requests (candleSnapshot / fundingHistory, weight ~20 + items/60) should pass weight_gap to slow further.
"""
import json, time, urllib.request, urllib.error, os, sys, ssl
try:
    import certifi
    _CTX = ssl.create_default_context(cafile=certifi.where())
except ImportError:  # pragma: no cover
    _CTX = ssl.create_default_context()

URL = 'https://api.hyperliquid.xyz/info'
MIN_INTERVAL = float(os.environ.get('HL_MIN_INTERVAL', '0.6'))
_last = [0.0]
N_REQ = [0]
N_429 = [0]


def post(body, extra_gap=0.0, tries=8, timeout=20):
    for attempt in range(tries):
        wait = _last[0] + MIN_INTERVAL + extra_gap - time.time()
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.time()
        N_REQ[0] += 1
        req = urllib.request.Request(URL, data=json.dumps(body).encode(),
                                     headers={'Content-Type': 'application/json'})
        try:
            with urllib.request.urlopen(req, timeout=timeout, context=_CTX) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code == 429:
                N_429[0] += 1
                back = min(120, 5 * 2 ** attempt)
                print(f'[hl] 429 on {body.get("type")} - backing off {back}s', file=sys.stderr, flush=True)
                time.sleep(back)
                continue
            if 500 <= e.code < 600:
                time.sleep(min(60, 3 * 2 ** attempt))
                continue
            raise
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            print(f'[hl] network error on {body.get("type")}: {e} (attempt {attempt + 1})', file=sys.stderr, flush=True)
            time.sleep(min(60, 3 * 2 ** attempt))
            continue
    raise RuntimeError(f'failed after {tries} tries: {body}')
