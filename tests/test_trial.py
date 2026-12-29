"""Offline disconnection, billing, abuse, privacy and protocol checks."""
import asyncio
import json
import os
from pathlib import Path
import secrets
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'src/service'))
from aiohttp.test_utils import TestClient, TestServer
from app import Trial, ORIGIN
from ledger import Ledger, Denied, today
from policy import PROMPTS, checked_packet, valid_answer, normalize_conversation
from gateway import consume, Failure, rejection

def hexid():
    return secrets.token_hex(16)

class TestLedger(unittest.TestCase):
    def setUp(self):
        self.folder=tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.path=Path(self.folder.name)/'quota.db'
        self.now=today(1781211000)+800
        self.db=Ledger(self.path,clock=lambda:self.now)

    def run_call(self,level='high',job='1',stage='draft',uid='visitor',ok=True,net='net'):
        call=self.db.reserve(uid,net,job,level,stage,32000)
        self.db.settle(call,ok,345)
        self.now+=8

    def test_research_is_one_charge(self):
        for s in ['draft','plan','repair','final','check','revisit','audit']:
            self.run_call(stage=s)
        self.assertEqual(self.db.status('visitor')['daily'],{'low':10,'high':2})
        with self.assertRaisesRegex(Denied,'duplicate'):
            self.run_call(stage='check')
        with self.assertRaisesRegex(Denied,'expired'):
            self.run_call(stage='source',level='low')
        with self.assertRaisesRegex(Denied,'duplicate'):
            self.run_call(stage='design')
        self.run_call(job='2',stage='design')
        self.run_call(job='2',stage='review')
        self.assertEqual(self.db.status('visitor')['daily']['high'],1)

    def test_daily_limits_restart_and_day(self):
        for level,count in [('high',3),('low',10)]:
            for i in range(count):
                self.run_call(level,hexid())
            self.db=Ledger(self.path,clock=lambda:self.now)
            self.assertEqual(self.db.status('visitor')['daily'][level],0)
            with self.assertRaisesRegex(Denied,'daily'):
                self.run_call(level,hexid())
        for i in range(14):
            self.run_call('off',hexid())
        expected=today(self.now)+86400
        self.assertEqual(self.db.status('visitor')['dayReset'],expected)
        self.now=expected
        self.assertEqual(self.db.status('visitor')['daily'],{'low':10,'high':3})

    def test_no_billing_failed_first_and_out_of_order(self):
        self.run_call(ok=False)
        self.assertEqual(self.db.status('visitor')['daily']['high'],3)
        self.run_call()
        with self.assertRaisesRegex(Denied,'expired'):
            self.run_call(stage='review',job='BAD')
        self.assertEqual(self.db.status('visitor')['daily']['high'],2)

    def test_atomic_reservation(self):
        def attempt(i):
            try:
                return self.db.reserve('u','net',str(i),'high','draft',100)
            except Denied as exc:
                self.assertEqual(exc.code,'busy')
                return None
        with ThreadPoolExecutor(max_workers=10) as pool:
            found=list(filter(bool,pool.map(attempt,range(10))))
        self.assertEqual(len(found),1)
        self.assertEqual(self.db.status('u')['daily']['high'],2)
        self.now+=361
        self.assertEqual(self.db.status('u')['daily']['high'],3)

    def test_network_and_global_capacity(self):
        for i in range(6):
            self.db.reserve(str(i),str(i//3),str(i),'off','draft',100)
            if i==2:
                with self.assertRaisesRegex(Denied,'busy'):
                    self.db.reserve('new','0','7','off','draft',100)
        with self.assertRaisesRegex(Denied,'busy'):
            self.db.reserve('v','2','8','off','draft',100)

    def test_network_rotation_limit(self):
        for i in range(15):
            self.run_call('off',hexid(),uid=str(i))
        with self.assertRaisesRegex(Denied,'rapid'):
            self.run_call('off',hexid(),uid='new')
        self.run_call('off',hexid(),uid='new',net='other')

    def test_short_request_fits_while_longer_modes_need_to_wait(self):
        self.db=Ledger(self.path,((18000,50000),(7*86400,120000)),lambda:self.now)
        call=self.db.reserve('u','n','j','off','draft',37000)
        self.db.settle(call,True,36000)
        status=self.db.status('other')
        self.assertEqual(status['state'],'ready')
        self.assertTrue(status['tight'])
        self.assertEqual(status['levelRetry'],dict(low=self.now+18000,high=self.now+18000))
        self.assertEqual(status['daily'],dict(low=10,high=3))
        self.now+=18000
        self.assertEqual(self.db.status('other')['levelRetry'],{})

    def test_global_reserve_and_window(self):
        self.db=Ledger(self.path,((18000,50000),(7*86400,75000)),lambda:self.now)
        c=self.db.reserve('u','n','j','high','draft',46000)
        with self.assertRaisesRegex(Denied,'budget'):
            self.db.reserve('other','m','k','high','draft',8000)
        self.db.settle(c,False,None)
        self.assertEqual(self.db.status('u')['retryAt'],self.now+18000)
        self.now+=18000
        self.assertEqual(self.db.status('u')['state'],'ready')
        with self.assertRaisesRegex(Denied,'budget'):
            self.db.reserve('other','m','k','high','draft',30000)
        self.now+=7*86400
        self.assertEqual(self.db.status('u')['windows'][1]['remaining'],100)

    def test_provider_unknown_reset_never_shows_local_time_as_reset(self):
        c=self.db.reserve('u','n','1','off','draft',3800)
        self.db.settle(c,False,0,('exhausted',self.now+300,0))
        self.assertEqual(self.db.status('person')['state'],'exhausted')
        self.assertEqual(self.db.status('person')['retryAt'],0)
        with self.assertRaisesRegex(Denied,'exhausted'):
            self.run_call()
        self.now+=301
        self.assertEqual(self.db.status('u')['state'],'ready')

class TestAPI(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.folder=tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.path=Path(self.folder.name)/'trial.db'
        self.calls=[]
        self.secret=hexid()
        self.task='清点校园公共交通论文的公开资料。'
        self.say='输入和研究正文不会存入计数数据库。'
        self.stall=asyncio.Event()
        self.error=None
        async def provider(session,key,packet,stage,phase):
            self.calls.append((packet,stage))
            if self.error:
                raise self.error
            return self.say,100
        self.s=Trial(Ledger(self.path), self.secret, hexid(),provider=provider)
        self.client=TestClient(TestServer(self.s.application()))
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)
        self.headers={'Origin':ORIGIN}
        self.uid=hexid()
        self.auth=(await self.request('/trial/status',{'client':self.uid}))[1]['session']
        self.base={'client':self.uid,'session':self.auth,'job':hexid(),'level':'high','stage':'draft',
                   'input':self.task+'\n'+PROMPTS['prepare']}

    async def request(self,path,data,**opts):
        r=await self.client.post(path,json=data,headers=opts.pop('headers',self.headers),**opts)
        txt=await r.text()
        self.assertNotIn(self.secret,txt)
        self.assertNotIn(self.s.salt.decode(),txt)
        return r.status, [json.loads(s)for s in txt.splitlines()][-1] if txt else {}

    async def test_quota_and_privacy(self):
        code,body=await self.request('/trial/run',self.base)
        self.assertEqual(code,200)
        self.assertEqual(body['status']['daily']['high'],2)
        self.assertEqual(len(self.calls),1)
        self.assertGreater(self.calls[0][0]['max_tokens'],3072)
        for string in [self.task,self.say,self.secret,self.uid,self.auth,'127.0.0.1']:
            self.assertNotIn(string.encode(),self.path.read_bytes())
        code,err=await self.request('/trial/run',self.base)
        self.assertEqual(err['error'],'duplicate')
        self.assertEqual(len(self.calls),1)

    async def test_closed_transport(self):
        for extra in [{'level':'max'},{'level':[]},{'input':'wrong'},{'stage':'raw'},{'stage':'__proto__'},
                      {'input':self.base['input']+' sk-'+hexid()},{'model':'other'},{'max_tokens':100000},
                      {'tools':[]},{'url':'https://example.org'},{'system':'test'},{'session':'bad'},
                      {'client':hexid()},{'job':'zz'},{'input':'龙'*110000}]:
            code,_=await self.request('/trial/run',{**self.base,**extra})
            self.assertTrue(400<=code<500,extra.keys())
        for h in [{},{'Origin':'null'},{'Origin':ORIGIN+'.example.org'}]:
            self.assertEqual((await self.request('/trial/run',self.base,headers=h))[0],403)
        self.assertEqual((await self.request('/trial/run?extra=1',self.base))[0],403)
        self.assertFalse(self.calls)

    async def test_no_model_key(self):
        self.s.key=''
        self.assertEqual((await self.request('/trial/run',self.base))[0],503)
        self.assertFalse(self.calls)

    async def test_server_stats_not_model_disclosure(self):
        self.say=self.secret
        _,done=await self.request('/trial/run',self.base)
        self.assertEqual(done['status']['daily']['high'],3)
        self.error=Failure('upstream',None)
        _,done=await self.request('/trial/run',self.base)
        self.assertEqual(done['status']['daily']['high'],3)

    async def test_thinking_is_separate_from_user_output(self):
        class Repl:
            @property
            def content(inner):
                async def generate():
                    for msg in [{'choices':[{'delta':{'reasoning_content':'private'}}]},
                                {'choices':[{'delta':{'content':'answer'},'finish_reason':'stop'}]},
                                {'usage':{'total_tokens':2,'completion_tokens':1},'choices':[]}]:
                        yield b'data: '+json.dumps(msg).encode()
                    yield b'data: [DONE]'
                return generate()
        self.assertEqual(await consume(Repl(),'draft',300,['none']),('answer',2))

    async def test_empty_clipped_and_cut_streams(self):
        for finish,out,expect in [('stop','','empty'),('length','half','length'),('max_tokens','','length'),(None,'test','incomplete')]:
            async def gen():
                yield b'data: '+json.dumps({'choices':[{'delta':{'content':out},'finish_reason':finish}]}).encode()
                yield b'data: [DONE]'
            with self.assertRaisesRegex(Failure,expect):
                await consume(type('Reply',(),{'content':gen()})(),'draft',32000,['none'])

    def test_discussion_without_forcing_a_second_plan(self):
        follow={'task':'讨论','input':'两列可以共用刻度吗？','previous':{'question':'比较变化'},
                'history':[],'format':{'mode':'answer'}}
        body={**self.base,'stage':'design','input':json.dumps(follow)}
        packet,_=checked_packet(body)
        plain='单位不同，应分别标度。'
        self.assertTrue(valid_answer('design',normalize_conversation(packet,'design',plain)))
        self.assertEqual(json.loads(normalize_conversation(packet,'design',plain))['answer'],plain)
        self.assertFalse(valid_answer('design',plain))
        self.assertFalse(valid_answer('design',normalize_conversation(packet,'design','{"answer":')))
        self.assertFalse(valid_answer('design','{"variables":[{"name":"x"}]}'))
        with self.assertRaisesRegex(Denied,'invalid'):
            checked_packet({**body,'input':json.dumps({**follow,'previous':None})})

    async def test_429_is_not_automatically_exhaustion(self):
        for text,code in [(b'concurrency limit','busy'),(b'insufficient_quota','exhausted')]:
            class Body:
                async def read(self,n):return text
            resp=type('Resp',(),dict(status=429,content=Body(),headers={'Retry-After':'60'}))
            with self.assertRaisesRegex(Failure,code) as ctx:
                await rejection(resp)
            self.assertGreater(ctx.exception.pause[2],0)


if __name__=='__main__':
    unittest.main()
