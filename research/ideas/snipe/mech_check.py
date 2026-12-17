"""Empirical check of the funding mechanic: is a position opened in the last ~2 minutes before T paid the full hour?

Uses the 'mech' records written by recorder.mjs: for takers on the receiving side in [T-120s, T),
their fills in [T-180s, T+1s] (public userFillsByTime) and funding ledger at T (public userFunding).
A case qualifies if the first fill in the coin opened from flat (startPosition == 0) before T and the position size at T
can be rebuilt from the fills. Then compare the paid amount with |szi| * oracle(T) * |rate| (full hour) and with
the time-weighted alternative (held seconds / 3600). Addresses are not printed.
Usage: python3 -I mech_check.py
"""
import json, gzip, glob

LIVE = '/Users/cooperthorne/Downloads/btc15m-bot/research/data/snipe/live'
OUT = '/Users/cooperthorne/Downloads/btc15m-bot/research/ideas/snipe/mech_result.json'


def main():
    cases = []
    for f in sorted(glob.glob(f'{LIVE}/cycle_*.json.gz')):
        rec = json.loads(gzip.open(f).read())
        T = rec['T']
        c0 = next((t for t in rec['ctxTicks'] if t['off'] == 0), None)
        for m in rec.get('mech', []):
            fills = sorted([x for x in m['fills'] if x['time'] < T], key=lambda x: x['time'])
            if not fills:
                continue
            first = fills[0]
            opened_flat = abs(float(first['startPosition'])) < 1e-12
            pos = float(first['startPosition'])
            for x in fills:
                pos += float(x['sz']) * (1 if x['side'] == 'B' else -1)
            fund = [x for x in (m.get('funding') or []) if T <= x['time'] < T + 60000]
            dex = m['coin'].split(':')[0] if ':' in m['coin'] else 'main'
            orc = None
            if c0:
                a = c0['ctx'].get(dex, {}).get(m['coin'])
                orc = a[2] if a else None
            row = dict(T=rec['iso'], coin=m['coin'], opened_flat=opened_flat, open_secs_before_T=round((T - first['time']) / 1000, 1),
                       pos_at_T_from_fills=pos, n_fills=len(fills), paid=None)
            if fund:
                d = fund[0]['delta']
                szi, usdc, rate = float(d['szi']), float(d['usdc']), float(d['fundingRate'])
                full = -szi * (orc or 0) * rate
                held = (T - first['time']) / 1000
                row.update(paid=True, szi=szi, usdc=usdc, rate=rate, nSamples=d.get('nSamples'), oracle=orc,
                           full_hour_expected=round(full, 6), ratio_to_full=round(usdc / full, 4) if full else None,
                           time_weighted_expected=round(full * held / 3600, 6), szi_matches_fills=abs(szi - pos) < 1e-9 * max(1, abs(pos)) + 1e-9)
            else:
                row.update(paid=False, funding_rows=len(m.get('funding') or []) if m.get('funding') is not None else None)
            cases.append(row)
    json.dump(cases, open(OUT, 'w'), indent=1)
    for c in cases:
        print(c)
    q = [c for c in cases if c['opened_flat'] and c.get('paid') and c.get('szi_matches_fills')]
    print(f'\nqualifying (opened from flat before T, paid at T, szi matches fills): {len(q)}')
    for c in q:
        print(f"  {c['T']} {c['coin']} opened {c['open_secs_before_T']}s before T; paid/full-hour = {c['ratio_to_full']}; time-weighted would be {c['time_weighted_expected']:.6f} vs paid {c['usdc']:.6f}")


if __name__ == '__main__':
    main()
