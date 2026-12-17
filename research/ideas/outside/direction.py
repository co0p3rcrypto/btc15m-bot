"""Earlier labels only. No fills or dollar returns inferred."""
import csv,json,math
from pathlib import Path
import numpy as np
def student_tail(x):
    # With 32 degrees of freedom substitute theta=atan(t/sqrt(32)).
    # The density in theta is proportional to cos(theta)**31.
    a=math.atan(x/math.sqrt(32))
    def integral(theta):
        v=math.sin(theta)
        for n in range(3,32,2):
            v=(math.sin(theta)*math.cos(theta)**(n-1)+(n-1)*v)/n
        return v
    return max(0.,.5-.5*integral(a)/integral(math.pi/2))
assert abs(student_tail(2.036933343)-.025)<1e-8
root=Path("research/data/outside")
start=1757894400
week=604800
end=start+37*week
assert end==1780272000
px=np.concatenate([np.fromfile(root/(m+".f32"),dtype="<f4") for m in
    "2025-09 2025-10 2025-11 2025-12 2026-01 2026-02 2026-03 2026-04 2026-05".split()])
assert len(px)==end-1756684800 and np.all(px>0)
votes=json.loads((root/"votes.json").read_text())
labels={}
ids=set()
with (root/"labels.csv").open() as f:
    for row in csv.DictReader(f):
        t=int(row["start_ts"])
        if not start<=t<end:continue
        assert t%900==0 and int(row["end_ts"])==t+900 and row["slug"].endswith("-"+str(t))
        assert t not in labels and row["condition_id"] not in ids and row["label_up"] in ("0","1")
        ids.add(row["condition_id"])
        labels[t]=int(row["label_up"])
times=np.array(sorted(labels))
weeks=(times-start)//week
y=np.array([labels[t] for t in times])
i=times-1756684800
bars=px[i[:,None]+np.arange(-1801,0,60)].astype(float)
scale=np.maximum(.0001,np.sqrt(np.mean(np.diff(np.log(bars),axis=1)**2,axis=1)))*math.sqrt(10)
avg=px[i[:,None]+np.arange(-60,0)].mean(axis=1,dtype=float)
last=px[i-1].astype(float)
previous=np.zeros(len(i),int)
changes=previous.copy()
recent=previous.copy()
for j in range(1,301):
    move=np.log(px[i+j]/avg)
    side=np.sign(move).astype(int)
    flip=(abs(move)>.00015)&(side!=previous)
    changes+=flip&(previous!=0)
    recent[flip]=j
    previous[flip]=side[flip]
signals={"recross":np.where((changes>=3)&(recent>=270),-previous,0)}
for name,v in votes.items():
    signals[name]=np.array([2*int(v[str(t)])-1 if str(t) in v else 0 for t in times])
def evaluate(mask,r):
    w=weeks[mask]-4
    counts=np.bincount(w,minlength=33)
    sums=np.bincount(w,weights=r[mask],minlength=33)
    n=int(counts.sum())
    if not n:return {"n":0}
    mean=sums.sum()/n
    centered=sums-counts*mean
    var=centered@centered
    hac=var+2*sum((1-k/6)*(centered[k:]@centered[:-k]) for k in range(1,6))
    se=max(0,var*33/32)**.5/n
    robust=max(0,hac*33/32)**.5/n
    halves=[sums[s].sum()/counts[s].sum() if counts[s].sum() else None for s in (slice(0,16),slice(16,None))]
    p=min(1.,20*student_tail(mean/max(se,robust))) if max(se,robust)>0 else 1.
    return dict(n=n,wins=int((r[mask]>0).sum()),zero=int((counts==0).sum()),residual=float(mean),
                halves=halves,ci=[mean-2.037*se,mean+2.037*se],lag5se=robust,adjustedP=p,
                passed=bool(p<=.05 and mean>2.037*se and all(a is not None and a>0 for a in halves)))
out={"observations":len(i),"missing":37*672-len(i),"scores":{}}
for ref,price in [("avg",avg),("last",last)]:
    z=np.log(px[i+300]/price)/scale
    bucket=np.clip(np.floor(z*10).astype(int),-30,29)+30
    prior=np.array([.5*math.erfc(-(b-29.5)/10/math.sqrt(2)) for b in range(60)])
    forecast=np.zeros(len(i))
    for w in range(4,37):
        # Embargo the last market of prior week, whose close is at the boundary.
        train=times+900<start+w*week
        p=(20*prior+np.bincount(bucket[train],weights=y[train],minlength=60))/(20+np.bincount(bucket[train],minlength=60))
        forecast[weeks==w]=p[bucket[weeks==w]]
    for name,d in signals.items():
        for region,m in [("all",np.ones(len(i),bool)),("near",abs(z)<=.4)]:
            key=f"{ref}/{name}/{region}"
            out["scores"][key]=evaluate((weeks>=4)&(d!=0)&m,d*(y-forecast))
Path(__file__).with_name("direction.json").write_text(json.dumps(out,indent=2,allow_nan=False)+"\n")
print(out["observations"],out["missing"])
for k,v in out["scores"].items():print(k,v["n"],v["wins"],round(v["residual"]*100,2),round(v["adjustedP"],4),v["passed"])
