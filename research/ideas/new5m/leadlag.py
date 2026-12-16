# Compare World settlement prices (5m TWAP points) with reference 1m candles; lead-lag in minutes.
import json,math,statistics as S
D='/Users/cooperthorne/Downloads/btc15m-bot/research/data/'
CUT=1797423900  # last seen close (16 Dec 12:25 UTC); only windows closing <= CUT used here
def load(s):
  d=json.load(open(D+'stock5/%s.json'%s));v=[x for x in d.values() if x['result'] and x['t']<=CUT and x['o']>0 and x['c']>0]
  return sorted(v,key=lambda x:x['t'])
def ref(f):
  r=json.load(open(D+'new5m/'+f));return {int(x[0]):x for x in r}
def px(R,t,mode):
  # price at time t: 'close' = close of candle ending at t (start t-60); 'twap' approx = mean(o,c) of that candle
  c=R.get(t-60)
  if not c: return None
  return c[4] if mode=='close' else (c[1]+c[4])/2
def corr(a,b):
  ma,mb=S.mean(a),S.mean(b);sa=math.sqrt(sum((x-ma)**2 for x in a));sb=math.sqrt(sum((y-mb)**2 for y in b))
  return sum((x-ma)*(y-mb) for x,y in zip(a,b))/sa/sb
pairs={'WXANT5M':['hl_xyz_ANT_1m.json','hl_para_ANTH_1m.json','hl_io_ANTH_1m.json'],'WXNVDA5M':['hl_xyz_NVDA_1m.json','hl_io_NVDA_1m.json'],'WXZEC5M':['hl_ZEC_1m.json','bn_ZECUSDT_1m.json']}
out={}
for s,fs in pairs.items():
  W=load(s)
  for f in fs:
    R=ref(f);res={}
    lv=[x['c']/px(R,x['t'],'twap') for x in W if px(R,x['t'],'twap')]
    for k in range(-3,4):
      a=[];b=[];agree=0;n=0
      for x in W:
        p0=px(R,x['t']-300+60*k,'twap');p1=px(R,x['t']+60*k,'twap')
        if p0 and p1:
          a.append(math.log(x['c']/x['o']));b.append(math.log(p1/p0))
          if p1!=p0: n+=1;agree+=((p1>p0)==(x['result']=='yes'))
      res[k]=(round(corr(a,b),3),len(a),round(agree/max(n,1),3))
    print(s,f,'level ratio World/ref median %.4f p10 %.4f p90 %.4f'%(S.median(lv),sorted(lv)[len(lv)//10],sorted(lv)[9*len(lv)//10]))
    for k,v in res.items(): print('   shift %+d min: corr=%.3f n=%d dir-agree=%.3f'%(k,*v))
    out[s+'|'+f]={'level_median':S.median(lv),'shift':res}
json.dump(out,open(D+'new5m/leadlag.json','w'),indent=1)
