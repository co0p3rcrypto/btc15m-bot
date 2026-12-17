import unittest
import matched as m

class FundingTests(unittest.TestCase):
    def setUp(self):
        self.t=m.START
        self.h={i:0 for i in range(self.t-169,self.t+169)}
        self.b={i:0 for i in self.h if i % 8 == 0}
        self.ph={i:100 for i in self.h}
        self.pb=self.ph.copy()
        self.data=self.h,self.b,self.ph,self.pb

    def test_release_and_missing(self):
        self.h[self.t-169]=.001
        self.h[self.t-1]=self.h[self.t]=1
        self.b[self.t]=5
        self.assertAlmostEqual(m.trailing(self.h,self.b,self.t),.001)
        self.assertIsNone(m.choose({"A":self.data},self.t))
        self.b[self.t-8]=.01
        self.assertEqual(m.choose({"A":self.data},self.t)[0],"A")
        del self.h[self.t-2]
        self.assertIsNone(m.choose({"A":self.data},self.t))

    def test_excludes_open_includes_next_release(self):
        self.h[self.t]=4
        self.h[self.t+168]=.001
        self.b[self.t+168]=.002
        r=m.realized(self.data,self.t,1)
        self.assertAlmostEqual(r["funding"],-.001)
        self.assertAlmostEqual(r["costs"],.0023)
        self.assertAlmostEqual(r["net"],-.0033)
        self.assertAlmostEqual(r["twice"],-.0056)

    def test_basis_sign_and_marks(self):
        self.ph[self.t+168]=90
        self.h[self.t+168]=.01
        r=m.realized(self.data,self.t,-1)
        self.assertAlmostEqual(r["funding"],-.009)
        self.assertAlmostEqual(r["basis"],-.1)
        self.assertAlmostEqual(r["costs"],(.00055*190+.0006*200)/100)

    def test_missing_future_never_reselect(self):
        self.h[self.t-2]=.05
        del self.h[self.t+1]
        out=m.replay({"A":self.data})
        self.assertFalse(out["valid"])
        self.assertNotIn("mean_bp",out)
        self.assertTrue(out["weeks"][0]["invalid"])

    def test_round_only_small_publication_lag(self):
        a=self.t*m.HOUR
        self.assertEqual(m.read_rates([[a+147,.02]],1),{self.t:.02})
        for rows in [[[a,0],[a+2,0]],[[a+60000,.05]],[[a+m.HOUR,0]]]:
            with self.assertRaises(ValueError):m.read_rates(rows,8)
if __name__=="__main__":unittest.main()
