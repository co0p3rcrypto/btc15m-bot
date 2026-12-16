import unittest
import numpy as np
from positioning import trailing, pressure, peers


class PositionTests(unittest.TestCase):
    def test_embargo_and_gap(self):
        values = np.arange(20, dtype=float)
        values[5] = np.nan
        out = trailing(values, np.array([9, 12]), [0, 1], gap=3, length=4, minimum=4)
        self.assertTrue(np.isnan(out[:, 0]).all())
        np.testing.assert_array_equal(out[:, 1], [6, 9])
        out = trailing(values, np.array([9]), [.5], gap=3, length=4, minimum=3)
        self.assertEqual(out[0, 0], 4)

    def test_pressure_cannot_see_next_point(self):
        metrics = np.exp(np.random.default_rng(42).normal(size=(2100, 3)) * .01)
        metrics[2050] = metrics[2047] * [2, 3, .4]
        now = np.array([2050])
        result = pressure(metrics, now)
        self.assertEqual([x[0] for x in result], [False, True, 1])
        metrics[2051:] *= .001
        np.testing.assert_array_equal(result, pressure(metrics, now))
        metrics[2050] = np.nan
        self.assertFalse(np.any(pressure(metrics, now)))

    def test_peer_rms_is_past_only(self):
        r = np.ones((400, 7))
        r[300, 0] = .25
        r[300, 1] = -1
        self.assertEqual(peers(r, np.array([300]))[0], 1)
        r[300, 2] = -1
        self.assertEqual(peers(r, np.array([300]))[0], 0)
        r[300, :] = [-1, -2, -2, -2, -2, -2, np.nan]
        self.assertEqual(peers(r, np.array([300]))[0], 0)
