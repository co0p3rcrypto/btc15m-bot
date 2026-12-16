"""Public Dukascopy USA500.IDX/USD ticks -> 1-minute last prices (ESFADE.md Test 1). Read-only, polite, resumable.
python3 research/ideas/extdata/fetch_duka.py"""
import lzma, struct, json, os, time, urllib.request, datetime as dt
OUT='research/data/duka'; os.makedirs(OUT+'/h', exist_ok=True)
start=dt.datetime(2026,6,15,tzinfo=dt.timezone.utc); end=dt.datetime(2026,11,18,tzinfo=dt.timezone.utc)
def get(url):
    for i in range(40):
        try:
            req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0'})
            with urllib.request.urlopen(req,timeout=30) as r: return r.read()
        except urllib.error.HTTPError as e:
            if e.code==404: return b''
            time.sleep(min(300,15*2**min(i,5)))
        except Exception: time.sleep(min(300,15*2**min(i,5)))
    raise RuntimeError(url)
h=start; n=0
while h<end:
    f=f"{OUT}/h/{int(h.timestamp())}.json"
    if not os.path.exists(f):
        if h.weekday()==5 or (h.weekday()==6 and h.hour<21): json.dump({},open(f,'w'))  # market closed Sat / Sun before reopen
        else:
            b=get(f"https://datafeed.dukascopy.com/datafeed/USA500IDXUSD/{h.year}/{h.month-1:02d}/{h.day:02d}/{h.hour:02d}h_ticks.bi5")
            m={}
            if b:
                raw=lzma.decompress(b)
                for i in range(len(raw)//20):
                    ms,ask,bid,_,_=struct.unpack('>IIIff',raw[i*20:i*20+20])
                    minute=int(h.timestamp())+ms//1000//60*60
                    m[minute]=(ask+bid)/2000.0
            json.dump(m,open(f,'w')); time.sleep(0.6); n+=1
            if n%100==0: print(n,h.isoformat(),flush=True)
    h+=dt.timedelta(hours=1)
allm={}
for fn in os.listdir(OUT+'/h'): allm.update(json.load(open(f"{OUT}/h/{fn}")))
json.dump(allm,open(OUT+'/usa500-1m.json','w')); print('done minutes',len(allm))
