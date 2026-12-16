# Score PREREG.md variants on the unseen test set (ph_*_test.json). python3 -I score.py
import json,math
D='/Users/cooperthorne/Downloads/btc15m-bot/research/data/new5m/'
S5='/Users/cooperthorne/Downloads/btc15m-bot/research/data/stock5/'
CUT=1797423900
def at(rows,s):
  b=None
  for r in rows:
    if r[0]<=s: b=r
    else: break
  return b
ok=lambda q:q is not None and q[1] is not None and q[2] is not None
cost=lambda a:(a+0.005)/0.97+0.01
def load(S):
  d=json.load(open(D+f'ph_{S}_test.json'))
  return sorted([w for w in d.values() if w['o']>=CUT and w['result'] in('yes','no') and w['yes']],key=lambda w:w['o'])
def stats(p):
  n=len(p)
  if n<2: return dict(n=n)
  m=sum(p)/n;sd=math.sqrt(sum((x-m)**2 for x in p)/(n-1));t=m/(sd/math.sqrt(n)) if sd else 0
  pv=0.5*math.erfc(t/math.sqrt(2))  # normal approx one-sided
  return dict(n=n,mean=round(m,4),sd=round(sd,4),t=round(t,2),p=round(pv,4))
def trade(w,side,s_entry,cap=1.0):
  e=at(w[side],s_entry)
  if not ok(e) or e[2]*e[4]<1 or e[2]>cap: return None
  win=1 if w['result']==side else 0
  return win,e[2]
res={}
# V1/V2
W=load('WXANT5M')
prev={v['t']:v['result'] for v in json.load(open(S5+'WXANT5M.json')).values() if v['result']}
for w in W: prev[w['o']+300]=w['result']
for name,cap in [('V1',0.50),('V2',1.0)]:
  base=[];st=[];hits=0;asks=[]
  for w in W:
    pr=prev.get(w['o'])
    if pr not in('yes','no'): continue
    side='no' if pr=='yes' else 'yes'
    r=trade(w,side,15,cap)
    if r is None: continue
    win,a=r;hits+=win;asks.append(a);base.append(win-cost(a));st.append(win-cost(a+0.01))
  res[name]=dict(windows=len(W),hit=round(hits/max(1,len(base)),3),avg_ask=round(sum(asks)/max(1,len(asks)),3),base=stats(base),stress=stats(st))
# V3
base=[];st=[];per={}
for S in ['WXANT5M','WXNVDA5M','WXZEC5M']:
  for w in load(S):
    q=at(w['yes'],180)
    if not ok(q): continue
    m=(q[1]+q[2])/2;side=None
    if 0.65<=m<0.75: side='yes'
    elif 0.65<=1-m<0.75: side='no'
    if not side: continue
    r=trade(w,side,185)
    if r is None: continue
    win,a=r;base.append(win-cost(a));st.append(win-cost(a+0.01));per.setdefault(S,[]).append(win-cost(a))
res['V3']=dict(base=stats(base),stress=stats(st),per_series={k:stats(v) for k,v in per.items()})
for k,v in res.items():
  s=v['stress'];v['PASS']=bool(s.get('n',0)>=20 and s.get('mean',-1)>0 and s.get('p',1)<0.05/3)
  print(k,json.dumps(v))
json.dump(res,open(D+'score_test.json','w'),indent=1)
