import unittest
from failure_audit import audit

class ItemReview(unittest.TestCase):
    def test_swapped_items_are_not_a_tie(self):
        r=audit([dict(id="one", criteria=['a','b','c','d','e'],
           reference="10011",draft="10011",model="01011",shown="01001",shared="01000")])
        self.assertEqual(r['counts'],dict(items=5,damaged=2,repaired=1,below_reference=2,
                above_reference=1,pending=3,export_differences=1))
        self.assertEqual([v['item']for v in r['findings']],[1,4,5])
        self.assertIn('模型回复满足，核查解析和页面',r['findings'][1]['signals'])
    def test_no_claim_without_intermediate(self):
        p=dict(id='item',criteria=['a','b','c'],reference='11?',draft='101',shown='001',review={'2':'a'})
        r=audit([p])
        self.assertEqual(r['counts']['pending'],2)
        self.assertIn('首稿至展示退步，需先核原始回复',r['findings'][0]['signals'])
        with self.assertRaises(ValueError):audit([p,p])
        with self.assertRaises(ValueError):audit([dict(p,model='1?')])
        with self.assertRaises(ValueError):audit([dict(p,draft='1-0')])
    def test_no_loss(self):
        r=audit([dict(id='case',criteria=['a','b'],reference='11',draft='11',shown='11')])
        self.assertEqual(r['findings'],[])

if __name__=='__main__':unittest.main()

