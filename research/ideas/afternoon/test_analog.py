import unittest
from datetime import date,datetime,timezone
import numpy as np
from analog import parse,scale,predict,features,max_value
class Tests(unittest.TestCase):
    def test_publication(self):
        date0=date(2026,12,3)
        t=int(datetime(2026,12,3,tzinfo=timezone.utc).timestamp())
        seq=[(t+j*3600,10.+j,None) for j in range(13)]
        f=lambda rows:features(rows,date0,dict(tz='UTC',unit='C'),13,20)
        self.assertEqual(f(seq),f(seq+[(t+13*3600-1200,43,None),(t+16*3600,47,48)]))
        self.assertEqual(f(seq)['peak'],22)
        self.assertIsNone(f(seq[:9]))
    def test_temperatures(self):
        line='KXYZ 022052Z 28004KT M01/M04 A3012 RMK T10071035 10014'
        self.assertEqual(parse(line,'F'),(-.7,1.4))
        self.assertEqual(parse(line,'C'),(-1.,1.4))
        self.assertIsNone(parse(line.replace('022052Z','022052Z COR'),'F'))
        self.assertIsNone(parse('KXYZ 011252Z 18003KT 08/05 A3031','F'))
        self.assertEqual(scale(-.5,'C'),0)
        self.assertEqual(scale(20.,'F'),68)
    def test_max6(self):
        self.assertEqual(max_value([(21599,4.,9.),(21600,5.,7.)],0),(7.,21600))
    def test_neighbors(self):
        x=np.arange(145).reshape(-1,1);y=np.arange(145)
        test=dict(x=[0.])
        self.assertIsNone(predict(test,x[:119],y[:119]))
        self.assertEqual(predict(test,x,y)['increase'],list(range(40)))
if __name__=='__main__':unittest.main()
