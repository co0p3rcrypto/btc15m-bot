"""Offline reconstruction of a loosely described pullback strategy. See TREND.md."""
import json
from pathlib import Path
from collections import defaultdict
import numpy as np

ROOT = Path('research/data/um')
PAIRS = 'BTC ETH SOL BNB XRP LINK AVAX'.split()
BASE, START, SPLIT, END = 1777593600, 1781512200, 1789374600, 1797237000
WEEK = 604800
NAMES = ['full', 'pullback', 'trend']

def smooth(x, n, alpha):
    x = np.asarray(x, float)
    out = np.full(len(x), np.nan)
    valid = np.flatnonzero(np.isfinite(x))
    if len(valid) < n: return out
    i = valid[0] + n - 1
    out[i] = x[i-n+1:i+1].mean()
    for j in range(i+1,len(x)):
        out[j] = out[j-1] + alpha*(x[j]-out[j-1])
    return out

def ema(x,n): return smooth(x,n,2/(n+1))
def wilder(x,n=14): return smooth(x,n,1/n)
def div(a,b,fallback=0.):
    return np.divide(a,b,out=np.full_like(a,float(fallback),dtype=float),where=b!=0)

def rollup(bars,k):
    # Raw columns open, high, low, close, volume, quote volume, taker base, taker quote.
    cut = (len(bars)//k)*k
    b = bars[:cut].reshape((-1,k,8))
    return np.stack([b[:,0,0], b[:,:,1].max(1), b[:,:,2].min(1), b[:,-1,3],
                     b[:,:,4].sum(1), b[:,:,5].sum(1)],axis=1)

def indicators(b):
    _, high, low, close, *_ = b.T
    last = np.roll(close,1)
    tr = np.maximum(high-low,np.maximum(np.abs(high-last),np.abs(low-last)))
    tr[0]=high[0]-low[0]
    atr=wilder(tr)
    plus=np.diff(high,prepend=high[0])
    minus=-np.diff(low,prepend=low[0])
    up=wilder(np.where((plus>minus)&(plus>0),plus,0.))
    down=wilder(np.where((minus>plus)&(minus>0),minus,0.))
    # ATR cancels in the ratio defining DX.
    adx=wilder(100*div(np.abs(up-down),up+down))
    diff=np.diff(close,prepend=close[0])
    gain=wilder(np.maximum(0.,diff))
    loss=wilder(np.maximum(0.,-diff))
    rsi=100*div(gain,gain+loss,.5)
    return atr,adx,rsi

def higher(bars,k):
    b=rollup(bars,k)
    diff=ema(b[:,3],20)-ema(b[:,3],50)
    _,adx,_=indicators(b)
    return np.where((adx>=20)&np.isfinite(diff),np.sign(diff),0)

def signals(bars):
    five=rollup(bars,5)
    fifteen=rollup(bars,15)
    atr,_,rsi=indicators(fifteen)
    ma=ema(fifteen[:,3],20)
    h1=higher(bars,60)
    h4=higher(bars,240)
    # Array index j is the final minute of the most recently COMPLETED bar.
    # At 13:05 the 13:00–14:00 bar is still unavailable.
    end=np.arange(5,len(five)*5+1,5,dtype=int)
    end=end[end>=240*60]
    m=end//15-1
    d=h1[end//60-1]
    trend=(d!=0)&(d==h4[end//240-1])
    o,h,l,c,_,_=five[end//5-1].T
    trigger=(d*(c-o)>0)&(np.abs(c-o)>=.4*(h-l))&(d*(c-five[end//5-2,3])>0)
    _,high,low,close,vol,qvol=fifteen.T
    session=np.arange(len(close))//96*96
    def cum(x):
        a=np.r_[0.,np.cumsum(x)]
        return a[1:]-a[session]
    vwap=div(cum(qvol),cum(vol),np.nan)
    a=np.r_[0.,np.cumsum(vol)]
    strong=(vol[m]>=1.2*(a[m]-a[m-20])/20)&(d*(close[m]-vwap[m])>=0)
    pull=(np.where(d>0,low[m]<=ma[m],high[m]>=ma[m])&(d*(close[m]-ma[m])>=0)&
          (np.abs(close[m]-ma[m])<=atr[m])&(rsi[m]>=40)&(rsi[m]<=60))
    enabled=trend&trigger&(atr[m]/close[m]>=.0005)&(atr[m]/close[m]<=.02)
    result={}
    for name,gate in zip(NAMES,[enabled&pull&strong,enabled&pull,enabled]):
        result[name]=[(int(i),int(side),float(v)) for i,side,v in zip(end[gate],d[gate],atr[m[gate]])]
    return result

def baseline(symbol):
    path=ROOT/(symbol+'USDT.f64')
    bars=np.fromfile(path,dtype='<f8').reshape((-1,8))
    if len(bars)!=(END-BASE)//60: raise ValueError('Missing minutes')
    raw=json.loads((ROOT/(symbol+'USDT-rates.json')).read_text())
    rates={}
    for r in raw:
        i=(int(r['fundingTime'])-BASE*1000)//60000
        if i in rates: raise ValueError('Duplicate funding')
        rates[i]=float(r['fundingRate'])*float(r['markPrice'])
    return bars,rates,signals(bars)

def exit_bar(p,o,h,l,close,last_minute):
    # Settle gaps at worse price, then resolve stop/target uncertainty against the trade.
    d=p['d']
    stop=p['stop']
    entry=p['entry']
    R=p['R']
    good,bad=(h,l) if d==1 else (l,h)
    if d*(bad-stop)<=0:
        return [(p['q'],o if d*(o-stop)<0 else stop)]
    fills=[]
    q=p['q']
    if not p['trimmed'] and d*(good-entry)>=R:
        fills.append((q/2,entry+d*R))
        p['trimmed']=True
        q/=2
        p['stop']=entry
    if d*(good-entry)>=2*R:
        fills.append((q,entry+2*d*R))
    elif last_minute:
        fills.append((q,close))
    elif p['trimmed']:
        new_stop=good-d*R
        if d*(new_stop-p['stop'])>0: p['stop']=new_stop
    return fills

def summary(returns,weekly,days,blocks,drawdown):
    wins=sum(1 for r in returns if r>0)
    pos=sum(1 for v in days.values() if v>0)
    neg=sum(1 for v in days.values() if v<0)
    w=np.array(weekly,dtype=float)
    sem=w.std(ddof=1)/np.sqrt(len(w))
    return dict(trades=len(returns),wins=wins,losses=len(returns)-wins,net=float(w.sum()),
                weeklyMean=float(w.mean()),median=float(np.median(w)),worst=float(w.min()),
                weekly=[float(x) for x in w],positiveDays=pos,negativeDays=neg,flatDays=len(days)-pos-neg,
                winningWeeks=int((w>0).sum()),zeroWeeks=int((w==0).sum()),atLeastSix=int((w>=6).sum()),
                ex5=float((w.sum()-sum(sorted([r for r in returns if r>0],reverse=True)[:5]))/13),
                ci95=[float(w.mean()-2.179*sem),float(w.mean()+2.179*sem)],
                drawdown=float(drawdown),blocks=dict(blocks))

def replay(data,name,start,end,cost=.0008,use_funding=True):
    a,b=(start-BASE)//60,(end-BASE)//60
    open_positions={}
    cash=peak=23.5
    max_dd=0.
    trades=[]
    daily=defaultdict(float)
    blocks=defaultdict(int)
    week=[0.]*13
    events=defaultdict(list)
    for sym,(_,_,rules) in data.items():
        for idx,d,atr in rules[name]:
            if a<=idx and idx+1<b: events[idx+1].append((sym,d,atr))
    day=None
    paused=False
    total_fee=total_funding=0.
    for i in range(a,b):
        t=BASE+i*60
        if t//86400!=day:
            day=t//86400
            daily[day]+=0.
            day_equity=cash+sum(p['q']*p['d']*(data[sym][0][i-1,3]-p['entry']) for sym,p in open_positions.items())
            gross=0.
            paused=False
        for sym,d,atr in events.get(i,()):
            if sym in open_positions or len(open_positions)>=3:
                blocks['concurrency']+=1
                continue
            if paused or gross+len(open_positions)+1>5 or cash<len(open_positions)+1:
                blocks['pauseOrCash']+=1
                continue
            entry=float(data[sym][0][i,0])
            R=1.5*atr
            if R/entry+cost*(2+R/entry)>.005*cash:
                blocks['stopSize']+=1
                continue
            open_positions[sym]=dict(entry=entry,d=d,R=R,stop=entry-d*R,q=1/entry,trimmed=False,
                                     at=i,w=(t-start)//WEEK,pnl=-cost)
            cash-=cost
            daily[day]-=cost
            total_fee+=cost
        for sym,p in list(open_positions.items()):
            bars,rates,_=data[sym]
            if use_funding and i in rates:
                flow=-p['d']*p['q']*rates[i]
                p['pnl']+=flow
                cash+=flow
                daily[day]+=flow
                total_funding+=flow
            done=i-p['at']>=239 or i==b-1
            for q,price in exit_bar(p,*bars[i,:4],done):
                fee=cost*q*price
                delta=q*(price-p['entry'])*p['d']-fee
                p['pnl']+=delta
                total_fee+=fee
                cash+=delta
                daily[day]+=delta
                p['q']-=q
            if p['q']<=1e-15:
                trades.append(p['pnl'])
                week[p['w']]+=p['pnl']
                gross+=max(0.,-p['pnl'])
                del open_positions[sym]
        marked=cash+sum(p['q']*p['d']*(data[sym][0][i,3]-p['entry']) for sym,p in open_positions.items())
        peak=max(marked,peak)
        max_dd=max(max_dd,peak-marked)
        if marked<=.98*day_equity: paused=True
    if open_positions or abs(cash-23.5-sum(trades))>1e-8: raise ValueError('Accounting drift')
    return {**summary(trades,week,daily,blocks,max_dd),'costs':float(total_fee),'funding':float(total_funding)}

def main():
    data={s:baseline(s) for s in PAIRS}
    timed={name:[[BASE+i*60,d] for i,d,_ in rows if START<=BASE+i*60<END and (BASE+i*60)%900 in (0,300)]
           for name,rows in data['BTC'][2].items()}
    (ROOT/'world-signal.json').write_text(json.dumps(timed))
    result={'assumption':'One-dollar normalized exposure. No leverage or executable-size claim.',
            'universe':PAIRS,'worldTriggers':{k:len(v) for k,v in timed.items()},'variants':{}}
    for name in NAMES:
        periods={}
        for label,a,b in [('design',START,SPLIT),('later',SPLIT,END)]:
            report={k:replay(data,name,a,b,cost,funding) for k,cost,funding in
                    [('base',.0008,True),('stress',.001,True),('gross',0,False)]}
            r=report['base']
            print(name,label,r['trades'],r['wins'],'net',r['net'],'weekly',r['weeklyMean'],
                  'stress',report['stress']['weeklyMean'],'gross',report['gross']['weeklyMean'],flush=True)
            periods[label]=report
        result['variants'][name]=periods
    Path('research/books/pullback.json').write_text(json.dumps(result,indent=2,allow_nan=False)+'\n')

if __name__=='__main__': main()
