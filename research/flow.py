"""Regenerate prior-minute BTCUSDT taker imbalance. Public data, no credentials."""
import csv, hashlib, io, json, subprocess, zipfile
from pathlib import Path
root = Path('data/flow')
root.mkdir(parents=True, exist_ok=True)
out = {}
hashes = {}
for date in ['2026-09','2026-10','2026-11']+[f'2026-12-{i:02d}' for i in range(1,15)]:
    freq = 'monthly' if len(date)==7 else 'daily'
    file = f'BTCUSDT-1m-{date}.zip'
    url = f'https://data.binance.vision/data/spot/{freq}/klines/BTCUSDT/1m/{file}'
    def load(suffix):
        path = root/(file+suffix)
        if not path.exists():
            data = subprocess.check_output(['curl','-fsSL','--retry','3','--max-time','30',url+suffix])
            path.write_bytes(data)
        return path.read_bytes()
    data = load('')
    hashes[file] = hashlib.sha256(data).hexdigest()
    if hashes[file] != load('.CHECKSUM').decode().split()[0]:
        raise ValueError(file)
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        for r in csv.reader(io.TextIOWrapper(archive.open(file.replace('.zip','.csv')))):
            end = (int(r[6])+1)//1000000
            assert end*1000000-int(r[0])==60000000 and end not in out and end%60==0
            assert 0<=float(r[9])<=float(r[5])
            out[end] = [2*float(r[9])-float(r[5]),float(r[1]),float(r[4])]
    print(date,len(out),flush=True)
(root/'minutes.json').write_text(json.dumps(out))
(root/'hashes.json').write_text(json.dumps(hashes,indent=2))
