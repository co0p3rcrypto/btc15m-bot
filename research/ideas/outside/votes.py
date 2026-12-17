"""Only pre-World minute bars. Match the frozen pressure definitions and basis signal."""
import json
from pathlib import Path
import numpy as np

root=Path('research/data')
def build():
    spot,perp,eth=[np.load(root/'long'/(k+'.npz')) for k in ('btc_spot','btc_perp','eth_spot')]
    origin=int(spot['origin'])
    assert origin==int(perp['origin'])==int(eth['origin'])
    s,p,e=spot['data'],perp['data'],eth['data']
    i=np.arange(315,len(s)-14,15)
    i=i[origin+i*60>=1756684800]
    times=origin+60*i
    assert np.all(times%900==0)
    out={k:{} for k in ['spot1','spot5','eth','basis']}
    for n in (1,5):
        def pressure(a):
            j=i[:,None]+np.arange(5-n,5)
            v=a[j,2].sum(axis=1)
            return 2*a[j,3].sum(axis=1)/np.where(v>0,v,np.nan)-1
        x=pressure(s)
        move=np.log(s[i+4,1]/s[i+4-n,1])
        for k,y in [('spot'+str(n),pressure(p))]+([('eth',pressure(e))] if n==5 else []):
            mask=(abs(x)>=.2)&(abs(y)>=.2)&(x*y<0)&(x*move<0)
            out[k]={int(t):bool(a<0) for t,a in zip(times[mask],x[mask])}
    b=np.log(p[:,1]/s[:,1])
    indices=(i+4)[:,None]-5*np.arange(1,62)
    sd=np.std(np.diff(b[indices],axis=1),axis=1,ddof=1)
    change=b[i+4]-b[i-1]
    mask=(sd>0)&(abs(change)>=np.maximum(.0001,2*sd))&(change*move>0)
    out['basis']={int(t):bool(a<0) for t,a in zip(times[mask],change[mask])}
    print(int(times.min()),int(times.max()),len(times))
    (root/'outside'/'votes.json').write_text(json.dumps(out))
if __name__=='__main__':build()
