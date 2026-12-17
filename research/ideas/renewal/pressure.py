import numpy as np,json
from pathlib import Path
def run(folder):
    p=Path('research/data')/folder
    a,b=[np.load(p/(n+'.npz')) for n in ('btc_spot','btc_perp')]
    assert a['origin']==b['origin']
    s,f=a['data'],b['data']
    i=np.arange(15,len(s)-14,15)
    t=int(a['origin'])+60*i
    assert np.all(t%900==0)
    past=np.log(s[i+4,1]/s[i-1,1])
    out={}
    for n in (1,5):
        j=i[:,None]+np.arange(5-n,5)
        def im(x):
            v=x[j,2].sum(1)
            return 2*x[j,3].sum(1)/np.where(v>0,v,np.nan)-1
        u,v=im(s),im(f)
        move=np.log(s[i+4,1]/s[i+4-n,1])
        for agree in (1,-1):
            for trend in (1,-1):
                ok=(abs(u)>=.2)&(abs(v)>=.2)&(u*v*agree>0)&(u*move*trend>0)&np.isfinite(past)
                for d in (1,-1):
                    key=f'{n}/{agree}/{trend}/{d}'
                    side=u*d>0
                    if folder=='long':
                        result=[]
                        for period in (t<1704067200,t>=1704067200):
                            k=ok&period&(abs(past)<=.0002)&np.isfinite(s[i+14,1])
                            result.append([int(k.sum()),int((side[k]==(s[i[k]+14,1]>=s[i[k]-1,1])).sum())])
                        out[key]=result
                    else:
                        out[key]={int(z):bool(y) for z,y in zip(t[ok],side[ok])}
    return out
Path('research/ideas/renewal/pressure-history.json').write_text(json.dumps(run('long'),indent=2)+'\n')
Path('research/data/pressure-entry.json').write_text(json.dumps(run('long-recent')))
