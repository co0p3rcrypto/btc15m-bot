"""Compute seasonal temperature analogs. This step reads station data only."""
import csv,json,math,re,hashlib,sys
from collections import defaultdict
from datetime import date,datetime,timezone,timedelta
from zoneinfo import ZoneInfo
from pathlib import Path
import numpy as np
from stations import sites,root,here

HOURS=(13,15,17)
LAGS=(20,40)
TGROUP=re.compile(r'(?:^| )T([01])(\d{3})[01]\d{3}(?: |$)')
CMAIN=re.compile(r'(?:^| )(M?\d\d)/(?:M?\d\d)?(?: |$)')
MAX6=re.compile(r'(?:^| )1([01])(\d{3})(?: |$)')

def tenths(group):
    return int(group[2])*(-1 if group[1]=='1' else 1)/10

def parse(line,unit):
    if ' COR ' in ' '+line+' ':return None
    header,_,remarks=line.partition(' RMK ')
    c=CMAIN.search(header)
    fine=TGROUP.search(remarks)
    six=MAX6.search(remarks)
    if not c or (unit=='F' and not fine):return None
    value=tenths(fine) if unit=='F' else float(c[1].replace('M','-'))
    if not -80<value<60:return None
    max6=tenths(six) if six else None
    if max6 is not None and not -80<max6<60:return None
    return value,max6

def by_date(path,site):
    tz=ZoneInfo(site['tz'])
    group=defaultdict(dict)
    station=site['icao']
    with path.open() as f:
        reader=csv.reader(f)
        assert next(reader)==['station','valid','tmpf','metar']
        for line in reader:
            if len(line)<4:continue
            st,valid,tmpf,*rest=line
            if st!=station and not (station.startswith('K') and st==station[1:]):raise ValueError(st)
            stamp=datetime.fromisoformat(valid).replace(tzinfo=timezone.utc).astimezone(tz)
            day=stamp.date()
            if day.month not in [10,11,12,1,2]:continue
            r=parse(','.join(rest),site['unit'])
            if r is None:continue
            u=int(stamp.timestamp())
            if u in group[day] and group[day][u]!=r:group[day][u]=None
            else:group[day][u]=r
    return {d:[(t,*r) for t,r in sorted(g.items()) if r is not None] for d,g in group.items()}

def scale(c,unit):
    return math.floor((c*1.8+32 if unit=='F' else c)+.5+1e-8)

def max_value(rows,midnight):
    return max((max(c,peak) if peak is not None and t>=midnight+21600 else c,t)
               for t,c,peak in rows)

def features(rows,d,site,h,lag):
    tz=ZoneInfo(site['tz'])
    start=int(datetime(d.year,d.month,d.day,tzinfo=tz).timestamp())
    when=int(datetime(d.year,d.month,d.day,h,tzinfo=tz).timestamp())
    cutoff=when-lag*60
    obs=[x for x in rows if start<=x[0]<cutoff]
    if len({(t-start)//3600 for t,c,a in obs})<7 or cutoff-obs[-1][0]>6000:return
    now,c,_=obs[-1]
    ref=[(abs(now-t-7200),t,p) for t,p,m in obs if 5400<=now-t<=12600]
    if not ref:return
    trend=c-min(ref)[2]
    top,at=max_value(obs,start)
    solstice=date(d.year-(d.month<=2),12,21)
    x=[(top-c)/1.5,trend/2,min(6,(now-at)/3600)/3,c/8,(d-solstice).days/60]
    return dict(when=when,cutoff=cutoff,latest=now,peak=scale(top,site['unit']),drop=top-c,trend=trend,x=x)

def training(groups,site,h,lag):
    x=[];y=[]
    for d,rows in groups.items():
        if d>=date(2026,12,1) or d<date(2019,10,1) or len({t//3600 for t,_,_ in rows})<18:continue
        z=features(rows,d,site,h,lag)
        if z is None:continue
        start=int(datetime(d.year,d.month,d.day,tzinfo=ZoneInfo(site['tz'])).timestamp())
        full,_=max_value(rows,start)
        inc=scale(full,site['unit'])-z['peak']
        assert inc>=0
        x.append(z['x']);y.append(inc)
    return np.asarray(x),np.asarray(y)

def predict(features_now,x,y):
    if features_now is None or len(y)<120:return None
    dist=np.sum((x-np.asarray(features_now['x']))**2,axis=1)
    hits=np.argsort(dist,kind='stable')[:40]
    return dict(**features_now,training=len(y),increase=y[hits].tolist())

def one(code,site):
    archive=root/(site['icao']+'.csv')
    recent=root.parent/'weather2'/'metar'/(site['icao']+'.csv')
    train,live=by_date(archive,site),by_date(recent,site)
    data={}
    for lag in LAGS:
        for h in HOURS:
            x,y=training(train,site,h,lag)
            for j in range(2,16):
                d=date(2026,12,j)
                z=features(live.get(d,[]),d,site,h,lag)
                data[f'{d}/{h}/{lag}']=predict(z,x,y)
    print(code,'estimates',sum(x is not None for x in data.values()),flush=True)
    return dict(history=hashlib.sha256(archive.read_bytes()).hexdigest(),
                sample=hashlib.sha256(recent.read_bytes()).hexdigest(),predictions=data)

def main():
    todo=sys.argv[1:] or sites
    for code in todo:
        result=one(code,sites[code])
        (root/(code+'.json')).write_text(json.dumps(result,allow_nan=False))
if __name__=='__main__':main()
