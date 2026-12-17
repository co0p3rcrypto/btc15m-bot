"""Design selection ignores all observations after the design period."""
import hashlib,json
from pathlib import Path
import numpy as np
from bars import ROOT,OPENS,MINUTES,stamp,SYMBOLS
WEEK=7*86400
FIRST=(stamp('2023-01-02'),stamp('2025-05-26'))
LATER=(stamp('2025-06-02'),stamp('2026-06-01'))
N=9999

def tstat(x):
    m=x.mean(axis=-1)
    std=x.std(axis=-1,ddof=1)
    out=np.zeros_like(std)
    np.divide(m*np.sqrt(x.shape[-1]),std,where=std>0,out=out)
    return out

def sign_test(w,seed=260617,n=N):
    # Use the same sign vector across all rules in every random draw.
    rng=np.random.default_rng(seed)
    x=np.atleast_2d(np.array(w,dtype=float))
    t=tstat(x)
    one=np.ones(len(x),dtype=int);joint=one.copy()
    for j in range(0,n,128):
        flips=2*rng.integers(0,2,(min(128,n-j),1,x.shape[1]),dtype=np.int8)-1
        z=tstat(flips*x[None,:,:])
        one+=np.sum(z>=t[None,:]-1e-11,axis=0)
        joint+=np.sum(z.max(axis=1)[:,None]>=t[None,:]-1e-11,axis=0)
    return t,one/(n+1),joint/(n+1)

def summary(ts,vote,spot,entry,end,lo,hi):
    weeks,rem=divmod(hi-lo,WEEK)
    assert rem==0
    inside=(ts>=lo)&(ts+900<=hi)
    eligible=inside&(vote!=0)
    idx=eligible&(spot>0)&(entry>0)&(end>0)
    delayed=vote[idx]*np.log(end[idx]/entry[idx])*1e4
    immediate=vote[idx]*np.log(end[idx]/spot[idx])*1e4
    week=(ts[idx]-lo)//WEEK
    totals=np.bincount(week,weights=delayed,minlength=weeks)
    count=np.bincount(week,minlength=weeks)
    mask=~np.isin(week,np.argsort(totals,kind='stable')[-2:])
    def mean(v):return float(np.mean(v)) if len(v) else None
    return dict(n=int(idx.sum()),missing=int(eligible.sum()-idx.sum()),weeks=weeks,idle=int(np.sum(count==0)),
                positive=int(np.sum(totals>0)),correct=int(np.sum(delayed>0)),ties=int(np.sum(delayed==0)),
                delayed=mean(delayed),immediate=mean(immediate),ex2=mean(delayed[mask]),
                weekly=totals.tolist(),counts=count.tolist())

def assess(directions,spot,entry,end,span,ts=OPENS):
    rows={}
    for k,votes in directions.items():
        assert np.all(np.isin(votes,[-1,0,1]))
        for i,m in enumerate(MINUTES):
            rows[f'{k}/{m}']=summary(ts,votes[:,i],spot[:,i],entry[:,i],end,*span)
    w=np.array([row['weekly'] for row in rows.values()])
    stats,p,q=sign_test(w)
    for row,t,a,b in zip(rows.values(),stats,p,q):
        row.update(t=float(t),p=float(a),adjusted=float(b))
    return rows

def pick(rows):
    ok=[key for key,r in rows.items() if r['n']>=300 and (r['ex2'] or 0)>0 and r['adjusted']<=.1]
    return min(ok,key=lambda k:(-rows[k]['t'],k)) if ok else None

def replicated(r):
    return bool(r and r['n']>=120 and (r['ex2'] or 0)>0 and (r['immediate'] or 0)>0 and r['p']<=.05)

def main():
    here=Path(__file__).resolve().parent
    audit={sym:json.loads((ROOT/(sym+'.json')).read_text()) for sym in SYMBOLS}
    for v in audit.values():
        assert not any(d>='2024-01' for d in v['absent']),v['absent']
    with np.load(ROOT/'directions.npz',allow_pickle=False) as votes, np.load(ROOT/'targets.npz',allow_pickle=False) as prices:
        assert np.array_equal(votes['t'],OPENS) and np.array_equal(prices['t'],OPENS)
        directions={k:votes[k] for k in votes.files if k not in ('spot','t')}
        arrays=directions,votes['spot'],prices['entry'],prices['exit']
        design=assess(*arrays,FIRST)
        assert len(design)==20
        candidate=pick(design)
        print('Design choice',candidate,flush=True)
        later=assess(*arrays,LATER)
    passed=replicated(later.get(candidate))
    for name,row in sorted(design.items(),key=lambda item:-item[1]['t']):
        b=later[name]
        print(name,row['n'],round(row['t'],3),row['adjusted'],b['n'],round(b['t'],3),b['p'])
    print('Replication',passed)
    def digest(values):return hashlib.sha256(values.tobytes()).hexdigest()
    result=dict(designStart=FIRST[0],designEnd=FIRST[1],laterStart=LATER[0],laterEnd=LATER[1],
                selected=candidate,replicated=passed,design=design,later=later,
                hashes={k:digest(v) for k,v in directions.items()})
    for name,data in [('results',result),('inputs',audit)]:
        (here/(name+'.json')).write_text(json.dumps(data,indent=2,allow_nan=False)+'\n')
if __name__=='__main__':main()
