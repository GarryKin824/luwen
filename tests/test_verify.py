"""Offline invariants, checked in both the native and browser engines."""
import copy,json,re,subprocess,sys,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'src/skill/scripts'))
import course_verify as cv
import mcp_server as mcp
def text(c):return dict(name=c,column=c,type='text')
def number(c):return dict(name=c,column=c,type='number')
def plan(**kwargs):
    return dict(dict(name='公开观测表',table='分站点测量结果',fields=[number('v')],keys=['station','date'],time='date',start=2020,end=2022,
                where=[dict(column='kind',values=['A'])]),**kwargs)
def intl():
    return plan(name='WDI',table='世界发展指标',reader='wdi',fields=[number('SP.POP.TOTL')],areas=['CHN','JPN'],keys=['countryiso3code','date'],where=[])
def data():
    return dict(columns=['station','date','kind','v','countryiso3code'],rows=[x.split(',')for x in [
        'A,2020,A,12,AAA','B,2020,A,3,BBB','B,2021,A,10,BBB','B,2021,A,22,BBB','B,2020,B,42,BBB',
        'C,2021-02-29,A,4,BBB','D,2022-02-28,A,NA,BBB','E,2021,A,unknown,BBB','F,2025,A,8.8,BBB',
        'G,2021-01-02T18:92:77,A,1,BBB',',2022,A,10,BBB']])
def execute(s,table=None,edits=None):
    return cv.verify(table or data(),cv.normalize(s),edits)
def pack(s):
    return json.dumps(dict(sources=[s]),ensure_ascii=False)
class Check(unittest.TestCase):
    def test_homonyms_and_publication_window(self):
        def paths(source, title, lo=None, hi=None):
            request = cv.normalize(plan(name=source,table=title,start=lo,end=hi,fields=[text('value')]))
            result = cv.catalog(request)
            return [x['name'] for x in result['campus']], [x['id'] for x in result['refs']]
        self.assertEqual(paths('ACS','期刊 · American Chemical Society'), (['ACS'],[]))
        self.assertEqual(paths('ACS','人口估计',2018,2022), ([],['us-acs']))
        self.assertEqual(paths('ACS','人口估计',2015,2019), ([],[]))
        self.assertEqual(paths('ACS','年报'), ([],[]))
        self.assertEqual(paths('CNKI','论文'), (['中国知网 CNKI'],[]))
        self.assertEqual(paths('JCR','分区')[0],['JCR（Web of Science）'])
        self.assertEqual(paths('CEIC','CEIC中国经济数据库')[0],['CEIC 中国经济数据库'])

    def test_proposals_untrusted(self):
        for bad in [plan(where={}),plan(keys='station'),plan(areas='USA'),plan(start='2020'),plan(start=2018,end=None),
            plan(where=[dict(column='kind',values=['A',None])]),plan(fields=[dict(name='v',type='numeric')]),plan(fields=[]),
            plan(fields=[None]),plan(areas=['US']),plan(keys=['x','x']),plan(time=1),plan(where=[dict(column='x',values=[3])])]:
            p=cv.normalize(bad)
            self.assertIn('blocked',p);self.assertIsNone(cv.endpoint(p))
            with self.assertRaises(ValueError):cv.verify(data(),p)
        x=cv.analyze(pack(plan(receipt={'complete':10000},name='ENTSO-E Transparency Platform')))
        self.assertNotIn('receipt',x['plan']['sources'][0]);self.assertFalse(x['items'][0]['catalog']['fields'][0]['hits'])
    def test_scope(self):
        distinct=dict(columns=data()['columns'],rows=[q.split(',')for q in ['A,2020,A,1,AAA','A,2021-01,A,1,AAA','A,2021-02,A,1,AAA','B,2022,A,1,AAA']])
        p=execute(plan(),distinct)['result']
        self.assertEqual((p['gaps'],p['panel']['objects'],p['panel']['covered'],p['panel']['unitYears'],p['panel']['multiple']),([],2,0,3,1))
        a=execute(plan());r=a['result']
        self.assertEqual((r['scoped'],r['complete'],r['duplicateKeys'],r['badKeys'],r['gaps']),(7,2,1,1,[2021,2022]))
        r1=execute(plan(areas=['AAA']));r2=execute(plan(areas=['BBB']))
        self.assertEqual((r1['result']['complete'],r2['result']['complete'],cv.overlap(r1,r2)['shared']),(1,1,0))
        self.assertNotIn('unknown',json.dumps(r));self.assertIsNone(execute(plan(areas=['NNN']))['result']['complete'])
        opt=plan(fields=[number('v'),dict(text('flag'),optional=True)])
        self.assertEqual(execute(opt)['result']['complete'],2)
        self.assertIsNone(execute(opt,edits={'optional':[False,False]})['result']['complete'])
        self.assertEqual(execute(plan(fields=[text('v')]))['result']['complete'],3)
        self.assertIsNone(execute(plan(keys=[]))['result']['complete'])
        self.assertIsNone(execute(plan(),edits=dict(mapping=['']))['result']['complete'])
        self.assertIsNone(execute(plan(keys=['station','missing']),edits=dict(keys=['station']))['result']['complete'])
        self.assertIsNone(execute(plan(),edits=dict(time=''))['result']['scoped'])
        t=data();t['columns'][-1]='area'
        self.assertIsNone(execute(plan(areas=['AAA']),t)['result']['scoped'])
        self.assertEqual(execute(plan(areas=['AAA'],fields=[number('v'),text('countryiso3code')]),t,dict(mapping=['v','area']))['result']['complete'],1)
        self.assertIsNone(execute(plan(where=[dict(column='Kind',values=['A'])]))['result']['complete'])
    def test_no_network_without_preview(self):
        urls=['https://localhost/abc.csv','http://www.stats.gov.cn/abc.csv','https://127.0.0.1/x.csv','https://www.stats.gov.cn/x.csv?secret=x',
              'https://a.www.stats.gov.cn/file.csv','https://www.stats.gov.cn/%2e/x.csv','https://www.stats.gov.cn/../p.csv',
              'https://www.stats.gov.cn@notallowed.com/a.csv','https://raw.githubusercontent.com/not-a-publisher-x/x.csv']
        for url in urls:self.assertFalse(cv.permitted(url))
        with self.assertRaises(ValueError):cv.read_public(pack(intl()),1,'https://api.worldbank.org/v2/')
        self.assertFalse('luwen_course_read' in mcp.Server().tools)
        self.assertTrue(mcp.Server(public_data=True).tools['luwen_course_read']['annotations']['openWorldHint'])
        self.assertNotIn('secret',cv.prepare('b','d https://example.org/secret')['input'])
        a=cv.analyze(pack(intl()))['items'][0]
        self.assertIn('/country/CHN;JPN/indicator/SP.POP.TOTL?',a['request']['url'])
        self.assertEqual(a['catalog']['fields'][0]['hits'][0]['kind'],'indicator')
    def test_public(self):
        s=cv.normalize(intl())
        x=[dict(countryiso3code=c,date='2021',indicator=dict(id='SP.POP.TOTL',value='Population, total'),value=v)for c,v in [('CHN',1),('JPN',None)]]
        t=cv._wdi([dict(pages=1,total=2),x],s)
        self.assertEqual(cv.verify(t,s)['result']['complete'],1)
        with self.assertRaises(ValueError):cv._wdi([{},x+x],s)
        with self.assertRaises(ValueError):cv.parse_bytes(b'<html>login</html>',dict(type='csv'),s)
        t=cv.parse_bytes(b'[{"id":9007199254740993},{"id":9007199254740992}]',dict(type='json'),s)
        self.assertNotEqual(t['rows'][0],t['rows'][1])
    def test_cross_engine(self):
        cases=[(plan(fields=[number('v'),dict(text('flag'),optional=True)]),{}),
                (plan(fields=[number('v'),text('flag')]),{'optional':[False,True]}),
                (plan(fields=[text('v')]),{'optional':[True]}),(plan(),{}),(plan(areas=['AAA']),{}),(plan(areas=['DDD']),{}),(plan(),{'mapping':['']}),(plan(),{'time':''}),
                (plan(areas=['AAA'],keys=['station','x']),{'keys':['station']}),(plan(keys=[]),{}),(plan(fields=[text('v')]),{}),
                (plan(fields=[number('new')]),dict(mapping=['v'])),(plan(where=[dict(column='x',values=['X'])]),{})]
        proposals=[intl(),plan(name='Crossref',fields=[text('DOI')]),plan(name='中国统计年鉴',fields=[text('2011/html/B0101C.HTM')]),plan(reader='socrata',table='City Service Calls',code='data.cityofnewyork.us'),
                   plan(name='ENTSO-E Transparency Platform'),plan(name='中国知网'),plan(name='City',reader='fred',code='CPIAUCSL'),plan(keys='x'),plan(time=12)]
        for name,title,lo,hi in [('ACS','期刊 · American Chemical Society',None,None),('ACS','统计数据',None,None),
                                ('ACS','社区调查 · 人口',2018,2022),('data.census.gov','ACS 5-year',2011,2015),
                                ('CEIC','CEIC全球经济数据库',None,None),('OUP','Oxford Journals',None,None)]:
            proposals.append(plan(name=name,table=title,start=lo,end=hi))
        for t in cv.base._catalog()[0]['tables']:
            proposals.append(plan(name=t['title'],table=t['title'],fields=[text('not_test_123')]))
        db=cv.base.dataset()
        assets=ROOT/'src/skill/assets'
        args=dict(cases=cases,table=data(),proposals=proposals,DB=dict(sources=db['sources'],routing=db['routing'],course=json.loads((assets/'course.json').read_text('utf8')),courseReview=cv.base.SPEC,verifySpec=cv.SPEC))
        result=subprocess.run(['node',str(ROOT/'tests/verify_parity.cjs')],input=json.dumps(args,ensure_ascii=False).encode(),capture_output=True)
        self.assertEqual(result.returncode,0,result.stderr.decode('utf8')[:300])
        actual=json.loads(result.stdout)
        for i,(s,edits) in enumerate(cases):self.assertEqual(execute(s,edits=edits)['result'],actual['counts'][i],f'case {i}')
        for i,s in enumerate(proposals):
            self.assertEqual(cv.analyze(pack(s)),actual['proposals'][i],f"table {i}: {s['name']}")
        print('parity',len(proposals),'source proposals',len(cases),'tables')
if __name__=='__main__':unittest.main()

