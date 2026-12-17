import unittest
import numpy as np
from features import asof,bucket,CUTOFF
class Features(unittest.TestCase):
    def test_strictly_prior(self):
        ts=np.array([50,94,110,112])
        v=np.array([[8.,2],[3.,4],[7.,8],[np.nan,1]])
        x=asof(ts,np.array([49,94,95,110,111,113,158]),v)
        np.testing.assert_allclose(x[:,0],[np.nan,8,3,3,7,np.nan,np.nan],equal_nan=True)
    def test_max_age(self):
        x=asof(np.array([0]),np.array([45,46]),np.array([[1.,1.]]))
        self.assertEqual(x[0,0],1)
        self.assertTrue(np.isnan(x[1]).all())
    def test_buckets_and_sign(self):
        a=bucket(np.array([1,1,1,15]),np.array([25000,999,1000,24999]),np.array([-1,1,-1,1]),np.array([10,1,12,1]))
        np.testing.assert_array_equal(a[1],[25000,-25000,999,999,26000,-26000])
        self.assertFalse(a[15].any())
    def test_no_cross_day_windows(self):
        self.assertTrue(min(CUTOFF)-120-45>=0)
        self.assertEqual(len(CUTOFF),384)
if __name__=='__main__':unittest.main()
