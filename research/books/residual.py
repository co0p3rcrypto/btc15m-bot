"""Protocol 13. Weekly estimator for the distribution of remaining BTC returns and book residuals."""
import base64
import json
from pathlib import Path
import numpy as np

from pullback import BASE, START, SPLIT, END, WEEK, PAIRS, ROOT

DATA=Path('research/data')
SECONDS=np.array([65,185,305,425,545])
ORIGIN=1780272000
MODELS=['chart','distribution','correction','futures']
def combine(stem):
    return {int(t):v for k in ['oos','is'] for t,v in json.loads((DATA/(stem+'-'+k+'.json')).read_text()).items()}

def logit(p):
    p=np.clip(p,.005,.995)
    return np.log(p/(1.-p))

def sigmoid(v):
    return 1./(1.+np.exp(-np.clip(v,-18,18)))

def rolling_rms(x,index,k):
    values=np.r_[0.,np.cumsum(np.square(np.diff(np.log(x),prepend=np.log(x[0]))))]
    return np.sqrt(np.maximum(0.,(values[index+1]-values[index+1-k])/k))

def features():
    late,label,charts=combine('world-late'),combine('world'),combine('world1s')
    windows=np.arange(START,END,900)
    tape=np.array([np.frombuffer(base64.b64decode(charts[t]),dtype='<i2') for t in windows])*.0001
    if tape.shape!=(len(windows),601): raise ValueError('Chart shape')
    times=np.repeat(windows,len(SECONDS))
    s=np.tile(SECONDS,len(windows))
    p=tape[:,SECONDS].ravel()
    prev=tape[:,SECONDS-60].ravel()
    settle=np.repeat([label[t]['settled'] for t in windows],len(SECONDS))
    y=np.repeat([float(label[t]['up']) for t in windows],len(SECONDS))
    world_move=np.repeat([np.log(late[t]['close']/late[t]['open']) for t in windows],len(SECONDS))
    if np.any((world_move>=0)!=y) or np.any(settle<times+960): raise ValueError('Settlement mismatch')
    px=np.fromfile(DATA/'btc1s-close.f32',dtype='<f4').astype(float)
    if not (np.isfinite(px).all() and np.all(px>0)): raise ValueError('Bad Binance price')
    # No close stamped after decision time. Minute series is indexed by opening minute.
    minute=px[59::60]
    idx=(times+s-ORIGIN)//60-1
    current=px[times+s-ORIGIN]
    ref=np.repeat(px[windows[:,None]-ORIGIN+np.arange(-60,0)].mean(axis=1),len(SECONDS))
    v5,v30,v240,v1440=[rolling_rms(minute,idx,k) for k in (5,30,240,1440)]
    vol=np.maximum(.00007,np.sqrt(.4*v5*v5+.3*v30*v30+.2*v240*v240+.1*v1440*v1440))
    width=vol*np.sqrt((900-s-1-40)/60.)
    move=np.log(current/ref)
    z=move/width
    residual=(world_move-move)/width
    angle=2*np.pi*(times%86400)/86400
    weekend=((times//86400+3)%7>=5).astype(float)
    m=2*p-1
    beta=np.clip(z,-5,5)
    phase=s/900.
    daily=np.log(np.maximum(v1440,.00001)/vol)
    short=np.log(np.maximum(v5,.00001)/vol)
    delta=np.log(current/px[times+s-ORIGIN-60])/vol
    recent=np.log(current/px[times+s-ORIGIN-10])/vol
    x=[m,m**3,logit(p),beta,np.tanh(beta),short*m,daily*m,np.log(vol)*m,phase*m,phase*beta,
       np.sin(angle)*m,np.cos(angle)*m,weekend*m,delta,recent,p-prev]
    # Futures at whole-minute boundary, no use of the still-forming bar.
    j=(times+s-BASE)//60-1
    baskets={}
    raw=[np.memmap(ROOT/(coin+'USDT.f64'),dtype='<f8',mode='r').reshape(-1,8) for coin in PAIRS]
    fut=[]
    sig=np.stack([np.maximum(rolling_rms(a[:,3],j,60),.00005) for a in raw],axis=1)
    for k in (1,5,15):
        changes=np.stack([np.log(a[j,3]/a[j-k,3]) for a in raw],axis=1)
        norm=changes/sig/np.sqrt(k)
        others=np.median(norm[:,1:],axis=1)
        gap=others-norm[:,0]
        dispersion=np.median(np.abs(norm[:,1:]-others[:,None]),axis=1)
        vote=np.sign(norm[:,1:]).sum(1)
        buy=[]
        for a in raw:
            total=np.r_[0.,np.cumsum(a[:,5])]
            bought=np.r_[0.,np.cumsum(a[:,7])]
            buy.append(2*(bought[j+1]-bought[j+1-k])/np.maximum(total[j+1]-total[j+1-k],1.)-1)
        imbalance=np.stack(buy,axis=1)
        basis=(changes[:,0]-np.log(minute[idx]/minute[idx-k]))/vol/np.sqrt(k)
        fut.extend([gap,others,dispersion*m,basis,imbalance[:,0],np.median(imbalance[:,1:],axis=1),
                    m*np.abs(imbalance[:,0])])
        if k in (1,5):
            up=((norm[:,1:]>0).sum(1)>=5)&(gap>=1.5)
            down=((norm[:,1:]<0).sum(1)>=5)&(gap<=-1.5)
            baskets[k]=up.astype(int)-down.astype(int)
    keep=(p>0)&(p<1)&(prev>0)&(prev<1)
    xs=np.column_stack(x)
    fs=np.column_stack(fut)
    if not np.isfinite(xs[keep]).all() or not np.isfinite(fs[keep]).all():raise ValueError('Missing features')
    return {name:a[keep] for name,a in dict(t=times,s=s,p=p,settle=settle,y=y,z=z,
            residual=residual,core=xs,futures=fs,b1=baskets[1],b5=baskets[5]).items()}

def empirical(train_residual,threshold,own=False):
    # Causal cross-week use. Exclude each training row from its own reference sample.
    n=len(train_residual)
    count=n-np.searchsorted(np.sort(train_residual),threshold,side='left')
    if own:
        count=count-(train_residual>=threshold).astype(int)
        n-=1
    return (count+1)/(n+2)

def weighted_ridge(train,test,y,prob,baseline,w):
    mu=np.average(train,axis=0,weights=w)
    scale=np.sqrt(np.average((train-mu)**2,axis=0,weights=w))
    def prepare(a):
        return np.column_stack((np.ones(len(a)),np.clip((a-mu)/np.maximum(scale,1e-8),-4,4)))
    x,z=prepare(train),prepare(test)
    coef=np.zeros(x.shape[1])
    pen=np.eye(len(coef))*200
    offset=logit(prob)
    for _ in range(30):
        h=sigmoid(offset+x@coef)
        g=x.T@(w*(h-y))+pen@coef
        H=x.T@((w*h*(1-h))[:,None]*x)+pen
        step=np.linalg.solve(H,g)
        coef-=step
        if np.max(np.abs(step))<1e-8: break
    else: raise ValueError('No convergence')
    return sigmoid(logit(baseline)+z@coef)

def predict_week(d,cut):
    fit=(d['t']<cut)&(d['settle']<cut)
    test=(d['t']>=cut)&(d['t']<cut+WEEK)
    if not fit.any() or not test.any(): raise ValueError('Empty split')
    pit=np.zeros(len(d['t']))
    for s in SECONDS:
        a=fit&(d['s']==s)
        b=test&(d['s']==s)
        if a.sum()<100: raise ValueError('Insufficient prior observations')
        pit[a]=empirical(d['residual'][a],-d['z'][a],True)
        pit[b]=empirical(d['residual'][a],-d['z'][b])
    _,inv,counts=np.unique(d['t'][fit],return_inverse=True,return_counts=True)
    weights=1./counts[inv]
    core=np.column_stack((d['core'],logit(pit)-logit(d['p']),pit-d['p']))
    all_features=np.column_stack((core,d['futures']))
    output=[d['p'][test],pit[test]]
    for a in (core,all_features):
        output.append(weighted_ridge(a[fit],a[test],d['y'][fit],d['p'][fit],d['p'][test],weights))
    return test,np.stack(output,axis=1),int(np.max(d['settle'][fit]))

def score_week(t,y,forecasts):
    _,inv,counts=np.unique(t,return_inverse=True,return_counts=True)
    p=np.clip(forecasts,.000001,.999999)
    w=1/counts[inv]
    target=y[:,None]
    loss=-(target*np.log(p)+(1-target)*np.log(1-p))
    return {'windows':len(counts),'points':len(t),
            'brier':np.average((target-p)**2,axis=0,weights=w).tolist(),
            'logLoss':np.average(loss,axis=0,weights=w).tolist()}

def summarize(weeks):
    n=len(weeks)
    critical={9:2.306004,13:2.178813}[n]
    out={}
    for measure in ['brier','logLoss']:
        rates=np.array([x[measure] for x in weeks])
        diff=rates-rates[:,[0]]
        ci=critical*diff.std(axis=0,ddof=1)/np.sqrt(n)
        out[measure]={m:{'mean':float(rates[:,i].mean()),'minusChart':float(diff[:,i].mean()),
            'ci95':[float(diff[:,i].mean()-ci[i]),float(diff[:,i].mean()+ci[i])]} for i,m in enumerate(MODELS)}
    return out

def main():
    d=features()
    rows={}
    weeks=[]
    for w in range(4,26):
        cut=START+w*WEEK
        test,p,last=predict_week(d,cut)
        r=score_week(d['t'][test],d['y'][test],p)
        weeks.append(dict(start=cut,lastLabel=last,**r))
        if last>=cut:raise ValueError('Early release')
        for t,s,probs,b1,b5 in zip(d['t'][test],d['s'][test],p,d['b1'][test],d['b5'][test]):
            rows.setdefault(int(t),[]).append([int(s),*probs[1:].tolist(),int(b1),int(b5)])
        print('Week',w+1,r['windows'],'windows',flush=True)
    report={'models':MODELS,'weeks':weeks,'design':summarize(weeks[:9]),'later':summarize(weeks[9:])}
    (DATA/'forecast-rows.json').write_text(json.dumps(rows,allow_nan=False))
    Path('research/books/forecast.json').write_text(json.dumps(report,indent=2,allow_nan=False)+'\n')
    print(report['later'])

if __name__=='__main__': main()
