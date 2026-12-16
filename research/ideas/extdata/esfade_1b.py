"""ESFADE.md Test 1b: Yahoo ES=F 5-minute bars (public, read-only) -> x per WXBTC15M window, then scored by esfade_score.mjs.
Yahoo stamps a 5-minute bar by its start; the bar starting at window open t closes at second 300."""
import json, math, subprocess, time
now=int(time.time()); P={}
for a in range(now-59*86400, now, 10*86400):
    u=f'https://query1.finance.yahoo.com/v8/finance/chart/ES=F?interval=5m&period1={a}&period2={min(a+10*86400,now)}'
    r=json.loads(subprocess.run(['curl','-sf','-A','Mozilla/5.0',u],capture_output=True,check=True).stdout)['chart']['result'][0]
    for t,c in zip(r['timestamp'],r['indicators']['quote'][0]['close']):
        if c is not None and t%300==0: P[t]=c
    time.sleep(1)
json.dump(P,open('research/data/extdata/es5m.json','w'))
ks=sorted(P);print('bars',len(P),time.strftime('%Y-%m-%d %H:%M',time.gmtime(ks[0])),'->',time.strftime('%Y-%m-%d %H:%M',time.gmtime(ks[-1])))
END=1795392000  # 17 Nov 2026 00:00 UTC... extended to 17 Nov 23:59 per amendment
END=1795478400
out={}
for t in range(ks[0]//900*900, END, 900):
    if any(t-300*k not in P for k in (0,1,2,3)): continue
    r=[math.log(P[b]/P[b-300]) for b in range(t-23*300,t+300,300) if b in P and b-300 in P]
    if len(r)<20: continue
    mu=sum(r)/len(r);sd=math.sqrt(sum((x-mu)**2 for x in r)/len(r))
    if sd>0: out[t]=math.log(P[t]/P[t-900])/(sd*math.sqrt(3))
json.dump(out,open('research/data/duka/esfade-x.json','w'))
xs=sorted(out.values());print('windows with x',len(out),'first',time.strftime('%Y-%m-%d',time.gmtime(min(out))),'q20/q80',round(xs[len(xs)//5],3),round(xs[4*len(xs)//5],3))
