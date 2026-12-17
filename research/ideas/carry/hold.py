"""Fixed-size carry diagnostic. See HOLD.md. Run from this directory."""
import json
from pathlib import Path
import subprocess
import numpy as np

root = Path(__file__).resolve().parents[2] / 'data/carry'
day = 86400000
start = 1609718400000
end = start + 77*28*day

def read(path):
    return json.loads((root/path).read_text())

def returns(symbol):
    spot = {x[0]: x for x in read(f'px/bns_{symbol}_1d.json')}
    future = {}
    for t in range(start, end+1, 1000*day):
        path = root/f'{symbol}-{t}.json'
        if not path.exists():
            url = f'https://fapi.binance.com/fapi/v1/klines?symbol={symbol}&interval=1d&startTime={t}&endTime={end}&limit=1000'
            data = json.loads(subprocess.check_output(['curl','-fsS','--retry','3',url]))
            if not data or data[0][0] != t:
                raise ValueError('Bad futures range')
            path.write_text(json.dumps(data))
        for row in read(path):
            future[row[0]] = list(map(float,row[1:5]))
    rates = {}
    for t,r,m in read(f'bn/{symbol}.json'):
        hour = t//3600000*3600000
        if not start < hour <= end:
            continue
        if hour in rates or t-hour >= 60000:
            raise ValueError('Duplicate or late funding')
        rates[hour] = (r,m)
    rows = []
    proxy = 0
    for a in range(start,end,28*day):
        b = a+28*day
        s,f = spot[a][1],future[a][0]
        s1,f1 = spot[b][1],future[b][0]
        cash = 0
        minimum = 1
        for t in range(a,b,day):
            minimum = min(minimum, (s+cash+f-future[t][1]-.0016*f)/s)
            for h in [8,16,24]:
                rate,mark = rates[t+h*3600000]
                proxy += int(not mark)
                cash += rate*(float(mark) if mark else spot[t-day if h<24 else t][4])
        cost = .0013*(s+s1)+.0008*(f+f1)
        rows.append([cash/(2*s),(s1-s-f1+f)/(2*s),cost/(2*s),minimum])
    if len(rates)!=77*84:
        raise ValueError('Incomplete funding')
    print(symbol,'proxy marks',proxy,'of',len(rates))
    return np.array(rows)

def report(x):
    gross = x[:,0]+x[:,1]
    net = gross-x[:,2]
    equity = np.r_[0,net.cumsum()]
    return dict(n=len(x),mean=net.mean(),t=net.mean()/net.std(ddof=1)*np.sqrt(len(net)),
                profitable=int(sum(net>0)),stress=(gross-2*x[:,2]).mean(),
                trimmed=np.sort(net)[:-2].mean(),worst=net.min(),
                drawdown=max(np.maximum.accumulate(equity)-equity),
                funding=x[:,0].mean(),basis=x[:,1].mean(),cost=x[:,2].mean())

legs = np.array([returns(x+'USDT') for x in ['BTC','ETH']])
basket = legs.mean(axis=0)
early,later = report(basket[:38]),report(basket[38:])
margin = legs[:,:,3].min()
passed = bool(early['mean']>0 and later['t']>2.4 and later['profitable']>=24 and
              later['stress']>0 and later['trimmed']>0 and margin>.1)
result = dict(early=early,later=later,minimumMargin=margin,passed=passed,legs=legs.tolist())
Path('hold.json').write_text(json.dumps(result,indent=2,allow_nan=False)+'\n')
print(early,later,margin,passed)

def rebalance(symbol, series, first, last):
    prices = {x[0]: x[1] for x in read(f'px/bns_{symbol}_1d.json')}
    futures = {row[0]: float(row[1]) for t in range(start,end+1,1000*day)
               for row in read(f'{symbol}-{t}.json')}
    adjusted = series[first:last].copy()
    adjusted[:,2] = 0
    units = 0
    for i in range(first,last+1):
        t = start+i*28*day
        target = 1/prices[t] if i < last else 0
        fee = abs(target-units)*(.0013*prices[t]+.0008*futures[t])/2
        adjusted[min(i,last-1)-first,2] += fee
        units = target
    if adjusted[:,2].sum() > series[first:last,2].sum()+1e-10:
        raise ValueError('Turnover exceeds complete resets')
    return adjusted

def robust_t(net):
    residual = net-net.mean()
    variance = residual@residual
    for lag in range(1,4):
        variance += 2*(1-lag/4)*(residual[:-lag]@residual[lag:])
    return net.sum()/np.sqrt(variance)

follow = {}
for name,first,last in [('early',0,38),('later',38,77)]:
    assets = {s:rebalance(s,x,first,last) for s,x in zip(['BTCUSDT','ETHUSDT'],legs)}
    x = np.mean(list(assets.values()),axis=0)
    net = x[:,0]+x[:,1]-x[:,2]
    follow[name] = dict(report(x),hac=robust_t(net),assets={k:report(v) for k,v in assets.items()},
                        periods=net.tolist())
    print(name,{k:round(float(v),6) for k,v in follow[name].items() if k not in ['assets','periods']})
    print('stress by asset', [report(v)['stress'] for v in assets.values()])
Path('rebalance.json').write_text(json.dumps(follow,indent=2,allow_nan=False)+'\n')
