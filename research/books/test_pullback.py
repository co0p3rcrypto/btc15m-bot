"""Synthetic invariants only. Run with python3 -B -m unittest discover -s research/books."""
import unittest
import numpy as np
from pullback import signals, rollup, exit_bar, indicators, ema

class PullbackTests(unittest.TestCase):
    @staticmethod
    def position(side=1):
        return dict(entry=100.,R=2.,d=side,stop=100.-side*2.,q=1.,trimmed=False)

    def test_stop_wins_ambiguous_and_gap(self):
        self.assertEqual(exit_bar(self.position(),100.,107.,97.,102.,False),[(1.,98.)])
        self.assertEqual(exit_bar(self.position(),97.,107.,96.,98.,False),[(1.,97.)])
        self.assertEqual(exit_bar(self.position(-1),105.,106.,92.,102.,False),[(1.,105.)])

    def test_trailing_stop_only_next_bar(self):
        p=self.position()
        self.assertEqual(exit_bar(p,100.,103.,99.,100.,False),[(.5,102.)])
        p['q']=.5
        self.assertEqual(p['stop'],101.)
        self.assertEqual(exit_bar(p,100.,101.,97.,98.,False),[(.5,100.)])
        self.assertEqual(exit_bar(self.position(-1),100.,101.,95.,97.,False),[(.5,98.),(.5,96.)])

    def test_closed_bars(self):
        x=np.ones((17,8))
        x[:,0]=np.arange(17)
        x[:,3]=np.arange(17)+1
        x[4,1]=30.
        x[15:]=999.
        a=rollup(x,5)
        self.assertEqual(a.shape,(3,6))
        self.assertEqual(list(a[:,0]),[0,5,10])
        self.assertEqual(list(a[:,3]),[5,10,15])
        self.assertEqual(a[0,1],30.)
        self.assertEqual(a[-1,5],5.)

    def test_indicators(self):
        close=np.arange(1.,101.)
        bars=np.array([close,close+1,close-1,close]).T
        atr,adx,rsi=indicators(bars)
        self.assertEqual([atr[-1],adx[-1],rsi[-1]],[2.,100.,100.])
        self.assertAlmostEqual(ema(close,20)[-1],90.5)

    def test_future_bars_cannot_change_signals(self):
        rng=np.random.default_rng(42)
        n=36000
        close=np.exp(np.cumsum(rng.normal(.00004,.001,n)))*100.
        op=np.r_[close[0],close[:-1]]
        vol=rng.uniform(.5,2,n)
        a=np.array([op,np.maximum(op,close)*1.0001,np.minimum(op,close)*.9999,close,vol,vol*close,vol*.5,vol*close*.5]).T
        cutoff=30045
        x=signals(a)
        a[cutoff:,:4]*=30
        y=signals(a)
        self.assertGreater(sum(i<=cutoff for i,_,_ in x['trend']),0)
        for name in x:
            self.assertEqual([r for r in x[name] if r[0]<=cutoff],[r for r in y[name] if r[0]<=cutoff])

if __name__=='__main__': unittest.main()
