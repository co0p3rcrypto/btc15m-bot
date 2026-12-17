"""One-second public spot history. Strict month boundaries and publisher hashes."""
import csv,hashlib,io,subprocess,sys,zipfile,datetime as dt
from pathlib import Path
import numpy as np
root=Path('research/data/outside')
def stamp(y,m):return int(dt.datetime(y,m,1,tzinfo=dt.timezone.utc).timestamp())
def readmonth(date):
    y,m=map(int,date.split('-'))
    start=stamp(y,m)
    stop=stamp(y,m+1) if m<12 else stamp(y+1,1)
    fname=f'BTCUSDT-1s-{date}.zip'
    f=root/fname
    url='https://data.binance.vision/data/spot/monthly/klines/BTCUSDT/1s/'+fname
    def get(s):return subprocess.check_output(['curl','-fsSL','--max-time','600','--retry','3',s])
    if not f.exists():f.write_bytes(get(url))
    sha=get(url+'.CHECKSUM').decode().split()[0]
    assert hashlib.sha256(f.read_bytes()).hexdigest()==sha
    data=np.full(stop-start,np.nan,dtype=np.float32)
    last=start-1
    with zipfile.ZipFile(f) as z:
        assert len(z.namelist())==1
        for r in csv.reader(io.TextIOWrapper(z.open(z.namelist()[0]))):
            raw=int(r[0])
            t=raw//(1000000 if raw>1e14 else 1000)
            assert last<t<stop and float(r[4])>0
            last=t
            data[t-start]=r[4]
    data.tofile(root/f'{date}.f32')
    print(date,start,stop,len(data),int((~np.isfinite(data)).sum()),flush=True)
if __name__=='__main__':
    for date in sys.argv[1:]:readmonth(date)
