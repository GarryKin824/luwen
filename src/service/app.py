"""Single-tenant browser trial service. No generic model, file or URL proxy."""
import asyncio
from collections import OrderedDict
import hashlib
import hmac
import ipaddress
import json
import logging
import os
from pathlib import Path
import time

import aiohttp
from aiohttp import web
from gateway import complete, Failure
from ledger import Ledger, Denied
from feedback import Inbox, verify_key
from policy import checked_packet, valid_id

ORIGIN = 'https://garrykin-luwen.ms.show'
MAX_BODY = 256 * 1024
FEEDBACK_BODY = 960 * 1024
COMMON = {'Cache-Control': 'no-store, private', 'Vary':'Origin',
          'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
          'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",
          'X-Accel-Buffering':'no'}
CORS = {**COMMON,'Access-Control-Allow-Origin':ORIGIN,
        'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type',
        'Access-Control-Max-Age':'600'}


def encode(obj):
    return json.dumps(obj,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode()+b'\n'


def response(obj, status=200):
    return web.Response(body=encode(obj),status=status,content_type='application/json',headers=CORS)


def address(req, trust_edge):
    # Only enable this for a verified reverse proxy, never a public direct listener.
    raw = req.remote
    if trust_edge:
        raw=req.headers.get('X-Real-IP','')
    try:
        ip=ipaddress.ip_address(raw.strip())
        if getattr(ip,'ipv4_mapped',None):
            ip=ip.ipv4_mapped
        if ip.version==6:
            return str(ipaddress.ip_network((ip,64),strict=False))
        return str(ip)
    except (ValueError,AttributeError):
        return 'unknown'


class Burst:
    """Bound rejected traffic too, without writing per-probe rows or IPs."""
    def __init__(self):
        self.counters=OrderedDict()

    def accept(self, net, generation):
        now=int(time.monotonic()//30)
        for key,limit in [(('all',generation),180 if generation else 1000),
                          ((net,generation),40 if generation else 180)]:
            window,count=self.counters.get(key,(now,0))
            if window!=now:
                count=0
            if count>=limit:
                return False
            self.counters[key]=(now,count+1)
            self.counters.move_to_end(key)
            if len(self.counters)>4096:
                self.counters.popitem(last=False)
        return True


class Trial:
    def __init__(self, db, key, salt, *, trust_edge=False, provider=complete):
        self.db=db
        self.key=key
        self.salt=salt.encode()
        self.trust_edge=trust_edge
        self.provider=provider
        self.inbox=Inbox(db,self.salt,verify_key())
        self.image_slots=asyncio.Semaphore(2)
        self.burst=Burst()
        self.session=None

    def fingerprint(self, purpose, text):
        return hmac.new(self.salt,(purpose+':'+text).encode(),hashlib.sha256).hexdigest()[:40]

    def sign(self, uid, epoch):
        # Mobile routes may change even between a draft and its checks. Limit
        # the observed network on each request independently of visitor identity.
        return self.fingerprint('session',uid+':'+str(epoch))

    async def start(self, app):
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=265,connect=18,sock_read=145),
                                         trust_env=False, cookie_jar=aiohttp.DummyCookieJar(),
                                         connector=aiohttp.TCPConnector(limit=6,ttl_dns_cache=90),
                                         read_bufsize=256*1024) as session:
            self.session=session
            yield

    async def handle(self, req):
        if req.headers.getall('Origin',[])!=[ORIGIN] or req.query_string:
            return web.Response(status=403,headers=COMMON)
        if req.method=='OPTIONS':
            return web.Response(status=204,headers=CORS)
        generate=req.path=='/trial/run'
        owner=req.path=='/feedback/owner'
        submission=req.path=='/feedback/submit'
        redeem=req.path=='/feedback/redeem'
        if req.method!='POST' or req.content_type!='application/json' or req.headers.get('Content-Encoding'):
            return response({'error':'invalid'},400)
        if len(self.salt)<32 or (not self.key and generate):
            return response({'error':'paused'},503)
        net=self.fingerprint('net',address(req,self.trust_edge))
        if not self.burst.accept(net,generate):
            return response({'error':'rapid'},429)
        size=MAX_BODY if generate else FEEDBACK_BODY if submission else 2048 if owner else 512 if redeem else 160
        if req.content_length is None or not 0<req.content_length<=size:
            return response({'error':'large'},413)
        try:
            blob=await asyncio.wait_for(req.read(),timeout=35 if submission else 12)
            obj=json.loads(blob.decode('utf-8'))
            if owner:
                return response(self.inbox.manage(obj))
            if not isinstance(obj,dict) or not valid_id(obj.get('client')):
                raise Denied('invalid')
            uid=self.fingerprint('visitor',obj['client'])
            epoch=int(time.time()//900)
            if not (generate or submission or redeem):
                if set(obj)!={'client'}:
                    raise Denied('invalid')
                status=self.db.status(uid)
                if not self.key:
                    status['state']='paused'
                return response({'status':status,'session':self.sign(uid,epoch)})
            session=obj.get('session')
            if not isinstance(session,str) or not session.isascii() or len(session)!=40 or not any(
                    hmac.compare_digest(session,self.sign(uid,t)) for t in (epoch,epoch-1)):
                raise Denied('session')
            if submission and self.inbox.owner is None:
                return response({'error':'offline'},503)
            if submission or redeem:
                if set(obj)!={'client','session','value'}:
                    raise Denied('invalid')
                if submission:
                    if self.image_slots.locked():
                        raise Denied('busy')
                    async with self.image_slots:
                        result=await asyncio.to_thread(self.inbox.submit,uid,net,obj['value'])
                else:
                    result=self.inbox.redeem(uid,obj['value'])
                return response({'result':result,'status':self.db.status(uid)})
            packet, maximum=checked_packet(obj)
            call=self.db.reserve(uid,net,obj['job'],obj['level'],obj['stage'],maximum)
        except Denied as exc:
            if exc.code=='denied':
                return response({'error':'denied'},403)
            err={'error':exc.code, 'retryAt':exc.until}
            if exc.code in ('busy','rapid','daily','budget','paused','exhausted'):
                err['status']=self.db.status(uid)
                return response(err,429)
            return response(err,400)
        except (TimeoutError,ValueError,TypeError,RecursionError,OverflowError,web.HTTPRequestEntityTooLarge):
            return response({'error':'invalid'},400)
        except Exception:
            return response({'error':'offline'},503)
        return await self.stream(req,uid,call,packet,obj['stage'])

    async def stream(self,req,uid,call,packet,stage):
        res=web.StreamResponse(headers={**CORS,'Content-Type':'application/x-ndjson; charset=utf-8'})
        task=None
        progress=['starting']
        tokens=pause=None
        sent=False
        try:
            await res.prepare(req)
            await res.write(encode({'progress':'starting'}))
            task=asyncio.create_task(self.provider(self.session,self.key,packet,stage,progress))
            while not task.done():
                done,_=await asyncio.wait({task},timeout=5)
                if not done:
                    await res.write(encode({'progress':progress[0]}))
            answer,tokens=task.result()
            if self.key in answer or self.salt.decode() in answer:
                raise Failure('format',tokens)
            await res.write(encode({'text':answer}))
            sent=True
        except Failure as exc:
            tokens,pause=exc.tokens,exc.pause
            await res.write(encode({'error':exc.code,'retryAt':pause[2] if pause else 0}))
        except (ConnectionError,asyncio.CancelledError):
            raise
        except Exception:
            await res.write(encode({'error':'upstream'}))
        finally:
            if task is not None and not task.done():
                task.cancel()
                await asyncio.gather(task,return_exceptions=True)
            if task is None:
                tokens=0
            self.db.settle(call,sent,tokens,pause)
        await res.write(encode({'done':True,'status':self.db.status(uid)}))
        return res

    def application(self):
        app=web.Application(client_max_size=FEEDBACK_BODY)
        app.cleanup_ctx.append(self.start)
        async def home(req):
            return web.Response(headers=COMMON,text='鹭问 · 共享试用服务。请从 https://garrykin-luwen.ms.show/ 进入。')
        async def health(req):
            return web.json_response({'service':'luwen','version':1},headers=COMMON)
        app.router.add_get('/',home)
        app.router.add_get('/health',health)
        for path in ('/trial/status','/trial/run','/feedback/submit','/feedback/redeem','/feedback/owner'):
            app.router.add_post(path,self.handle)
            app.router.add_options(path,self.handle)
        return app


if __name__=='__main__':
    # Never log access, raw request lines, exception bodies, questions or responses.
    logging.disable(logging.CRITICAL)
    os.umask(0o077)
    data=Path('/mnt/workspace/data/luwen')
    service=Trial(Ledger(data/'usage.sqlite3'),os.environ.pop('LUWEN_OPENDESIGN','').strip(),
                  os.environ.pop('LUWEN_SALT','').strip(),trust_edge=True)
    web.run_app(service.application(),host='0.0.0.0',port=7860,print=None,access_log=None,
                handler_cancellation=True,auto_decompress=False)
