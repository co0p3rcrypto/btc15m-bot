"""Public minute bars for independent spot routes. Local data only, no exchange credentials."""
from pathlib import Path
from datetime import date, timedelta
import hashlib,sys,subprocess,time,zipfile
ROOT=Path(__file__).resolve().parents[2]/'data'/'triangle'
SYMBOLS=('BTCUSDT','BTCUSDC','USDCUSDT','BTCEUR','EURUSDT','ETHUSDT','ETHBTC','SOLUSDT','SOLBTC')
def dates():
    for yr in range(2023,2027):
        for mon in range(1,13):
            if yr==2026 and mon>11:break
            yield f'{yr}-{mon:02d}'
    for d in range(1,15):yield f'2026-12-{d:02d}'
def source(sym,key):
    assert sym in SYMBOLS and key in dates()
    period='monthly' if len(key)==7 else 'daily'
    name=f'{sym}-1m-{key}.zip'
    return ROOT/sym/name,f'https://data.binance.vision/data/spot/{period}/klines/{sym}/1m/{name}'
def get(url,file):
    tmp=Path(str(file)+'.part')
    result=subprocess.run(['curl','-sSL','--fail','--show-error','--max-time','120','--retry','3',
        '--proto','=https','--output',tmp,'--write-out','%{http_code}',url],capture_output=True,text=True)
    if result.stdout=='404':return False
    if result.returncode!=0:raise OSError(result.stderr)
    tmp.replace(file)
    return True
def verify(file):
    side=Path(str(file)+'.CHECKSUM')
    sha,filename=side.read_text().strip().split()
    if filename.lstrip('*')!=file.name:raise ValueError('wrong file name')
    with file.open('rb') as f:
        if hashlib.file_digest(f,'sha256').hexdigest()!=sha:raise ValueError('bad checksum')
    with zipfile.ZipFile(file) as z:
        entries=z.infolist()
        if len(entries)!=1 or Path(entries[0].filename).name!=file.stem+'.csv' or entries[0].file_size>20_000_000:
            raise ValueError('unexpected zip format')
    return sha
def acquire(sym,key):
    f,url=source(sym,key)
    f.parent.mkdir(exist_ok=True,parents=True)
    side=Path(str(f)+'.CHECKSUM')
    if not side.exists() and not get(url+'.CHECKSUM',side):return
    if not f.exists() and not get(url,f):return
    return verify(f)
if __name__=='__main__':
    for sym in sys.argv[1:] or SYMBOLS:
        missing=[]
        for key in dates():
            try:
                if not acquire(sym,key):missing.append(key)
            except OSError as e:
                print(sym,key,e,flush=True);missing.append(key)
            time.sleep(.18)
        print(sym,'missing',missing,flush=True)
