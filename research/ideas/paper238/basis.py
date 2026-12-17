import numpy as np,json
from pathlib import Path
import sys
leader='--leader' in sys.argv
for folder in ('long','long-recent'):
    root=Path('research/data')/folder
    a,b=[np.load(root/(k+'.npz')) for k in ('btc_spot','eth_spot' if leader else 'btc_perp')]
    assert a['origin']==b['origin']
    s,f=a['data'][:,1],b['data'][:,1]
    basis=np.log(f if leader else f/s)
    i=np.arange(315,len(s)-14,15)
    t=int(a['origin'])+60*i
    assert np.all(t%900==0)
    out={}
    for n in (1,5):
        j=i+4
        idx=j[:,None]-n*np.arange(1,62)
        vol=np.std(np.diff(basis[idx],axis=1),axis=1,ddof=1)
        change=basis[j]-basis[j-n]
        move=np.log(s[j]/s[j-n])
        quiet=abs(move)<np.std(np.diff(np.log(s[idx]),axis=1),axis=1,ddof=1) if leader else True
        for z in (2,3):
            for agree in (1,-1):
                k=quiet&(vol>0)&(abs(change)>=np.maximum(.0001,z*vol))&(change*move*agree>0)
                for d in (1,-1):
                    key=f'{n}/{z}/{agree}/{d}'
                    side=change*d>0
                    if folder=='long':
                        h=k&(abs(np.log(s[j]/s[i-1]))<=.0002)&np.isfinite(s[i+14])
                        out[key]=[int(h.sum()),int((side[h]==(s[i[h]+14]>=s[i[h]-1])).sum())]
                    else:
                        out[key]={int(x):bool(y) for x,y in zip(t[k],side[k])}
    dest='research/ideas/paper238/basis-history.json' if folder=='long' else 'research/data/basis-entry.json'
    if leader: dest=dest.replace('basis','leader')
    Path(dest).write_text(json.dumps(out))
