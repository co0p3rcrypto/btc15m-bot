"""Read-only Binance public klines and historical rates for the seven fixed pairs. No key."""
import json
from public_archive import BASE, ROOT, get, verified_csv
from datetime import date, timedelta
import numpy as np

PAIRS = 'BTC ETH SOL BNB XRP LINK AVAX'.split()
FROM, START, END = 1777593600, 1781512200, 1797237000
MINUTES = (END - FROM) // 60
def verified(coin, kind, when):
    name = f'{coin}-1m-{when}.zip'
    url = f'{BASE}{kind}/klines/{coin}/1m/{name}'
    for row in verified_csv(url):
        if row[0] in ('open_time','openTime'): continue
        yield row

def collect(coin):
    bars = np.full((MINUTES, 8), np.nan)
    chunks = [('monthly',f'2026-{m:02}') for m in range(5,12)]
    chunks += [('daily',(date(2026,12,1)+timedelta(days=k)).isoformat()) for k in range(14)]
    for kind, when in chunks:
        for row in verified(coin,kind,when):
            ts = int(row[0])
            if ts % 60000 or int(row[6]) != ts + 59999: raise ValueError('Off grid')
            i = (ts//1000 - FROM)//60
            if i < 0 or i >= MINUTES: continue
            if np.isfinite(bars[i,0]): raise ValueError('Duplicate bar')
            bars[i,:] = [float(row[j]) for j in (1,2,3,4,5,7,9,10)]
    if not np.isfinite(bars).all(): raise ValueError('Missing bars '+coin+' '+str(np.isnan(bars[:,0]).sum()))
    if np.any((bars[:,2] <= 0) | (bars[:,1] < np.maximum(bars[:,0],bars[:,3])) | (bars[:,2]>np.minimum(bars[:,0],bars[:,3])) | (bars[:,4]<0)):
        raise ValueError('Bad OHLC '+coin)
    bars.astype('<f8').tofile(ROOT/(coin+'.f64'))
    rates=[]
    t=START*1000
    while t < END*1000:
        url=f'https://fapi.binance.com/fapi/v1/fundingRate?symbol={coin}&startTime={t}&endTime={END*1000-1}&limit=1000'
        batch=json.loads(get(url))
        if not batch: break
        if not isinstance(batch,list) or batch[0]['fundingTime']<t or any(x['symbol']!=coin for x in batch): raise ValueError('Bad funding')
        rates+=batch
        t=batch[-1]['fundingTime']+1
    times=np.array([x['fundingTime'] for x in rates])
    if len(times)<540 or np.min(np.diff(times))<=0 or np.max(np.diff(times))>9*3600*1000 or any(float(x['markPrice'])<=0 for x in rates):
        raise ValueError('Missing or duplicate payment '+coin)
    (ROOT/(coin+'-rates.json')).write_text(json.dumps(rates))
    print(coin,len(bars),'minutes',len(rates),'rates',flush=True)
if __name__=='__main__':
    for s in PAIRS: collect(s+'USDT')
