"""Point-in-time contrasts. No target or settlement inputs."""
import numpy as np
from bars import OPENS,ROOT,MINUTES,SYMBOLS
THRESHOLDS={'BTCUSDT':250000,'BTCUSDC':50000,'BTCEUR':10000,'ETHUSDT':100000,
            'SOLUSDT':100000,'ETHBTC':10000,'SOLBTC':3000}
def signals(a):
    close={k:v[...,0] for k,v in a.items()}
    convert={'BTCUSDC':close['USDCUSDT'],'BTCEUR':close['EURUSDT'],'ETHBTC':close['BTCUSDT'],
             'SOLBTC':close['BTCUSDT']}
    ok={};imb={}
    for key,threshold in THRESHOLDS.items():
        x=a[key];v=x[...,1]*convert.get(key,1.)
        ok[key]=(x[...,0]>0)&(v>=threshold)&(x[...,3]>=(3 if key=='BTCUSDT' else 2))
        imb[key]=np.where(ok[key],x[...,2],np.nan)
    usd,usdc,eur,eth,sol,ether,solana=(imb[n] for n in ('BTCUSDT','BTCUSDC','BTCEUR','ETHBTC','SOLBTC','ETHUSDT','SOLUSDT'))
    def vote(mask,v):
        return np.where(ok['BTCUSDT']&mask,np.sign(v),0).astype(np.int8)
    def opposite(x):
        return vote((np.abs(x)>=.30)&(x*usd<0)&(np.abs(usd)>=.10),x)
    def same(x,y,z,cut):
        return (x*y>0)&(x*z>0)&(np.abs(x)>=cut)&(np.abs(y)>=cut)&(np.abs(z)>=cut)
    rotation=vote((np.abs(eth)>=.25)&(np.abs(sol)>=.25)&(eth*sol>0)&
                  (np.abs(ether)<.25)&(np.abs(solana)<.25),-eth)
    consensus=vote(same(usdc,eur,-eth,.20)&((usdc*usd<0)|(np.abs(usd)<.10)),usdc)
    def gap(x):return np.log(x/close['BTCUSDT'])*1e4
    dc=gap(close['BTCUSDC']*close['USDCUSDT'])
    de=gap(close['BTCEUR']*close['EURUSDT'])
    dt=gap(close['ETHUSDT']/close['ETHBTC'])
    active=ok['BTCUSDC']&ok['BTCEUR']&ok['ETHUSDT']&ok['ETHBTC']
    conversion=vote(active&(np.abs(dc)>=2)&(np.abs(de)>=2)&(de*dc>0)&(dt*dc>0),dc)
    return {'usdc':opposite(usdc),'euro':opposite(eur),'rotation':rotation,
            'consensus':consensus,'conversion':conversion}

def read():
    data={}
    for sym in SYMBOLS:
        with np.load(ROOT/(sym+'.npz'),allow_pickle=False) as f:
            assert np.array_equal(f['t'],OPENS)
            x=f['values']
            assert x.shape==(len(OPENS),len(MINUTES),4) and np.nanmax(abs(x[...,2]))<1.000001
            data[sym]=x
    return data

if __name__=='__main__':
    rows=read()
    directions=signals(rows)
    np.savez_compressed(ROOT/'directions.npz',t=OPENS,spot=rows['BTCUSDT'][...,0],**directions)
    for k,x in directions.items():print(k,(x!=0).sum(axis=0),flush=True)
