"""Build short, lagged per-route packets without market outcomes."""
from datetime import date, datetime, timezone
import calendar, json, sys
from pathlib import Path
import numpy as np
import pandas as pd
from fetch import source,verify,dates,SYMBOLS,ROOT

def stamp(d):
    return int(datetime.fromisoformat(d).replace(tzinfo=timezone.utc).timestamp())
START=stamp('2023-01-01')
END=stamp('2026-12-15')
MINUTES=(3,5,7,9)
OPENS=np.arange(START,END,900)
OFF=(OPENS-START)//60

def read_file(f,key):
    digest=verify(f)
    a=stamp(key+'-01' if len(key)==7 else key)
    days=calendar.monthrange(*map(int,key.split('-')))[1] if len(key)==7 else 1
    cols=[0,4,6,7,8,10]
    df=pd.read_csv(f,header=None,usecols=cols)
    x,close,y,volume,n,buy=(df[i].to_numpy() for i in cols)
    scale=1000000 if key>='2025-01' else 1000
    assert x.dtype.kind in 'iu' and y.dtype.kind in 'iu'
    assert len(x)>0 and np.all(np.diff(x)>0) and (x%(60*scale)==0).all()
    complete=(y-x+1==60*scale)
    assert np.all((y>=x)&(y<x+60*scale))
    assert x[0]>=a*scale and y[-1]<(a+86400*days)*scale
    assert np.isfinite(df.to_numpy()).all() and np.all((volume>=buy)&(buy>=0)&(n>=0))
    assert np.all((n==0)|(close>0))
    idx=(x//scale-START)//60
    return idx[complete],np.column_stack([close,volume,buy,n])[complete],digest,x[~complete]//scale

def features(a,opens):
    buckets=[]
    for m in MINUTES:
        i=opens+m
        last3=a[i[:,None]+np.arange(-3,0)]
        full=np.isfinite(last3).all(axis=(1,2))
        active=(last3[:,:,3]>0)&(last3[:,:,1]>0)
        num=np.sum(active,axis=1)
        v=last3[:,:,1].sum(axis=1)
        b=last3[:,:,2].sum(axis=1)
        ratio=np.zeros_like(v)
        np.divide(2*b-v,v,out=ratio,where=(v>0))
        close=np.where(active[:,-1],last3[:,-1,0],np.nan)
        packets=np.column_stack([close,v,ratio,num])
        packets[~full]=np.nan
        buckets.append(packets)
    return np.stack(buckets,axis=1)

def prepare(sym):
    a=np.full(((END-START)//60,4),np.nan)
    audit={'symbol':sym,'absent':[],'partial':[],'sha':{}}
    for key in dates():
        f,_=source(sym,key)
        if not f.exists():
            audit['absent'].append(key)
            continue
        i,data,sha,partial=read_file(f,key)
        audit['partial'].extend(partial.tolist())
        assert not np.isfinite(a[i]).any()
        a[i]=data
        audit['sha'][key]=sha
    audit['minutes']=int(np.isfinite(a[:,0]).sum())
    audit['active']=int(np.sum(a[:,3]>0))
    out=features(a,OFF)
    np.savez_compressed(ROOT/(sym+'.npz'),values=out,t=OPENS)
    if sym=='BTCUSDT':
        cl=np.where(a[:,3]>0,a[:,0],np.nan)
        # Distinct file. Vote generation never loads these later prices.
        np.savez_compressed(ROOT/'targets.npz',t=OPENS,entry=cl[OFF[:,None]+np.array(MINUTES)],exit=cl[OFF+14])
    (ROOT/(sym+'.json')).write_text(json.dumps(audit,indent=2))
    print(sym,audit['minutes'],audit['active'],audit['absent'],flush=True)
    return audit

if __name__=='__main__':
    for sym in sys.argv[1:] or SYMBOLS:prepare(sym)
