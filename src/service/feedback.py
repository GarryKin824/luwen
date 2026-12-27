"""Private inbox and time-limited trial credits. All writes share the trial ledger transaction."""
import base64
import hashlib
import hmac
import io
import json
import re
import secrets
import time
import unicodedata
from pathlib import Path

from PIL import Image, ImageOps
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, utils
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from ledger import DAY, Denied, today, REWARD_MAX
from policy import SECRET, valid_id

AREAS = {'home', 'research', 'course', 'database', 'trial', 'github', 'other'}
LABELS = {'sources', 'field', 'access', 'plan', 'group', 'usability', 'speed', 'idea', 'other'}
RATINGS = {'good', 'fair', 'poor', ''}
ADMIN_FILE = Path(__file__).with_name('owner.pub')


def verify_key(path=ADMIN_FILE):
    if not path.is_file():
        return None
    key = serialization.load_pem_public_key(path.read_bytes())
    if not isinstance(key, ec.EllipticCurvePublicKey) or not isinstance(key.curve, ec.SECP256R1):
        raise ValueError('Expected a P-256 verification key')
    return key


def number(value, lo, hi):
    if type(value) is not int or not lo <= value <= hi:
        raise Denied('invalid')
    return value


def bounded(value, maximum):
    if not isinstance(value, str) or len(value) > maximum:
        raise Denied('invalid')
    return value.strip()


IMAGE_LIMIT = 224 * 1024
INBOX_CAPACITY = 512 * 1024 * 1024


def prepare_image(encoded):
    """Allow only bounded still rasters. Re-encode pixels without file metadata."""
    if not isinstance(encoded,str) or len(encoded) > 4*((IMAGE_LIMIT+2)//3):
        raise Denied('image_size')
    try:
        raw = base64.b64decode(encoded, validate=True)
        if not raw or len(raw) > IMAGE_LIMIT:
            raise Denied('image_size')
        with Image.open(io.BytesIO(raw), formats=('WEBP','JPEG','PNG')) as im:
            w,h=im.size
            if max(w,h)>2560 or w*h>4608000:
                raise Denied('image_size')
            if getattr(im,'is_animated',False):
                raise Denied('image')
            im.load()
            im = ImageOps.exif_transpose(im)
            picture = Image.new('RGB',im.size,'white')
            if 'A' in im.getbands() or 'transparency' in im.info:
                layer=im.convert('RGBA')
                picture.paste(layer,mask=layer.getchannel('A'))
            else:
                picture.paste(im.convert('RGB'))
        buf = io.BytesIO()
        picture.save(buf,format='WEBP',quality=92,method=3)
        if buf.tell()>512*1024:
            raise Denied('image_size')
        preview=io.BytesIO()
        picture=ImageOps.fit(picture,(200,148),method=Image.Resampling.LANCZOS)
        picture.save(preview,format='WEBP',quality=68)
        return (base64.b64encode(buf.getvalue()).decode('ascii'),
                base64.b64encode(preview.getvalue()).decode('ascii'))
    except (OSError, ValueError, TypeError, SyntaxError, Image.DecompressionBombError, OverflowError, RuntimeError):
        raise Denied('image') from None


def validate(item):
    if not isinstance(item, dict) or set(item)-{'images'} != {'id', 'rating', 'area', 'tags', 'text', 'source'}:
        raise Denied('invalid')
    if not valid_id(item['id']) or bounded(item['rating'], 12) not in RATINGS or bounded(item['area'], 20) not in AREAS:
        raise Denied('invalid')
    tags = item['tags']
    if (not isinstance(tags, list) or len(tags) > len(LABELS) or
            any(not isinstance(t, str) or t not in LABELS for t in tags) or len(set(tags)) != len(tags)):
        raise Denied('invalid')
    msg = bounded(item['text'], 1200)
    source = bounded(item['source'], 128)
    if SECRET.search(msg+' '+source) or re.search(r'(?i)\bLW-(?:[A-Z2-7]{4}-){5}[A-Z2-7]{4}', msg):
        raise Denied('sensitive')
    images=item.get('images',[])
    if not isinstance(images,list) or len(images)>3:
        raise Denied('image')
    if not (images or item['rating'].strip() or tags or re.search(r'[\w\u2600-\u27bf\U0001f300-\U0001faff]', msg)):
        raise Denied('empty')
    return dict(text=msg, tags=tags, area=item['area'].strip(), source=source, rating=item['rating'].strip())


class Inbox:
    def __init__(self, ledger, salt, owner):
        self.ledger, self.owner = ledger, owner
        self.key = hmac.digest(salt, b'luwen/inbox/v1', 'sha256')
        self.cipher = AESGCM(self.key)
        with ledger.transaction() as db:
            db.executescript("""
            CREATE TABLE IF NOT EXISTS feedback(
                id INTEGER PRIMARY KEY, received INTEGER NOT NULL, visitor TEXT NOT NULL,
                net TEXT NOT NULL, operation TEXT NOT NULL, content BLOB NOT NULL,
                done INTEGER NOT NULL DEFAULT 0, UNIQUE(visitor,operation));
            CREATE INDEX IF NOT EXISTS feedback_received ON feedback(received);
            CREATE INDEX IF NOT EXISTS feedback_person ON feedback(visitor,received);
            CREATE INDEX IF NOT EXISTS feedback_network ON feedback(net,received);
            CREATE TABLE IF NOT EXISTS feedback_images(
                feedback_id INTEGER NOT NULL REFERENCES feedback(id), slot INTEGER NOT NULL,
                content BLOB NOT NULL, PRIMARY KEY(feedback_id,slot));
            CREATE TABLE IF NOT EXISTS admin_requests (nonce TEXT PRIMARY KEY, issued INTEGER NOT NULL);
            """)

    def seal(self, body, context):
        nonce = secrets.token_bytes(12)
        return nonce + self.cipher.encrypt(nonce, json.dumps(body, ensure_ascii=False).encode(), context.encode())

    def open(self, data, context):
        return json.loads(self.cipher.decrypt(data[:12], data[12:], context.encode()))

    def submit(self, visitor, net, item):
        content = validate(item)
        images=[]
        for slot,raw in enumerate(item.get('images',[])):
            full,thumb=prepare_image(raw)
            content.setdefault('previews',[]).append(thumb)
            aad='feedback-image:'+visitor+':'+item['id']+':'+str(slot)
            images.append(self.seal(full,aad))
        now = int(self.ledger.clock())
        with self.ledger.transaction() as db:
            db.execute("UPDATE feedback SET net='' WHERE received<? AND net!=''", (now-DAY,))
            old = db.execute('SELECT id FROM feedback WHERE visitor=? AND operation=?',
                             (visitor, item['id'])).fetchone()
            if old:
                row = db.execute("SELECT expires FROM credits WHERE source='feedback' AND origin=?",
                                 (old[0],)).fetchone()
                return dict(rewarded=bool(row), expires=row[0] if row else 0, repeated=True)
            for column, group, maximum in [('visitor', visitor, 30), ('net', net, 300)]:
                if db.execute(f'SELECT COUNT(*) FROM feedback WHERE {column}=? AND received>?',
                              (group, now-600)).fetchone()[0] >= maximum:
                    raise Denied('rapid')
            if images:
                used=db.execute('SELECT COALESCE(SUM(length(content)),0) FROM feedback_images').fetchone()[0]
                if used+sum(map(len,images))>INBOX_CAPACITY:
                    raise Denied('image_space')
            rid = db.execute("""INSERT INTO feedback(received,visitor,net,operation,content)
                              VALUES(?,?,?,?,?)""", (now, visitor, net, item['id'],
                              self.seal(content, visitor+item['id']))).lastrowid
            db.executemany('INSERT INTO feedback_images(feedback_id,slot,content) VALUES(?,?,?)',
                           [(rid,i,payload) for i,payload in enumerate(images)])
            reward = self.ledger.earned(db, visitor, now) < REWARD_MAX
            if reward:
                self._grant(db, now, visitor, 'feedback', rid, 'extra', 1, 7)
            return dict(rewarded=reward, expires=now+7*DAY if reward else 0, repeated=False)

    def _grant(self, db, now, visitor, source, origin, kind, amount, days):
        code = None
        if source == 'code':
            code = base64.b32encode(secrets.token_bytes(15)).decode()
        ident = db.execute("""INSERT INTO credits
            (visitor,source,origin,created,activated,expires,days,kind,amount,code_hash,secret)
            VALUES(?,?,?,?,?,?,?,?,?,?,?)""", (visitor, source, origin, now, now if visitor else None,
            now+(days if visitor else 30)*DAY, days, kind, amount, self.digest(code) if code else None,
            self.seal(code,'code') if code else None)).lastrowid
        return dict(id=ident, code=self.format_code(code) if code else '')

    def digest(self, code):
        return hmac.new(self.key, ('redeem:'+code).encode(), hashlib.sha256).hexdigest()

    @staticmethod
    def format_code(code):
        return 'LW-'+'-'.join(code[i:i+4] for i in range(0,24,4))

    def redeem(self, visitor, raw):
        code = re.sub(r'[\s-]', '', unicodedata.normalize('NFKC', bounded(raw, 64))).upper()
        if not re.fullmatch('LW[A-Z2-7]{24}', code):
            raise Denied('code')
        now = int(self.ledger.clock())
        with self.ledger.transaction() as db:
            row = db.execute("""SELECT id,visitor,days FROM credits
                                WHERE code_hash=? AND expires>? AND revoked=0""",
                             (self.digest(code[2:]), now)).fetchone()
            if not row or row[1] and row[1] != visitor:
                raise Denied('code')
            if row[1]:
                return {'already':True}
            db.execute("UPDATE credits SET visitor=?,activated=?,expires=?,secret=NULL WHERE id=?",
                       (visitor, now, now+row[2]*DAY, row[0]))
            return {'already':False}

    def signed(self, envelope):
        if self.owner is None:
            raise Denied('denied')
        try:
            body = envelope['body'].encode('utf8')
            sig = base64.b64decode(envelope['signature'],validate=True)
            if len(sig)!=64:
                raise Denied('denied')
            der = utils.encode_dss_signature(int.from_bytes(sig[:32],'big'),int.from_bytes(sig[32:],'big'))
            self.owner.verify(der,b'luwen/owner/v1\n'+body,ec.ECDSA(hashes.SHA256()))
            req = json.loads(body)
            if (not valid_id(req['nonce']) or type(req['at']) is not int or
                    abs(int(time.time())-req['at'])>150):
                raise Denied('denied')
        except (AttributeError,TypeError,ValueError,InvalidSignature,KeyError,IndexError):
            raise Denied('denied') from None
        return req

    def manage(self, envelope):
        req = self.signed(envelope)
        now = int(self.ledger.clock())
        op = req.get('op')
        with self.ledger.transaction() as db:
            db.execute('DELETE FROM admin_requests WHERE issued<?',(int(time.time())-310,))
            if db.execute('INSERT OR IGNORE INTO admin_requests VALUES(?,?)',(req['nonce'],req['at'])).rowcount!=1:
                raise Denied('denied')
            if op=='list':
                before=number(req.get('before',0),0,2**52)
                return self.listing(db,now,before,req.get('kind','messages'))
            if op=='image':
                rid=number(req.get('id'),1,2**52)
                slot=number(req.get('slot'),0,2)
                row=db.execute("""SELECT f.visitor,f.operation,i.content FROM feedback_images i
                                  JOIN feedback f ON f.id=i.feedback_id
                                  WHERE i.feedback_id=? AND i.slot=?""",(rid,slot)).fetchone()
                if not row:
                    raise Denied('image')
                aad='feedback-image:'+row[0]+':'+row[1]+':'+str(slot)
                return {'image':self.open(row[2],aad)}
            if op=='mark':
                rid=number(req.get('id'),1,2**52)
                db.execute('UPDATE feedback SET done=? WHERE id=?',(number(req.get('done'),0,1),rid))
                return {'ok':True}
            if op=='revoke':
                rid=number(req.get('id'),1,2**52)
                if not db.execute("""UPDATE credits SET revoked=1,secret=NULL
                                  WHERE id=? AND source!='feedback' AND revoked=0""",(rid,)).rowcount:
                    raise Denied('invalid')
                return {'ok':True}
            if op not in ('create','award'):
                raise Denied('invalid')
            days=number(req.get('days'),1,90)
            kind=req.get('kind')
            amounts={'extra':(1,100),'daily':(4,100),'unlimited':(0,0)}
            if kind not in amounts:
                raise Denied('invalid')
            amount=number(req.get('amount'),*amounts[kind])
            if op=='create':
                return self._grant(db,now,None,'code',None,kind,amount,days)
            rid=number(req.get('id'),1,2**52)
            row=db.execute('SELECT visitor FROM feedback WHERE id=?',(rid,)).fetchone()
            if not row or db.execute("SELECT id FROM credits WHERE source='owner' AND origin=?",(rid,)).fetchone():
                raise Denied('awarded')
            return self._grant(db,now,row[0],'owner',rid,kind,amount,days)

    def listing(self, db, now, before, kind):
        if kind not in ('messages','grants'):
            raise Denied('invalid')
        out=[]
        limit=before or 2**52
        if kind=='messages':
            rows=db.execute("""SELECT f.id,f.received,f.visitor,f.operation,f.content,f.done,
                 g.id,g.revoked,auto.id FROM feedback f
                 LEFT JOIN credits g ON g.source='owner' AND g.origin=f.id
                 LEFT JOIN credits auto ON auto.source='feedback' AND auto.origin=f.id
                 WHERE f.id<? ORDER BY f.id DESC LIMIT 51""",(limit,)).fetchall()
            for rid,at,uid,action,cipher,done,gid,revoked,automatic in rows[:50]:
                out.append({**self.open(cipher,uid+action),'id':rid,'at':at,'done':done,
                            'grant':gid,'revoked':bool(revoked),'reward':bool(automatic)})
        else:
            rows=db.execute("""SELECT id,source,origin,created,activated,expires,days,kind,amount,
                     spent,revoked,secret FROM credits WHERE id<? AND source!='feedback'
                     ORDER BY id DESC LIMIT 51""",(limit,)).fetchall()
            for rid,src,origin,created,activated,exp,days,plan,amount,spent,revoked,secret in rows[:50]:
                out.append(dict(id=rid,source=src,origin=origin,at=created,activated=activated,expires=exp,
                                days=days,kind=plan,amount=amount,spent=spent,revoked=bool(revoked),
                                code=self.format_code(self.open(secret,'code')) if secret and not revoked and exp>now else ''))
        total,unread,recent=db.execute('SELECT COUNT(*), SUM(done=0),SUM(received>=?) FROM feedback',
                                      (today(now),)).fetchone()
        return dict(items=out,more=len(rows)>50,total=total,pending=unread or 0,today=recent or 0,now=now)
