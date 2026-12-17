"""Run with python3 -B -m unittest discover -s research/gates."""
import unittest
from types import SimpleNamespace
import pandas as pd
import numpy as np
from engine import run, funding_at_open, checked_signals, max_dd, HOUR
from gates import verdict
from run_idea import bars_per_year

def df(prices, rates=None):
    return pd.DataFrame({'open':prices,'close':prices,'funding':([0.]*len(prices) if rates is None else rates)})

class EngineTests(unittest.TestCase):
    def test_actual_event_lag(self):
        rates=funding_at_open(np.arange(16)*HOUR,[(4,.01),(8*HOUR+42,.02)])
        self.assertEqual(np.flatnonzero(rates).tolist(),[0,8])
        self.assertEqual(rates[7],0)
        with self.assertRaises(ValueError):funding_at_open(np.arange(16)*HOUR,[(0,.01)])
        with self.assertRaises(ValueError):funding_at_open(np.arange(8)*HOUR,[(0,.01),(41,.02)])

    def test_only_carried_side_paid(self):
        frame=df([100.]*5,[.4,.2,.05,.02,.04])
        net,price,fund,trades=run(frame,[1,-1,0,0,0],.001)
        np.testing.assert_allclose(fund,[0,0,-.05,.02,0])
        np.testing.assert_allclose([p for _,p in trades],[-.052,.018])
        self.assertAlmostEqual(net.sum(),-.034)

    def test_last_bar_and_gap(self):
        frame=df([100.,110.,121.])
        frame.loc[2,"close"]=99.
        net,price,fund,trades=run(frame,[1,-1,0],.01)
        # Buy at 110, sell at 121. Short at 121, cover at 99.
        self.assertAlmostEqual(trades[0][1],.10-.021)
        self.assertAlmostEqual(trades[1][1],22/121-.01*(1+99/121))
        self.assertAlmostEqual(sum(x[1] for x in trades),net.sum())

    def test_no_inherited_profit(self):
        frame=df([100.,100.,400.,500.],[0,0,.4,0])
        net,_,fund,trades=run(frame,[1,1,1,1],.001,2,4)
        self.assertAlmostEqual(net.sum(),.25-.00225)
        self.assertEqual(fund.sum(),0)
        self.assertEqual(len(trades),1)
        self.assertAlmostEqual(run(frame,[1,1,1,1],.001,0,2)[0].sum(),-.002)

    def test_no_infinite_or_modified_history(self):
        frame=df([1.,2.,1.,2.,1.])
        s=SimpleNamespace(signals=lambda d,p:(d.close.shift(-1)>d.close).astype(int))
        with self.assertRaisesRegex(ValueError,'Future-data'):checked_signals(s,frame,{},[1,2])
        with self.assertRaises(ValueError):run(frame,[0,0,np.nan,0,0],.01)
        with self.assertRaises(ValueError):run(frame,[0,0,2,0,0],.01)

    def test_daily_drawdown_and_index_units(self):
        self.assertAlmostEqual(max_dd([-.1,.03,-.1]),.17)
        for u in ['ms','us','ns']:
            ix=pd.date_range('2023-01-01',periods=100,freq='h').as_unit(u)
            self.assertEqual(bars_per_year(ix),8760)

    def test_thresholds_are_unrounded(self):
        x=dict(trades=210,oos_sharpe=1,oos_pf=1.01,oos_trades=20,pf_2x_cost=1.001,
               wf_pos=.6,wf_eff=.51,boot_pos=.8999,mc_dd95=.2,plateau=.49999,
               profit_from_price=.5999,dsr=.9499)
        rows,label=verdict(x)
        self.assertEqual(label,'REJECT')
        self.assertEqual([r['status'] for r in rows][2:],['PASS','PASS','WARN','PASS','FAIL','FAIL','WARN'])

    def test_causal_positive_control(self):
        prices=np.arange(100.,150.)
        frame=df(prices)
        s=SimpleNamespace(signals=lambda d,p:(d.close.diff()>0).astype(int))
        sig=checked_signals(s,frame,{},[3,8,11,25])
        self.assertGreater(run(frame,sig,.001)[0].sum(),0)

if __name__=='__main__':unittest.main()
