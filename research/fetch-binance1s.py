"""Binance BTCUSDT 1-second klines, 1 Jun - 15 Dec 2026 -> research/data/btc1s-{close,flow}.f32.
Index i = second (T0 + i). Close carried forward over empty seconds; flow = 2*takerBuy - volume (BTC). Public data."""
import csv, io, zipfile, subprocess, hashlib, numpy as np
from pathlib import Path
from datetime import date, timedelta
root=Path('research/data'); cache=root/'binance1s'; cache.mkdir(parents=True,exist_ok=True)
T0=1780272000; T1=1797292800  # 2026-06-01 .. 2026-12-15 UTC
n=T1-T0; close=np.full(n,np.nan,dtype=np.float64); flow=np.zeros(n,dtype=np.float32)
files=[(f'monthly/klines/BTCUSDT/1s/BTCUSDT-1s-2026-{m:02d}.zip') for m in range(6,12)]
d=date(2026,12,1)
while d<date(2026,12,15): files.append(f'daily/klines/BTCUSDT/1s/BTCUSDT-1s-{d.isoformat()}.zip'); d+=timedelta(1)
for f in files:
    url='https://data.binance.vision/data/spot/'+f; p=cache/f.split('/')[-1]
    if not p.exists(): p.write_bytes(subprocess.check_output(['curl','-fsSL','--retry','3','--max-time','600',url]))
    chk=subprocess.check_output(['curl','-fsSL','--retry','3',url+'.CHECKSUM']).decode().split()[0]
    assert hashlib.sha256(p.read_bytes()).hexdigest()==chk,f
    with zipfile.ZipFile(p) as z:
        name=z.namelist()[0]
        for r in csv.reader(io.TextIOWrapper(z.open(name))):
            t=int(r[0]); t=t//1000000 if t>1e14 else t//1000
            i=t-T0
            if 0<=i<n: close[i]=float(r[4]); flow[i]=2*float(r[9])-float(r[5])
    print(f, flush=True)
# carry forward
mask=np.isnan(close); idx=np.where(~mask,np.arange(n),0); np.maximum.accumulate(idx,out=idx); close=close[idx]
print('missing seconds',int(mask.sum()))
close.astype(np.float32).tofile(root/'btc1s-close.f32'); flow.tofile(root/'btc1s-flow.f32')
print('done',n)
