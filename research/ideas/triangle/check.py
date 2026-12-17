"""Cross-check the target offset and direction statistics with the separately cached BTC series."""
from bars import ROOT,OPENS,MINUTES
from score import FIRST,LATER
import numpy as np
import json
from pathlib import Path

def check():
    with np.load(ROOT/'directions.npz') as votes,np.load(ROOT/'targets.npz') as prices:
        report=json.loads(Path(__file__).with_name('results.json').read_text())
        raw=np.load(ROOT.parent/'long'/'btc_spot.npz')
        x=raw['data'][:,1]
        i=(OPENS-int(raw['origin']))//60
        for group,(lo,hi) in [('design',FIRST),('later',LATER)]:
            span=(OPENS>=lo)&(OPENS<hi)
            end=x[i[span]+14]
            known=np.isfinite(prices['exit'][span])
            assert np.allclose(end[known],prices['exit'][span][known],rtol=0,atol=1e-8)
            for name,row in report[group].items():
                key,m=name.split('/')
                j=MINUTES.index(int(m))
                side=votes[key][span,j]
                entry=x[i[span]+int(m)]
                mask=(side!=0)&np.isfinite(prices['entry'][span,j])&np.isfinite(prices['exit'][span])
                assert np.allclose(entry[mask],prices['entry'][span,j][mask],rtol=0,atol=1e-8)
                pnl=(np.log(end[mask])-np.log(entry[mask]))*side[mask]*1e4
                assert len(pnl)==row['n']
                if len(pnl):assert abs(pnl.mean()-row['delayed'])<1e-8
            print(group,span.sum(),'calendar markets verified')
if __name__=='__main__':check()
