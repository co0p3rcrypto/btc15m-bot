"""Binance aggregate prints and cumulative depth. No World observations or outcomes."""
from pathlib import Path
from datetime import datetime,timezone
import json,sys
import numpy as np
import pandas as pd
from download import ROOT,verify,archive,days

OFFSETS=np.array([180,300,420,540])
CUTOFF=(np.arange(0,86400,900)[:,None]+OFFSETS-5).reshape(-1)
SPANS=(CUTOFF-120,CUTOFF)
OUT=ROOT/'features'
DTYPE=['id','price','qty','first','last','stamp','maker']
def stamp(day):
    return int(datetime.fromisoformat(str(day)).replace(tzinfo=timezone.utc).timestamp())

def asof(ts,targets,values):
    """Use only prints from [target-45, target). An invalid latest book stays missing."""
    if len(ts)==0:return np.full((len(targets),values.shape[1]),np.nan)
    slots=np.searchsorted(ts,targets,side='left')-1
    result=values[np.clip(slots,0,len(ts)-1)].copy()
    result[(slots<0)|(targets-ts[slots]>45)]=np.nan
    return result

def depth(path,origin):
    df=pd.read_csv(path)
    seconds=((pd.to_datetime(df.timestamp,format='%Y-%m-%d %H:%M:%S',utc=True)
              -pd.Timestamp(origin,unit='s',tz='UTC')).dt.total_seconds()).to_numpy()
    if not (np.all(seconds>=0) and np.all(seconds<86400) and np.all(np.diff(seconds)>=0)):
        raise ValueError('unordered depth timestamp')
    df['sec']=seconds
    a=df.loc[df.percentage.abs().isin([.2,1.])].copy()
    # Disallow ambiguous simultaneous reports rather than selecting by row order.
    duplicates=a.duplicated(['sec','percentage'],keep=False)
    a=a[~duplicates]
    prices=a.pivot(index='sec',columns='percentage',values='notional').reindex(index=np.unique(seconds),columns=[-.2,.2,-1.,1.])
    units=a.pivot(index='sec',columns='percentage',values='depth').reindex(index=prices.index,columns=prices.columns)
    q=units.to_numpy(dtype=float);v=prices.to_numpy(dtype=float)
    ok=(np.isfinite(q).all(axis=1)&np.isfinite(v).all(axis=1)&(q>0).all(axis=1)&(v>0).all(axis=1)&
        (q[:,2:]>q[:,:2]).all(axis=1)&(v[:,2:]>v[:,:2]).all(axis=1))
    with np.errstate(divide='ignore',invalid='ignore'):
        # A cumulative bid average should be at or below the ask, both close to mid.
        implied=v/q
        ok&=(implied[:,1]>=implied[:,0])&(implied[:,1]<=1.0041*implied[:,0])
        ok&=(implied[:,2]<=implied[:,0]+1e-6)&(implied[:,3]>=implied[:,1]-1e-6)
        ok&=(implied[:,3]<=1.0203*implied[:,2])
        near=(q[:,0]-q[:,1])/(q[:,0]+q[:,1])
        b=q[:,2]-q[:,0];a=q[:,3]-q[:,1]
        outer=(b-a)/(a+b)
    values=np.column_stack([near,outer])
    values[~ok]=np.nan
    ts=prices.index.to_numpy()
    now=asof(ts,CUTOFF,values)
    old=asof(ts,CUTOFF-120,values)
    return np.column_stack([now,old[:,0]]),dict(rows=len(ts),invalid=int((~ok).sum()),duplicates=int(duplicates.sum()))

def bucket(second,amount,sign,count):
    result=np.zeros((86400,6))
    for i,chosen in enumerate((amount>=25000,amount<1000,count>=10)):
        result[:,2*i]=np.bincount(second[chosen],weights=amount[chosen],minlength=86400)
        result[:,2*i+1]=np.bincount(second[chosen],weights=amount[chosen]*sign[chosen],minlength=86400)
    return result

def trades(path,origin,market):
    spot=market=='spot'
    scale=1000000 if spot else 1000
    history=np.zeros((86400,6))
    prev_id=None
    prev_time=None
    gaps=[]
    n=0
    first=None
    for chunk in pd.read_csv(path,header=None,skiprows=0 if spot else 1,usecols=list(range(7)),
                             chunksize=250000):
        chunk.columns=DTYPE
        raw=chunk.stamp.to_numpy()
        ids=chunk.id.to_numpy()
        if len(chunk)==0 or raw.dtype.kind not in 'iu' or ids.dtype.kind not in 'iu':
            raise ValueError('non-integer timestamps or ids')
        t=raw//scale-origin
        if not (t[0]>=0 and t[-1]<86400 and (np.diff(raw)>=0).all() and (np.diff(ids)>0).all()):
            raise ValueError('trades out of sequence')
        if prev_time is not None and (raw[0]<prev_time or ids[0]<=prev_id):raise ValueError('bad chunk boundary')
        if first is None:first=int(t[0])
        seq=np.r_[prev_id if prev_id is not None else ids[0]-1,ids]
        time=np.r_[prev_time if prev_time is not None else raw[0],raw]//scale-origin
        for i in np.flatnonzero((np.diff(seq)>1)|(np.diff(time)>60)):
            gaps.append([int(time[i]),int(time[i+1])])
        prev_id,prev_time=ids[-1],raw[-1]
        qty=chunk.qty.to_numpy();px=chunk.price.to_numpy()
        if not (chunk.maker.dtype==bool and (qty>0).all() and (px>0).all() and np.isfinite(px*qty).all()):
            raise ValueError('bad price, quantity or maker flag')
        count=chunk['last'].to_numpy()-chunk['first'].to_numpy()+1
        if (count<=0).any():raise ValueError('inverted trade ids')
        history+=bucket(t,px*qty,np.where(chunk.maker.to_numpy(),-1,1),count)
        n+=len(chunk)
    if not n:raise ValueError('empty aggregate file')
    sums=np.vstack((np.zeros((1,6)),np.cumsum(history,axis=0)))
    out=sums[CUTOFF]-sums[CUTOFF-120]
    if first>60:gaps.append([0,first])
    if int(prev_time)//scale-origin<86339:gaps.append([int(prev_time)//scale-origin,86399])
    # A gap becomes knowable either when a nonconsecutive id arrives, or
    # after a minute of silence. Never reject on information after cutoff.
    for a,b in gaps:
        known=(CUTOFF>b)|(CUTOFF>a+60)
        out[known&(CUTOFF-120<=b)]=np.nan
    return out,dict(rows=n,gaps=len(gaps))

def prepare(which,d):
    path,_=archive(which,d)
    file=OUT/(which+'-'+str(d)+'.npz')
    if file.exists():return 'cached'
    if not path.exists() or not Path(str(path)+'.CHECKSUM').exists():return 'absent'
    sha=verify(path)
    origin=stamp(d)
    values,quality=depth(path,origin) if which=='depth' else trades(path,origin,which)
    target=file.with_suffix('.tmp')
    with target.open('wb') as f:
        np.savez_compressed(f,sha=sha,values=values,origin=origin,cutoff=CUTOFF,quality=json.dumps(quality))
    target.replace(file)
    return quality
def main():
    OUT.mkdir(parents=True,exist_ok=True)
    for k in (sys.argv[1:] or ['depth','spot','um']):
        count=0
        for d in days():
            v=prepare(k,d)
            if v=='absent':continue
            count+=1
            if count%20==1 or isinstance(v,dict) and v.get('gaps',0)>10:print(k,d,v,flush=True)
        print('total',k,count,flush=True)
if __name__=='__main__':main()
