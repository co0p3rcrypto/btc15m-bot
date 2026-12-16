# Calibration, spreads and regime analysis of World's 5m quotes (seen data only). python3 -I calib.py [tag]
import json,math,sys,datetime as DT
D='/Users/cooperthorne/Downloads/btc15m-bot/research/data/new5m/'
tag=sys.argv[1] if len(sys.argv)>1 else 'seen'
def at(rows,s):
  # last quote with ts<=s
  b=None
  for r in rows:
    if r[0]<=s: b=r
    else: break
  return b
def ok(q): return q and q[1]==q[1] and q[2]==q[2] and q[1] is not None and q[2] is not None
def cost(a): return (a+0.005)/0.97+0.01
def regime(o):
  d=DT.datetime.fromtimestamp(o,DT.timezone.utc);m=d.hour*60+d.minute
  if d.weekday()>=5: return 'weekend'
  if 14*60+30<=m<21*60: return 'US-RTH'
  if 13*60+30<=m<14*60+30 or 21*60<=m<22*60: return 'US-edge'
  return 'offhours'
def logit(p): p=min(max(p,1e-3),1-1e-3);return math.log(p/(1-p))
def fit(xs,ys):
  # logistic regression y ~ a + b*logit(mid), Newton
  a,b=0.0,1.0
  for _ in range(50):
    g0=g1=h00=h01=h11=0
    for x,y in zip(xs,ys):
      p=1/(1+math.exp(-(a+b*x)));w=p*(1-p);g0+=y-p;g1+=(y-p)*x;h00+=w;h01+=w*x;h11+=w*x*x
    det=h00*h11-h01*h01
    if det<=0: break
    a+=(h11*g0-h01*g1)/det;b+=(-h01*g0+h00*g1)/det
  se=math.sqrt(h00/det) if det>0 else float('nan')
  return a,b,se
out={}
for S in ['WXANT5M','WXNVDA5M','WXZEC5M']:
  try: d=json.load(open(D+f'ph_{S}_{tag}.json'))
  except FileNotFoundError: continue
  W=[w for w in d.values() if w['result'] in('yes','no') and len(w['yes'])>50]
  print(f'\n=== {S} {tag}: {len(W)} windows with quotes')
  res={}
  for s in [10,60,120,180,240,270]:
    sp=[];notional=[];xs=[];ys=[];bins={};pnl_y=[];pnl_n=[];brier=0;n=0
    for w in W:
      y=1 if w['result']=='yes' else 0
      qy=at(w['yes'],s);qn=at(w['no'],s)
      if not(ok(qy) and ok(qn)): continue
      mid=(qy[1]+qy[2])/2;sp.append(qy[2]-qy[1]);notional.append(qy[2]*qy[4])
      xs.append(logit(mid));ys.append(y);brier+=(mid-y)**2;n+=1
      b=min(int(mid*10),9);bins.setdefault(b,[0,0,0.0]);bins[b][0]+=1;bins[b][1]+=y;bins[b][2]+=mid
      # buy-at-ask with costs, entry 5 s later
      qy5=at(w['yes'],s+5);qn5=at(w['no'],s+5)
      if ok(qy5) and qy5[2]*qy5[4]>=1: pnl_y.append(y-cost(qy5[2]))
      if ok(qn5) and qn5[2]*qn5[4]>=1: pnl_n.append((1-y)-cost(qn5[2]))
    sp.sort();a,bb,se=fit(xs,ys)
    print(f' s={s:3d} n={n} spread med={sp[len(sp)//2]:.3f} p10={sp[len(sp)//10]:.3f} p90={sp[9*len(sp)//10]:.3f} brier={brier/n:.4f} slope={bb:.2f}±{se:.2f} int={a:+.2f}  buyYES all avg={sum(pnl_y)/len(pnl_y):+.3f} buyNO all avg={sum(pnl_n)/len(pnl_n):+.3f}')
    print('    bins(mid decile: n, freq, avg mid): '+' '.join(f'{k}:{v[0]},{v[1]/v[0]:.2f},{v[2]/v[0]:.2f}' for k,v in sorted(bins.items())))
    res[s]=dict(n=n,spread_med=sp[len(sp)//2],brier=brier/n,slope=bb,slope_se=se,intercept=a,bins={k:v for k,v in bins.items()},buyYES=sum(pnl_y)/len(pnl_y),buyNO=sum(pnl_n)/len(pnl_n))
  # regime calibration at s=60 and 180
  for s in [60,180]:
    for R in ['US-RTH','US-edge','offhours','weekend']:
      xs=[];ys=[];sp=[]
      for w in W:
        if regime(w['o'])!=R: continue
        q=at(w['yes'],s)
        if not ok(q): continue
        xs.append(logit((q[1]+q[2])/2));ys.append(1 if w['result']=='yes' else 0);sp.append(q[2]-q[1])
      if len(xs)>30:
        a,bb,se=fit(xs,ys);sp.sort()
        print(f'  regime {R:8s} s={s} n={len(xs)} slope={bb:.2f}±{se:.2f} int={a:+.2f} spread med={sp[len(sp)//2]:.3f}')
        res[f'{R}_{s}']=dict(n=len(xs),slope=bb,se=se,intercept=a)
  out[S]=res
json.dump(out,open(D+f'calib_{tag}.json','w'),indent=1)
