"""Forecast chart changes using completed ticks only, as specified in EXIT.md."""
import base64
import json
from pathlib import Path
import numpy as np
from scipy.special import ndtr
from sklearn.ensemble import HistGradientBoostingRegressor
from threadpoolctl import threadpool_limits

START, WEEK, ORIGIN=1781512200,604800,1780272000
ROOT=Path('research/data')
HORIZONS=[30,90]
GRID=np.arange(60,501,10)
N=672*len(GRID)

def week_arrays(week,charts,px,flow):
    opens=np.arange(START+week*WEEK,START+(week+1)*WEEK,900)
    tape=np.array([np.frombuffer(base64.b64decode(charts[str(t)]),dtype='<i2') for t in opens])*.0001
    tape[(tape<=0)|(tape>=1)]=np.nan
    t=np.repeat(opens,len(GRID))
    w=np.repeat(np.arange(len(opens)),len(GRID))
    s=np.tile(GRID,len(opens))
    i=t+s-ORIGIN
    p=tape[w,s]
    ref=px[opens[:,None]-ORIGIN+np.arange(-60,0)].mean(1)
    move=np.log(px[i]/ref[w])
    tau=(900-s-1-40)/60
    clock=2*np.pi*(t%86400)/86400
    features=[s,p,np.minimum(p,1-p),np.sin(clock),np.cos(clock),((t//86400+3)%7>=5),move]
    # Lag and current-second closes are visible when each decision bucket ends.
    for k in [1,3,5,10,15,30,60]:
        bp=1e4*np.log(px[i]/px[i-k])
        change=p-tape[w,s-k]
        features.extend([bp,change])
        if k in (5,15,60):
            a=flow[i[:,None]-np.arange(k)]
            features.extend([a.sum(1),np.abs(a).sum(1)])
            recent=tape[w[:,None],s[:,None]-np.arange(k)]
            highest=np.nanmax(recent,axis=1,initial=0)
            lowest=np.nanmin(recent,axis=1,initial=1)
            features.extend([p-highest,p-lowest,np.nansum(np.abs(np.diff(recent,axis=1)),axis=1)])
    for k in [5,30,120]:
        r=np.diff(np.log(px[i[:,None]-60*np.arange(k+1)]),axis=1)
        vol=np.maximum(.00007,np.sqrt(np.mean(r*r,axis=1)))
        z=move/(vol*np.sqrt(tau))
        features.extend([vol,z,ndtr(z)-p])
    for k in [5,15,60]:
        total=0
        for j in range(k):
            total+=np.square(np.log(px[i-j]/px[i-j-1]))
        features.append(np.sqrt(total*60/k))
    X=np.column_stack(features).astype('f4')
    targets=np.column_stack([tape[w,s+h]-p for h in HORIZONS])
    return X,p,targets

def main():
    charts={k:v for part in ['oos','is'] for k,v in json.loads((ROOT/f'world1s-{part}.json').read_text()).items()}
    px=np.fromfile(ROOT/'btc1s-close.f32',dtype='<f4').astype(float)
    flow=np.fromfile(ROOT/'btc1s-flow.f32',dtype='<f4').astype(float)
    if not (np.isfinite(px).all() and np.isfinite(flow).all() and np.all(px>0) and px.shape==flow.shape):
        raise ValueError('Bad spot tape')
    table=np.full((26,N,3),np.nan,dtype='<f4')
    diagnostics=[]
    recent=[]
    for week in range(26):
        X,p,y=week_arrays(week,charts,px,flow)
        table[week,:,0]=p
        if week>=4:
            observed=np.isfinite(p)
            trainX=np.concatenate([a for a,_ in recent])
            trainY=np.concatenate([a for _,a in recent])
            diag={'week':week+1,'start':START+week*WEEK,'trainStart':START+(week-4)*WEEK}
            for j,h in enumerate(HORIZONS):
                train=np.isfinite(trainY[:,j])
                model=HistGradientBoostingRegressor(loss='squared_error',learning_rate=.08,max_iter=60,max_leaf_nodes=15,
                    min_samples_leaf=400,l2_regularization=10,early_stopping=False,random_state=64)
                model.fit(trainX[train],trainY[train,j])
                table[week,observed,1+j]=model.predict(X[observed])
                matched=observed&np.isfinite(y[:,j])
                target=y[matched,j]
                prediction=table[week,matched,1+j]
                diag[str(h)]={'training':int(train.sum()),'inferred':int(observed.sum()),'matched':int(matched.sum()),
                              'mse':float(np.mean((target-prediction)**2)),'noChange':float(np.mean(target**2))}
            diagnostics.append(diag)
            print('Week',week+1,[(h,round(1-diag[str(h)]['mse']/diag[str(h)]['noChange'],4)) for h in HORIZONS],flush=True)
        recent.append((X,y))
        recent=recent[-4:]
    table.tofile(ROOT/'exit-predictions.f32')
    Path('research/books/repricing.json').write_text(json.dumps(diagnostics,indent=2,allow_nan=False)+'\n')

if __name__=='__main__':
    with threadpool_limits(limits=2):
        main()
