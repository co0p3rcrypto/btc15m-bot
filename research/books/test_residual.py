import unittest
import numpy as np
from residual import SECONDS, WEEK, empirical, predict_week, score_week

class ForecastTests(unittest.TestCase):
    def test_empirical_tail_excludes_own_label(self):
        a=np.array([-1.,0.,1.])
        np.testing.assert_allclose(empirical(a,np.zeros(3),True),[.75,.50,.50])
        self.assertAlmostEqual(empirical(a,np.array([0.]))[0],.6)

    def test_no_same_week_or_pending_labels(self):
        rng=np.random.default_rng(4523)
        n=140*5
        end=130*900
        d={'t':np.repeat(np.arange(140)*900,5),'s':np.tile(SECONDS,140),
           'y':rng.integers(0,2,n),'p':rng.uniform(.1,.9,n),
           'core':rng.normal(size=(n,5)),'futures':rng.normal(size=(n,4)),
           'z':rng.normal(size=n),'residual':rng.normal(size=n)}
        d['settle']=d['t']+960
        a=predict_week(d,end)
        unseen=d['settle']>=end
        d['y'][unseen]=1-d['y'][unseen]
        d['residual'][unseen]=99999.
        b=predict_week(d,end)
        self.assertLess(a[2],end)
        np.testing.assert_array_equal(a[1],b[1])
        self.assertEqual(a[0].sum(),50)

    def test_windows_weighted_once(self):
        t=np.array([0,0,0,0,0,900])
        y=np.ones(6)
        forecasts=np.array([[.9]]*5+[[.1]])
        self.assertAlmostEqual(score_week(t,y,forecasts)['brier'][0],.41)
