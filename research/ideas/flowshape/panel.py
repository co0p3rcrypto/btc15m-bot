"""Assemble checked feature packets without reading World history."""
from features import OFFSETS,CUTOFF,stamp,OUT
from download import ROOT,days,archive
import numpy as np
import json,hashlib
from pathlib import Path
START=1781512200
END=1797237000
def build():
    times=(np.arange(START,END,900)[:,None]+OFFSETS).ravel()
    allrows=np.full((len(times),15),np.nan)
    audit={}
    for name,cols in [('depth',slice(0,3)),('spot',slice(3,9)),('um',slice(9,15))]:
        entries=audit[name]={'dates':0,'incomplete':[],'sha256':{},'sourceRows':0,'issues':0}
        for date in days():
            fp=OUT/f'{name}-{date}.npz'
            if not fp.exists():
                entries['incomplete'].append(str(date))
                continue
            with np.load(fp,allow_pickle=False) as f:
                assert f['origin']==stamp(date) and np.array_equal(f['cutoff'],CUTOFF)
                src=archive(name,date)[0]
                sha=str(f['sha'])
                assert sha==Path(str(src)+'.CHECKSUM').read_text().split()[0]
                entries['sha256'][str(date)]=sha
                quality=json.loads(str(f['quality']))
                entries['sourceRows']+=quality['rows']
                entries['issues']+=quality.get('gaps',quality.get('invalid',0))
                entries['dates']+=1
                packets=stamp(date)+CUTOFF+5
                use=(packets>=START)&(packets<END)
                idx=np.searchsorted(times,packets[use])
                assert np.array_equal(times[idx],packets[use])
                allrows[idx,cols]=f['values'][use]
        entries['validCheckpoints']=int(np.isfinite(allrows[:,cols]).all(axis=1).sum())
        print(name,{k:v for k,v in entries.items() if k!='sha256'})
    if any(a['dates']<179 for a in audit.values()):raise ValueError('incomplete collection')
    data=np.column_stack([times,allrows]).astype('<f8')
    data.tofile(ROOT/'summary.f64')
    meta=dict(start=START,end=END,records=len(data),sha256=hashlib.sha256(data.tobytes()).hexdigest(),inputs=audit)
    Path(__file__).with_name('metadata.json').write_text(json.dumps(meta,indent=2)+'\n')
if __name__=='__main__':build()
