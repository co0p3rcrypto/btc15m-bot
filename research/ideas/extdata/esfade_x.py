"""ESFADE.md Test 1 feature: x per WXBTC15M window at s=300 from Dukascopy USA500 1-minute prices.
python3 research/ideas/extdata/esfade_x.py"""
import json, math
P={int(k):v for k,v in json.load(open('research/data/duka/usa500-1m.json')).items()}
START,END=1781512200,1795392000   # 15 Jun 08:30 UTC .. 17 Nov 2026 00:00 (ESFADE.md)
out={}
for t in range(START,END,900):
    L=(t+300)//60*60-60                       # last complete minute before second 300
    mins=[L-60*k for k in range(16)]
    if any(m not in P for m in mins): continue
    r=[math.log(P[m]/P[m-60]) for m in range(L-119*60,L+60,60) if m in P and m-60 in P]
    if len(r)<100: continue
    mu=sum(r)/len(r); sd=math.sqrt(sum((x-mu)**2 for x in r)/len(r))
    if sd<=0: continue
    out[t]=math.log(P[L]/P[L-900])/(sd*math.sqrt(15))
json.dump(out,open('research/data/duka/esfade-x.json','w'))
xs=sorted(out.values());print('windows with x',len(out),'q20/q80',round(xs[len(xs)//5],3),round(xs[4*len(xs)//5],3))
