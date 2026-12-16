# Second-level lead-lag: Hyperliquid mid (live recording) vs World market maker's YES mid. python3 -I secondlag.py <tag>
import json,math,sys,bisect
D='/Users/cooperthorne/Downloads/btc15m-bot/research/data/new5m/'
tag=sys.argv[1] if len(sys.argv)>1 else 'live'
K=int(sys.argv[2]) if len(sys.argv)>2 else 10
L=[json.loads(l) for l in open(D+'hl_mids_live.jsonl')]
T=[x['ts'] for x in L]
def hl(key,t):
  i=bisect.bisect_right(T,t)-1
  return L[i][key] if i>=0 and t-T[i]<3 else None
def corr(a,b):
  n=len(a);ma=sum(a)/n;mb=sum(b)/n
  sa=math.sqrt(sum((x-ma)**2 for x in a));sb=math.sqrt(sum((y-mb)**2 for y in b))
  return sum((x-ma)*(y-mb) for x,y in zip(a,b))/(sa*sb) if sa and sb else float('nan')
key={'WXANT5M':'ANT','WXNVDA5M':'NVDA','WXZEC5M':'ZEC'}
out={}
for S,k in key.items():
  try: d=json.load(open(D+f'ph_{S}_{tag}.json'))
  except FileNotFoundError: continue
  # build per-second series: MM logit(mid) and HL log price, within s in [5,230] (avoid final-minute TWAP regime)
  pairs={}
  for w in d.values():
    if not w['yes'] or w['o']<T[0] or w['o']+300>T[-1]: continue
    q={r[0]:r for r in w['yes'] if r[1] is not None and r[2] is not None}
    for lag in range(-20,21,2):
      a=[];b=[]
      for s in range(6+K,230,K):
        if s in q and s-K in q:
          h1=hl(k,w['o']+s-lag);h0=hl(k,w['o']+s-K-lag)
          if h1 and h0:
            m1=(q[s][1]+q[s][2])/2;m0=(q[s-K][1]+q[s-K][2])/2
            a.append(m1-m0);b.append(math.log(h1/h0))
      pairs.setdefault(lag,[[],[]]);pairs[lag][0]+=a;pairs[lag][1]+=b
  nwin=sum(1 for w in d.values() if w['yes'] and w['o']>=T[0] and w['o']+300<=T[-1])
  res={lag:round(corr(*v),3) for lag,v in pairs.items() if len(v[0])>50}
  print(S,'windows',nwin,'corr(dMM_mid(t), dHL(t-lag)) (K=%ds) by lag s:'%K,res)
  out[S]=dict(windows=nwin,corr=res)
json.dump(out,open(D+f'secondlag_{tag}.json','w'),indent=1)
