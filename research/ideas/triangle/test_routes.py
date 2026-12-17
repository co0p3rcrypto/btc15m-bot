from unittest import TestCase, main
import numpy as np
from bars import MINUTES,features,SYMBOLS
from routes import signals
from score import summary,sign_test,pick,replicated,WEEK

def packet():
    # 1x4, all symbols with ample quoted volume.
    a={key:np.tile([1.,1e6,0.,3.],(1,len(MINUTES),1)) for key in SYMBOLS}
    for key in ['BTCUSDT','BTCUSDC','BTCEUR']:a[key][...,0]=50000
    a['ETHUSDT'][...,0]=2000;a['ETHBTC'][...,0]=.04
    return a

class Cases(TestCase):
    def test_features(self):
        a=np.tile([100.,200.,150.,20.],(15,1))
        f=features(a,np.array([0]))
        self.assertEqual(f[0,0,2],.5)
        a[3:]=np.nan
        w=features(a,np.array([0]))
        np.testing.assert_equal(w[0,0],f[0,0])
        self.assertTrue(np.isnan(w[0,1:]).all())
        a[2,3]=0;self.assertTrue(np.isnan(features(a,np.array([0]))[0,0,0]))
    def test_signs(self):
        a=packet()
        for sym,v in [('BTCUSDT',-.27),('BTCUSDC',.42),('BTCEUR',.38),('ETHBTC',-.66),('SOLBTC',-.5)]:a[sym][...,2]=v
        r=signals(a)
        for k in ['usdc','euro','rotation','consensus']:self.assertTrue((r[k]==1).all())
        self.assertTrue((r['conversion']==0).all())
        a['USDCUSDT'][...,0]=np.nan
        self.assertTrue((signals(a)['usdc']==0).all())
        a['ETHUSDT'][...,2]=.50
        self.assertTrue((signals(a)['rotation']==0).all())
        a['BTCUSDT'][...,3]=2
        self.assertFalse(any(v.any() for v in signals(a).values()))
    def test_triangle(self):
        a=packet()
        a['BTCUSDC'][...,0]=49980;a['BTCEUR'][...,0]=49975;a['ETHUSDT'][...,0]=1998
        self.assertTrue((signals(a)['conversion']==-1).all())
        a['ETHUSDT'][...,0]=2001
        self.assertFalse(signals(a)['conversion'].any())
    def test_week(self):
        ts=np.arange(5)*WEEK;ones=np.ones(5)
        v=summary(ts,ones,ones,ones,np.array([1.,2.,.9,3.,4.]),0,4*WEEK)
        self.assertEqual(v['n'],4)
        self.assertLess(v['ex2'],0.)
        self.assertEqual(v['correct'],2)
        self.assertEqual(v['ties'],1)
        with self.assertRaises(AssertionError):summary(ts,ones,ones,ones,ones,0,4*WEEK-1)
    def test_family(self):
        v=np.array([[1,2,3,0,-1,2],[-1,-2,-3,0,1,-2],[0,0,0,0,0,0]])
        t,p,q=sign_test(v,n=299)
        self.assertTrue((q>=p).all());self.assertEqual(q[1],1)
        self.assertEqual(t[2],0)
        a={'n':301,'t':4,'p':.02,'adjusted':.11,'ex2':1,'immediate':1}
        self.assertIsNone(pick({'x':a}))
        self.assertEqual(pick({'x':a,'y':dict(a,adjusted=.09)}),'y')
        self.assertTrue(replicated(a));self.assertFalse(replicated(dict(a,n=119)))
if __name__=='__main__':main()
