"""Download public weather station records from Iowa Environmental Mesonet, sequentially."""
import json,subprocess,time,hashlib
from pathlib import Path
from urllib.parse import urlencode
here=Path(__file__).resolve().parent
root=here.parents[1]/'data'/'afternoon'
sites=json.loads((here.parent/'weather2'/'cities.json').read_text())

def get(site):
    icao=site['icao']
    st=icao[1:] if icao.startswith('K') else icao
    file=root/(icao+'.csv')
    if not file.exists():
        query=dict(station=st,data=['tmpf','metar'],year1=2019,month1=10,day1=1,year2=2026,month2=12,day2=1,
                   tz='Etc/UTC',format='onlycomma',latlon='no',missing='M',trace='T',direct='no',report_type=[3,4])
        url='https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?'+urlencode(query,doseq=True)
        t=file.with_suffix('.part')
        subprocess.run(['curl','--compressed','-fsSL','--max-time','300','--retry','3','--retry-all-errors','--retry-delay','45','-o',t,url],check=True)
        with t.open('rb') as f:
            if f.readline().strip()!=b'station,valid,tmpf,metar' or not f.readline().startswith((st+',').encode()):
                raise ValueError('bad header '+str(t))
        with t.open() as f:
            first=f.readline()
            data=f.readlines()
            if len(data)<15000 or not data[0].split(',')[1].startswith('2019-') or not data[-1].split(',')[1].startswith('2026-11'):
                raise ValueError(f"Incomplete station archive {icao}")
        t.replace(file)
    x=file.read_bytes()
    print(icao,len(x),x.count(b'\n'),flush=True)
    return hashlib.sha256(x).hexdigest()
if __name__=='__main__':
    root.mkdir(parents=True,exist_ok=True)
    checks={}
    for s in sites.values():
        if checks and not (root/(s['icao']+'.csv')).exists():time.sleep(10)
        checks[s['icao']]=get(s)
    (root/'checks.json').write_text(json.dumps(checks,indent=2))
