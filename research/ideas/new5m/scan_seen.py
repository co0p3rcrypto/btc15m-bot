# In-sample scan (seen data only) to choose pre-registered rules. Buy one side at ask 5 s after signal; cost=(ask+0.005)/0.97+0.01.
import json,sys
D='/Users/cooperthorne/Downloads/btc15m-bot/research/data/new5m/'
S5='/Users/cooperthorne/Downloads/btc15m-bot/research/data/stock5/'
def at(rows,s):
  b=None
  for r in rows:
    if r[0]<=s: b=r
    else: break
  return b
ok=lambda q:q and q[1] is not None and q[2] is not None
cost=lambda a:(a+0.005)/0.97+0.01
def mean(x): return sum(x)/len(x) if x else float('nan')
for S in ['WXANT5M','WXNVDA5M','WXZEC5M']:
  d=json.load(open(D+f'ph_{S}_seen.json'))
  W=sorted([w for w in d.values() if w['result'] in('yes','no') and w['yes']],key=lambda w:w['o'])
  print('==',S,len(W))
  # favorite-side by mid band at s
  for s in [60,120,180,240]:
    row=[]
    for lo,hi in [(0.55,0.65),(0.65,0.75),(0.75,0.85),(0.85,0.95)]:
      p=[]
      for w in W:
        q=at(w['yes'],s)
        if not ok(q): continue
        m=(q[1]+q[2])/2;y=w['result']=='yes'
        side=None
        if lo<=m<hi: side='yes'
        elif lo<=1-m<hi: side='no'
        if not side: continue
        e=at(w[side],s+5)
        if not ok(e) or e[2]*e[4]<1: continue
        win=(y if side=='yes' else not y)
        p.append(win-cost(e[2]))
      row.append(f'[{lo:.2f},{hi:.2f}) n={len(p)} avg={mean(p):+.3f}')
    print(f' fav s={s}: '+' | '.join(row))
  # reversal at s=10 (signal) entry s=15: buy side opposite previous result
  st=json.load(open(S5+S+'.json'))
  prev={v['t']:v['result'] for v in st.values() if v['result']}
  for X in [0.45,0.50,0.55,0.60,1.0]:
    p=[];hits=0
    for w in W:
      pr=prev.get(w['o'])  # previous window closes at this window's open
      if pr not in('yes','no'): continue
      side='no' if pr=='yes' else 'yes'
      e=at(w[side],15)
      if not ok(e) or e[2]*e[4]<1 or e[2]>X: continue
      win=w['result']==side;hits+=win;p.append(win-cost(e[2]))
    print(f' reversal ask<={X}: n={len(p)} hit={hits/max(1,len(p)):.3f} avg={mean(p):+.3f}')
