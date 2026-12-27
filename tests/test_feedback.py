"""Use a temporary database, ephemeral owner and stub provider. No outbound requests."""
import base64
from concurrent.futures import ThreadPoolExecutor
import json
import io
from PIL import Image
from unittest.mock import patch
from pathlib import Path
import secrets
import sqlite3
import sys
import tempfile
import time
import unittest
from aiohttp.test_utils import TestClient, TestServer
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, utils
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'src/service'))
from app import Trial, ORIGIN
from feedback import Inbox
from ledger import Ledger, Denied, today, DAY

def uid():
    return secrets.token_hex(16)

def comment(msg=''):
    return dict(id=uid(),text=msg,tags=[],rating='good',area='course',source='')

def signed(key, op, **kw):
    raw=json.dumps(dict(nonce=uid(),at=int(time.time()),op=op,**kw))
    signature=key.sign(b'luwen/owner/v1\n'+raw.encode(),ec.ECDSA(hashes.SHA256()))
    sig=b''.join(n.to_bytes(32,'big') for n in utils.decode_dss_signature(signature))
    return dict(body=raw,signature=base64.b64encode(sig).decode())

class CreditTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path=Path(tmp.name)/'usage.sqlite3'
        self.now=today(int(time.time()))+120
        self.db=Ledger(self.path,clock=lambda:self.now)
        self.owner=ec.generate_private_key(ec.SECP256R1())
        self.salt=secrets.token_bytes(32)
        self.box=Inbox(self.db,self.salt,self.owner.public_key())

    def post(self,who='a'):
        return self.box.submit(who,'campus',comment())

    def admin(self,op,**kw):
        return self.box.manage(signed(self.owner,op,**kw))

    def bonus(self,who='a'):
        return self.db.status(who)['bonus']

    def use(self,who='a',kind='high',ok=True,job=None,stage='draft'):
        self.db.settle(self.db.reserve(who,'campus',job or uid(),kind,stage,2100),ok,500)

    def test_idempotent_low_threshold_midnight_and_rolling_expiry(self):
        start=self.now
        item=comment()
        for _ in range(3):self.box.submit('a','campus',item)
        self.assertEqual(self.bonus()['remaining'],1)
        self.now+=30
        self.post()
        self.post()
        self.assertFalse(self.post()['rewarded'])
        self.assertEqual(self.admin('list')['total'],4)
        self.assertEqual(self.bonus()['remaining'],3)
        self.now=today(start)+DAY
        self.assertEqual(self.bonus()['earned'],0)
        self.post()
        self.assertEqual(self.bonus()['remaining'],4)
        self.now=start+7*DAY-1
        self.assertEqual(self.bonus()['remaining'],4)
        self.now+=1
        self.assertEqual(self.bonus()['remaining'],3)
        self.now+=30
        self.assertEqual(self.bonus()['remaining'],1)

    def test_parallel_submissions(self):
        with ThreadPoolExecutor(max_workers=8) as pool:
            results=list(pool.map(lambda _:self.post(),range(12)))
        self.assertEqual(sum(x['rewarded'] for x in results),3)
        self.assertEqual(self.admin('list')['total'],12)

    def test_usage_hold_failure_and_continuation(self):
        for _ in range(2):self.post()
        for _ in range(3):self.use()
        self.assertEqual(self.bonus()['remaining'],2)
        self.use(ok=False)
        self.assertEqual(self.bonus()['remaining'],2)
        job=uid()
        call=self.db.reserve('a','campus',job,'high','draft',1000)
        self.assertEqual(self.bonus()['remaining'],1)
        self.db.settle(call,True,200)
        self.db.settle(call,True,200)
        self.use(job=job,stage='audit')
        self.assertEqual(self.bonus()['remaining'],1)
        self.use()
        with self.assertRaisesRegex(Denied,'daily'):self.use()
        self.now+=DAY
        self.assertEqual(self.db.status('a')['daily']['high'],3)
        self.assertEqual(self.bonus()['remaining'],0)

    def test_spend_earliest_expiring_first(self):
        self.post()
        self.admin('award',id=1,kind='extra',amount=2,days=1)
        for _ in range(4):self.use()
        self.assertEqual(self.bonus()['ownerExtra'],1)
        self.now+=DAY
        self.assertEqual(self.bonus()['remaining'],1)

    def test_award_only_to_submitter_and_revoke(self):
        self.post()
        g=self.admin('award',id=1,kind='extra',amount=6,days=14)
        self.assertEqual(self.bonus()['remaining'],7)
        self.assertEqual(self.bonus('b')['remaining'],0)
        with self.assertRaisesRegex(Denied,'awarded'):self.admin('award',id=1,kind='extra',amount=6,days=14)
        self.admin('revoke',id=g['id'])
        self.assertEqual(self.bonus()['remaining'],1)
        self.admin('mark',id=1,done=1)
        self.assertEqual(self.admin('list')['pending'],0)

    def test_passes_redeem_and_expire(self):
        gift=self.admin('create',kind='daily',amount=15,days=7)
        code=gift['code']
        self.assertEqual(code,self.admin('list',kind='grants')['items'][0]['code'])
        self.assertNotIn(code.encode(),self.path.read_bytes())
        self.assertFalse(self.box.redeem('a',code.lower())['already'])
        self.assertTrue(self.box.redeem('a',code)['already'])
        with self.assertRaisesRegex(Denied,'code'):self.box.redeem('b',code)
        self.assertEqual(self.db.status('a')['limits']['high'],15)
        self.assertEqual(self.db.status('b')['limits']['high'],3)
        self.assertNotIn(code,json.dumps(self.admin('list',kind='grants')))
        self.now+=7*DAY
        self.assertEqual(self.db.status('a')['limits']['high'],3)
        with self.assertRaisesRegex(Denied,'code'):self.box.redeem('a',code)

    def test_unlimited_respects_abuse_protection(self):
        self.post()
        self.admin('award',id=1,kind='unlimited',amount=0,days=1)
        for _ in range(10):self.use()
        with self.assertRaisesRegex(Denied,'rapid'):self.use()
        self.assertEqual(self.bonus()['remaining'],1)
        self.assertEqual(self.db.status('a')['daily']['high'],3)
        self.now+=DAY
        self.assertFalse(self.bonus()['unlimitedUntil'])
        self.assertEqual(self.db.status('a')['daily']['high'],3)

    def test_redeem_race_and_disabled_code(self):
        gift=self.admin('create',kind='extra',amount=5,days=2)
        def redeem(person):
            try:self.box.redeem(person,gift['code']);return True
            except Denied:return False
        with ThreadPoolExecutor(max_workers=2)as pool:
            self.assertEqual(sum(pool.map(redeem,['a','b'])),1)
        self.admin('revoke',id=gift['id'])
        self.assertEqual(self.bonus()['remaining']+self.bonus('b')['remaining'],0)

    def test_signed_requests_only_and_private_storage(self):
        text='private message '+uid()
        self.box.submit('a','campus',comment(text))
        self.assertNotIn(text.encode(),self.path.read_bytes())
        req=signed(self.owner,'list')
        for bad in [{},signed(ec.generate_private_key(ec.SECP256R1()),'list'),dict(req,body=req['body']+' ')]:
            with self.assertRaisesRegex(Denied,'denied'):self.box.manage(bad)
        self.assertEqual(self.box.manage(req)['items'][0]['text'],text)
        with self.assertRaisesRegex(Denied,'denied'):self.box.manage(req)
        with self.assertRaisesRegex(Denied,'denied'):Inbox(self.db,self.salt,None).manage(signed(self.owner,'list'))
        self.db=Ledger(self.path,clock=lambda:self.now)
        self.box=Inbox(self.db,self.salt,self.owner.public_key())
        self.assertEqual(self.admin('list')['items'][0]['text'],text)
        self.assertEqual(self.bonus()['remaining'],1)

    def test_empty_sensitive_invalid_and_different_visitors(self):
        for bad in [dict(comment(),rating=''),comment('sk-'+uid()),dict(comment(),bonus=1)]:
            with self.assertRaises(Denied):self.box.submit('a','campus',bad)
        for who in ('a','b'):
            for rating in ('good','fair','poor'):
                self.assertTrue(self.box.submit(who,'campus',dict(comment(),rating=rating))['rewarded'])

    def test_existing_schema_migration(self):
        other=self.path.with_name('preexisting.sqlite3')
        with sqlite3.connect(other) as db:
            db.execute('CREATE TABLE calls(id INTEGER PRIMARY KEY,t INTEGER,visitor TEXT,net TEXT,job TEXT,stage TEXT,level TEXT,tokens INTEGER,state TEXT)')
            db.execute("INSERT INTO calls VALUES(1,?,'a','n','1','draft','high',500,'ok')",(self.now,))
        db.close()
        recovered=Ledger(other,clock=lambda:self.now)
        self.assertEqual(recovered.status('a')['daily']['high'],2)

    def picture(self,size=(280,182)):
        out=io.BytesIO()
        img=Image.new('RGB',size,'navy')
        meta=Image.Exif()
        meta[0x010e]='DO_NOT_EXPORT_THIS_COMMENT'
        img.save(out,'JPEG',exif=meta)
        return base64.b64encode(out.getvalue()).decode('ascii')

    def test_private_images_and_rerun(self):
        item=dict(comment(),rating='',images=[self.picture(),self.picture((240,200))])
        self.box.submit('a','campus',item)
        self.assertTrue(self.box.submit('a','campus',item)['repeated'])
        self.assertEqual(self.bonus()['remaining'],1)
        listing=self.admin('list')['items'][0]
        self.assertEqual(len(listing['previews']),2)
        self.assertNotIn('images',listing)
        self.assertNotIn('previews',self.db.status('a'))
        req=signed(self.owner,'image',id=1,slot=1)
        with self.assertRaisesRegex(Denied,'denied'):
            self.box.manage(dict(req,body=req['body'].replace('"slot": 1','"slot": 0')))
        value=self.box.manage(req)['image']
        decoded=base64.b64decode(value)
        with Image.open(io.BytesIO(decoded)) as im:
            self.assertEqual((im.size,im.format),((240,200),'WEBP'))
            self.assertFalse(im.getexif())
        self.assertNotIn(b'DO_NOT_EXPORT_THIS_COMMENT',decoded)
        self.assertNotIn(value[:40].encode(),self.path.read_bytes())
        self.assertNotIn(listing['previews'][0][:40].encode(),self.path.read_bytes())
        with self.assertRaisesRegex(Denied,'image'):
            self.admin('image',id=1,slot=2)
        with self.assertRaisesRegex(Denied,'denied'):
            self.box.manage(req)

    def test_invalid_or_excessive_images_do_not_record_or_pay(self):
        img=self.picture()
        for images in [[img,'not a picture'],[img]*4,'file',[None],['A'*310000],
                       [self.picture((2561,35))], [base64.b64encode(b'<svg/>').decode()]]:
            with self.assertRaises(Denied):
                self.box.submit('a','n',dict(comment(),images=images))
        with patch('feedback.INBOX_CAPACITY',1):
            with self.assertRaisesRegex(Denied,'image_space'):
                self.box.submit('a','n',dict(comment(),images=[img]))
        self.assertEqual(self.bonus()['remaining'],0)
        self.assertEqual(self.admin('list')['total'],0)
        self.post()
        self.assertEqual(self.bonus()['remaining'],1)

    def test_expiry_groups_track_unspent_credits(self):
        self.post()
        self.post()
        self.now+=120
        self.post()
        self.assertEqual([b[1]for b in self.bonus()['expiries']],[2,1])
        for _ in range(4):self.use()
        self.assertEqual([b[1]for b in self.bonus()['expiries']],[1,1])
        self.now+=7*DAY-119
        self.assertEqual([b[1]for b in self.bonus()['expiries']],[1])

class EndpointTests(unittest.IsolatedAsyncioTestCase):
    async def test_api_permissions(self):
        with tempfile.TemporaryDirectory() as t:
            srv=Trial(Ledger(Path(t)/'usage.db'),'stub','Z'*48)
            k=ec.generate_private_key(ec.SECP256R1())
            srv.inbox.owner=k.public_key()
            async with TestClient(TestServer(srv.application()))as client:
                async def send(path,body,status=200,origin=ORIGIN):
                    r=await client.post(path,json=body,headers={'Origin':origin})
                    self.assertEqual(r.status,status)
                    return await r.json() if r.content_type=='application/json'else None
                who=uid()
                auth=await send('/trial/status',{'client':who})
                body={'client':who,'session':auth['session'],'value':comment('test message')}
                await send('/feedback/submit',body,403,'https://example.org')
                await send('/feedback/submit',dict(body,session='bad'),400)
                for op in ['list','create','award','revoke','mark','image']:
                    await send('/feedback/owner',dict(body,op=op),403)
                first=await send('/feedback/submit',body)
                self.assertNotIn('test message',json.dumps(first))
                self.assertEqual(first['status']['bonus']['remaining'],1)
                listing=await send('/feedback/owner',signed(k,'list'))
                self.assertEqual(listing['items'][0]['text'],'test message')
                self.assertNotIn('visitor',listing['items'][0])

if __name__=='__main__':unittest.main()
