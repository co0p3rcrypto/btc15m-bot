import hashlib,subprocess,zipfile,io,csv,json
from pathlib import Path
def load(kind):
    data={}
    for day in [14,15,16]:
        u=f'https://data.binance.vision/data/{kind}/daily/klines/BTCUSDT/1m/BTCUSDT-1m-2026-12-{day}.zip'
        def get(url):return subprocess.check_output(['curl','-fsSL','--retry','2',url])
        b=get(u)
        assert hashlib.sha256(b).hexdigest()==get(u+'.CHECKSUM').decode().split()[0]
        z=zipfile.ZipFile(io.BytesIO(b))
        for r in csv.reader(io.TextIOWrapper(z.open(z.namelist()[0]))):
            if not r[0].isdigit():continue
            t=int(r[0])//(1000000 if kind=='spot' else 1000)
            data[t]=(float(r[4]),2*float(r[9])/float(r[5])-1 if float(r[5]) else 0)
    return data
s,f=load('spot'),load('futures/um')
hits={}
for t in range(1797237000,1797465600,900):
    p,u=s[t+240];v=f[t+240][1]
    if min(abs(u),abs(v))>=.2 and u*v<0 and u*(p-s[t+180][0])<0:hits[t]=u<0
Path('research/data/pressure-check.json').write_text(json.dumps(hits))
print(len(hits))
