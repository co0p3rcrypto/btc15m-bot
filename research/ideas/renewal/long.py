import numpy as np, json, datetime as dt
from pathlib import Path
root=Path('research/data')
def ts(y):return int(dt.datetime(y,1,1,tzinfo=dt.timezone.utc).timestamp())
def features(folder):
    z=np.load(root/folder/'btc_spot.npz')
    origin=int(z['origin'])
    a=z['data']
    i=np.arange(60,len(a)-14,15)
    bars=a[i[:,None]+np.arange(-60,5)]
    v=bars[:,:,2]
    c=np.log(bars[:,:,1])
    sigma=np.sqrt(np.mean(np.diff(c[:,:60],axis=1)**2,axis=1)*10)
    move=c[:,-1]-c[:,59]
    good=np.isfinite(bars).all(axis=(1,2))&(sigma>0)
    b=np.searchsorted([-2,-1.5,-1,-.75,-.5,-.35,-.2,-.1,0,.1,.2,.35,.5,.75,1,1.5,2],move/np.maximum(sigma,1e-12))
    bits=4*((c[:,-1]-c[:,-2])*move>0)+2*(2*bars[:,-5:,3].sum(1)>v[:,-5:].sum(1))+(v[:,-5:].mean(1)>v[:,:60].mean(1))
    return origin+i*60,b,8*b+bits,good,a[i+14,1],a[i-1,1]
t,b,h,good,last,ref=features('long')
good &= np.isfinite(last)
y=(last>=ref).astype(float)
def fit(stop):
    k=good&(t+900<=stop)
    parent=(np.bincount(b[k],weights=y[k],minlength=18)+1)/(np.bincount(b[k],minlength=18)+2)
    child=(np.bincount(h[k],weights=y[k],minlength=144)+100*np.repeat(parent,8))/(np.bincount(h[k],minlength=144)+100)
    return parent,child
out={}
for year in range(2022,2027):
    p,q=fit(ts(year))
    k=good&(t>=ts(year))&(t<ts(year+1))
    def metrics(pred):
        return [float(np.mean((pred-y[k])**2)),float(np.mean((pred>=.5)==y[k]))]
    out[year]=dict(n=int(k.sum()),simple=metrics(p[b[k]]),rich=metrics(q[h[k]]))
p,q=fit(1780272000)
# Recent features depend only on bars through minute five. Ignore future prices.
u,j,l,valid,_,_=features('long-recent')
pred={int(s):[float(p[a]),float(q[d])] for s,a,d,ok in zip(u,j,l,valid) if ok and s>=1780272000}
(root/'renewal-pred.json').write_text(json.dumps(pred))
Path('research/ideas/renewal/long.json').write_text(json.dumps(out,indent=2)+'\n')
print(out)
