"""Independent offline arithmetic checks for registration 8, funding, and result summaries."""
import base64
import itertools
import json
import math
from decimal import Decimal
from pathlib import Path
import numpy as np

ROOT=Path('research/data')
def read(path): return json.loads(path.read_text())
def merged(name):
    return {int(t):v for suffix in ['oos','is'] for t,v in read(ROOT/(name+'-'+suffix+'.json')).items()}

def eq(a,b,eps=1e-7):
    if not math.isclose(a,b,rel_tol=eps,abs_tol=eps): raise ValueError(f'{a} differs from {b}')

def unit(p, spread): return (p+spread+.01)/.97

def check_table(sample, reference):
    a=np.asarray(sample,dtype=float)
    if len(a)!=reference['n']:raise ValueError(f'Count mismatch {len(a)} vs {reference}')
    eq(a.mean(),reference['net'],.0000051)
    eq(a.mean()*math.sqrt(len(a))/a.std(ddof=1),reference['t'],.0000051)

def price(data, i):
    raw=np.frombuffer(base64.b64decode(data),dtype='<i2')
    valid=raw[max(0,i-3):i+1]
    seen=valid[valid>0]
    return None if not seen.size else float(seen[-1])/10000

def verify8():
    report=read(Path('research/backtestinvented.json'))
    meta=merged('world-late')
    chart=merged('world1s')
    book=read(ROOT/'world-box.json')
    design=[[x['design'] for x in r['design']] for r in report['families']]
    if [len(x) for x in design]!=[8,18,9]: raise ValueError('Variant count')
    for group,series,offset,secs,hs in [(0,'WXBTC5M',-600,[30,60,120,180],.004),
                                         (1,'WXBTC60M',2700,[60,180,300,480],.0017)]:
        diffs=[]
        rows=[[] for _ in secs]
        broken=0
        for start,x in book[series].items():
            t=int(start)+offset
            inner=meta[t]
            if inner['close']!=x['close']: diffs.append(t)
            if inner['open']==x['open']: continue
            above=inner['open']<x['open']
            wins=int((inner['result']=='yes')==above)+int(x['up']!=above)
            broken+=int(wins==0)
            if int(start)>=1792627200: continue
            for j,sec in enumerate(secs):
                p=price(inner['p'] if group==0 else chart[t],sec)
                other=x['p'][j]
                if not p or not other or p>=1 or other>=1: continue
                cost=unit(p if above else 1-p,.005)+unit(1-other if above else other,hs)
                rows[j].append(wins-cost)
        for j,r in enumerate(rows): check_table(r,design[0][j+4*group])
        print(series,'different settlements',len(diffs),'both legs lost',broken)
    px=np.fromfile(ROOT/'btc1s-close.f32',dtype='<f4').astype(float)
    starts=np.arange(1781512200,1789374600,900)
    K=np.array([meta[t]['open'] for t in starts])
    y=np.array([meta[t]['result']=='yes' for t in starts])
    origin=starts-1780272000
    opening=px[origin[:,None]+np.arange(-59,1)].mean(axis=1)
    ret=np.diff(np.log(px),prepend=0.)
    for mi,sec in enumerate([180,300,420]):
        now=origin+sec
        post=ret[now[:,None]-np.arange(120)].std(axis=1,ddof=1)
        prior=ret[now[:,None]-np.arange(120,1920)].std(axis=1,ddof=1)
        ratio=post/prior
        P=np.array([price(chart[t],sec) or np.nan for t in starts])
        F=np.array([price(chart[t],sec+5) or np.nan for t in starts])
        def returns(mask,d):
            p=np.where(d,F,1-F)
            gate=mask & (P<1) & (p>=.15)&(p<=.70)
            return ((y==d).astype(float)-unit(p,.005))[gate]
        for j,mask in enumerate([ratio>=2,ratio>=3,ratio<=.5]):
            for reverse in (0,1):
                check_table(returns(mask,(P>=.5)^bool(reverse)),design[1][j*6+mi*2+reverse])
        spot=px[now]*K/opening
        for j,k in enumerate([250,500,1000]):
            lo=np.minimum(spot,K)+5
            hi=np.maximum(spot,K)-5
            check_table(returns(np.ceil(lo/k)<=np.floor(hi/k),spot>K),design[2][j*3+mi])
    print('Verified 35 design sample counts, means and t statistics')

def funding():
    data=read(ROOT/'hl-btc.json')
    reported=read(Path('research/books/carry.json'))
    spot=[Decimal(str(x[1])) for x in data['spotBars']]
    perp=[Decimal(str(x[1])) for x in data['perpBars']]
    funding=[Decimal(x['fundingRate']) for x in data['funding'] if x['time']//3600000>data['start']//3600000]
    if len(spot)!=len(perp) or len(funding)+1!=len(spot): raise ValueError('Incomplete history')
    def net(a,b):
        spread=(spot[b]-perp[b])-(spot[a]-perp[a])
        flow=sum(x*r for x,r in zip(spot[a+1:b+1],funding[a:b]))
        all_fees=Decimal('.0008')*(spot[a]+spot[b])+Decimal('.00055')*(perp[a]+perp[b])
        return float((flow+spread-all_fees)/spot[a])
    eq(net(0,4368),reported['continuous']['net'],1e-12)
    eq(sum(net(a,a+168) for a in range(0,4368,168)),reported['reopenWeekly']['net'],1e-12)
    eq(float(sum(map(abs,funding))*Decimal('11.75')/26),reported['fixedNotionalIllustration']['perfectSignGrossWeeklyBound'],1e-12)
    print('Verified 4,368 payments and both hedge paths using decimal arithmetic')

def results(path):
    data=read(path)
    def verify(x):
        if isinstance(x,list):
            for y in x:verify(y)
        if not isinstance(x,dict):return
        if 'weekly' in x and 'signP' in x:
            a=np.array(x['weekly'])
            eq(a.mean(),x['mean'])
            eq(a.sum(),x['net'])
            eq(23.5+a.sum(),x['endingCash'])
            eq(sum(x['counts']),x['wins']+x['losses'])
            eq(x['trades']+sum(x['refused'].values())+sum(x['blocks'].values()),x['signals'])
            eq(np.count_nonzero(a<0),x['losing'])
            eq(np.count_nonzero(a>=6),x['target'])
            if x['t']>0:
                eq(a.mean()*math.sqrt(len(a))/a.std(ddof=1),x['t'])
                signs=np.array(list(itertools.product([-1.,1.],repeat=len(a))))
                eq(np.mean(signs@a>=a.sum()-1e-9),x['signP'])
        for v in x.values():verify(v)
    verify(data)
    print('Verified account totals and positive t statistics',path)

if __name__=='__main__':
    verify8()
    funding()
    for filename in ['results.json','consensus.json']:
        path=Path('research/books')/filename
        if path.exists():results(path)
