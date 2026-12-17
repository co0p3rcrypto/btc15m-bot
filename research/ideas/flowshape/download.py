"""Verified public Binance data only. No API keys or order endpoints."""
from pathlib import Path
from datetime import date,timedelta
import hashlib,subprocess,sys,time,zipfile
ROOT=Path(__file__).resolve().parents[2]/'data'/'flowshape'
SOURCES={'depth':'futures/um/daily/bookDepth','spot':'spot/daily/aggTrades','um':'futures/um/daily/aggTrades'}
def fetch(url,file):
    temp=file.with_suffix(file.suffix+'.tmp')
    subprocess.run(['curl','--fail','--silent','--show-error','--location','--retry','3','--max-time','320','--proto','=https','-o',temp,url],check=True)
    temp.replace(file)
def archive(which,d):
    prefix=SOURCES[which]
    name=f"BTCUSDT-{prefix.split('/')[-1]}-{d}.zip"
    path=ROOT/which/name
    path.parent.mkdir(parents=True,exist_ok=True)
    return path,f'https://data.binance.vision/data/{prefix}/BTCUSDT/{name}'
def verify(path):
    checksum=Path(str(path)+'.CHECKSUM').read_text().split()
    if len(checksum)!=2 or checksum[1].lstrip('*')!=path.name:raise ValueError('wrong checksum file')
    with path.open('rb') as f: sha=hashlib.file_digest(f,'sha256').hexdigest()
    if sha.lower()!=checksum[0].lower():raise ValueError('publisher checksum mismatch '+str(path))
    with zipfile.ZipFile(path) as z:
        files=z.infolist()
        if len(files)!=1 or Path(files[0].filename).name!=path.stem+'.csv' or files[0].file_size>4_000_000_000:
            raise ValueError('unexpected zip layout')
    return sha
def days(d0='2026-06-15',d1='2026-12-15'):
    t=date.fromisoformat(d0)
    while t<date.fromisoformat(d1):
        yield t
        t+=timedelta(days=1)
def get(which,d):
    path,url=archive(which,d)
    digest=Path(str(path)+'.CHECKSUM')
    if not digest.exists():fetch(url+'.CHECKSUM',digest)
    if not path.exists():fetch(url,path)
    return verify(path)
if __name__=='__main__':
    for which in sys.argv[1:] or SOURCES:
        failures=[]
        for i,d in enumerate(days()):
            try:get(which,d)
            except (ValueError,subprocess.CalledProcessError,zipfile.BadZipFile) as e:
                print('Missing or unverifiable',which,d,e,flush=True)
                failures.append(d)
                if len(failures)>4:raise
            if i%10==0:print(which,i,d,flush=True)
            time.sleep(.2)
        print('Done',which,i+1,len(failures),flush=True)
