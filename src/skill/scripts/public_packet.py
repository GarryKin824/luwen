"""Internal transport. One bounded, cookie-free public read or workbook decode.
No model, user path, custom header, redirect, executable attachment or local cache.
"""
from __future__ import annotations
import datetime
import http.client
import socket
import ipaddress
from contextlib import contextmanager
import json
from pathlib import Path
import re
import sys
import time
from urllib.parse import urlsplit, unquote
from urllib.error import HTTPError
from urllib.request import Request, build_opener, HTTPRedirectHandler, getproxies, ProxyHandler

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None

def _diagnostic(body):
    if not isinstance(body,bytes):return ''
    lines=body.decode('utf-8','ignore').splitlines()
    for line in lines[:10]:
        if re.search(r'(invalid|malformed|not (?:valid|recognised|supported)|bad \w+ (?:parameter|value)|unknown (?:column|parameter)|no such (?:field|column)|unrecognized|expected|acceptable|missing (?:required|parameter)|maximum (?:number|size|length|of)|limit (?:of|exceeded|is)|only (?:one|\d+|a single)|too many|at most|参数|字段|最多|超出上限)',line,re.I)and not re.search(r'https?://|authorization|cookie|access[._-]?token|passw|secret|key[=:]|@|<html|<script|bearer',line,re.I):
            return re.sub(r'[\x00-\x1f\x7f]',' ',line).strip()[:250]
    return ''


ROOT=Path(__file__).resolve().parent
CAP=8*1024*1024
BOOK_CAP=24*1024*1024
def allowed(url):
    if not isinstance(url,str)or len(url)>4600 or not url.isascii() or not re.fullmatch(r'https://[a-z0-9.-]+/[^\\#\x00-\x20\x7f]*',url):
        raise ValueError('不符合预览格式。')
    u=urlsplit(url)
    rules=json.loads((ROOT.parent/'assets/course_proof.json').read_text('utf8'))
    decoded=unquote(u.path+'?'+u.query)
    institution=bool(u.hostname) and any(u.hostname.endswith('.'+x) for x in rules.get('institutions',[]))
    # New public files are individually confirmed via the UI / stdio client.
    # Use the same narrow data-only policy and pinned public endpoint as
    # non-registered institutions. Never reuse ordinary proxy credentials.
    suffix=bool(re.search(r'\.(csv|tsv|xlsx|ods|pdf|zip|geojson|txt(?:\.utf-8)?|(?:csv|tsv|txt|json|geojson)\.gz)$',u.path,re.I))
    record=re.search(r'\.(?:org(?:\.[a-z]{2})?|museum)$',u.hostname or '',re.I) and (
        re.fullmatch(r'/api/(?:v\d+/)?(?:objects|items|records|collections|works|datasets|artworks|specimens|resources|documents)/[a-z0-9_-]+',u.path,re.I) or
        re.fullmatch(r'/(?:[a-z]{2}(?:-[a-z]{2})?/)?(?:collections?|objects?|artworks?|specimens?|records?|archives?|items?|works?|documents?|exhibitions?)/(?:[a-z0-9_-]{1,60}/){0,3}[a-z0-9_-]{1,60}\.html?',u.path,re.I))
    manual=((suffix or record) and not u.query and len(url)<=1100 and u.hostname not in rules['soda']
            and re.fullmatch(r'(?:[a-z0-9-]+\.)+[a-z]{2,18}',u.hostname or '')
            and not re.search(r'(?:^|\.)(?:example|example\.com|example\.org|example\.net|githubusercontent\.com|github\.com|localhost|localdomain|onion|home|corp|internal|invalid|test|arpa|lan|nip\.io|sslip\.io|localhost\.run)$',u.hostname,re.I)
            and not re.search(r'(?:^|/)(?:create|update|write|payment|remove|confirm|upload|edit|run|publish|connect|track|activate|action|callback|reset|subscribe|send|export-token)(?:/|[._?-]|$)',decoded,re.I)
            and not re.search(r'[;=\\@]|(?:^|/)(?:[A-Za-z0-9_-]{64,})(?:/|[.]|$)',decoded))
    if ((u.hostname not in rules['hosts'] and not institution and not manual) or u.netloc!=u.hostname or u.scheme!='https' or
        any(not part or part.startswith(('-', 'xn--')) or part.endswith('-') or len(part)>63 for part in u.hostname.split('.')) or
        re.search(r'(?:^|\.)(?:internal|localhost|intra(?:net)?|local|vpn|webvpn|mail|sso|idp|auth|login|admin|portal-sso|dev|test|private)(?:\.|$)',u.hostname) or
        re.search(r'[\x00-\x1f\x7f\\]|(?:^|/)\.\.?(?:/|[?]|$)|%[a-f0-9]{2}|//|(?:^|[?&;])(?:url|uri|proxy|callback|redirect(?:_uri)?|next|continue|webhook|jsonp|return|destination|token|sig|key|password|secret|api[_-]?key|auth|app_token|app_key|authorization|access_token|email|session|ticket)=',decoded,re.I)
        or re.search(r'(?:^|/)(?:login|logout|sso|auth|oauth|proxy|account|admin|signin|register|delete|submit)(?:[./?-]|$)',decoded,re.I)
        or re.search(r'(?:\b(?:sk-|ak-|gh[oprsu]_|github_pat_|bearer\s+)[\w.-]{8}|[A-Z0-9.%+-]+@[a-z0-9.-]+\.[a-z]+)',decoded,re.I)):
        raise ValueError('不在可读取的公开地址范围。')
    if ((u.hostname=='raw.githubusercontent.com'and u.path.split('/')[1].lower() not in rules['rawOwners'])or
        (u.hostname=='media.githubusercontent.com'and(not u.path.startswith('/media/')or u.path.split('/')[2].lower()not in rules['rawOwners']))):
        raise ValueError('未登记的发布方。')
    return u

def _public(ip):
    x=ipaddress.ip_address(ip)
    x=getattr(x,'ipv4_mapped',None) or x
    return x.is_global and not (x.is_multicast or x.is_unspecified or x.is_loopback or x.is_reserved or x.is_link_local or x.is_private)


@contextmanager
def _open_public(req,u):
    # Expand to institutional sites only on a public address. Connect to the
    # validated address directly, keeping the original hostname for TLS + SNI.
    registered=json.loads((ROOT.parent/'assets/course_proof.json').read_text('utf8'))['hosts']
    if u.hostname in registered:
        safe_proxies={k:v for k,v in getproxies().items() if k in ('http','https','no') and '@'not in v}
        with build_opener(ProxyHandler(safe_proxies),NoRedirect()).open(req,timeout=16) as r:
            yield r
        return
    infos=socket.getaddrinfo(u.hostname,443,type=socket.SOCK_STREAM)
    if not infos or not all(_public(info[4][0]) for info in infos):
        raise ValueError('仅允许公网地址。')
    def connect(address,timeout=None,source_address=None):
        if address!=(u.hostname,443) or source_address:raise ValueError
        last=None
        for af,kind,proto,_,dest in infos[:3]:
            sock=socket.socket(af,kind,proto)
            try:
                sock.settimeout(5)
                sock.connect(dest)
                sock.settimeout(timeout)
                return sock
            except OSError as exc:
                sock.close()
                last=exc
        raise last or OSError()
    conn=http.client.HTTPSConnection(u.hostname,timeout=16)
    conn._create_connection=connect
    try:
        conn.request('GET',req.selector,headers=dict(req.header_items()))
        with conn.getresponse() as r:
            r.url=req.full_url
            if r.status not in (200,206):
                raise HTTPError(req.full_url,r.status,r.reason,r.headers,r)
            yield r
    finally:
        conn.close()


def request_public(url):
    u=allowed(url)
    start=time.monotonic()
    receipt={'time':datetime.datetime.now(datetime.timezone.utc).isoformat(),'status':None}
    try:
        req=Request(url,method='GET',headers={'User-Agent':'Luwen-data-check/1.0 (public research preview)','Accept':'*/*','Accept-Encoding':'identity','Connection':'close'})
        with _open_public(req,u) as r:
            receipt['status']=r.status
            if getattr(r,'url',url)!=url or r.status not in (200,206):
                return dict(receipt,error='公开入口未返回预览地址的数据。'),b''
            receipt['type']=str(r.getheader('Content-Type',''))[:200]
            if r.getheader('Content-Encoding','identity').lower()not in ('','identity'):
                return dict(receipt,error='来源强制压缩，请另存小样本后核对。'),b''
            data=bytearray()
            cap=BOOK_CAP if re.search(r'\.xlsx(?:/content)?$',u.path,re.I) else CAP
            while len(data)<=cap:
                if time.monotonic()-start>(54 if cap>CAP else 21):raise TimeoutError
                block=r.read1(min(65536,cap+1-len(data)))
                if not block:break
                data.extend(block)
            receipt['partial']=len(data)>cap or r.status==206 or bool(getattr(r,'length',0))
            return receipt,bytes(data[:cap])
    except HTTPError as e:
        receipt['status']=e.code
        receipt['error']='来源要求跳转，请核对当前官方地址。' if 300<=e.code<400 else '公开入口未返回可读取的数据。'
        if e.code in (400,422):
            try:receipt['hint']=_diagnostic(e.read(1600))
            except Exception:pass
        e.close()
        return receipt,b''
    except TimeoutError:
        return dict(receipt,error='读取超时，请复核原站或导入小样本。'),b''
    except (OSError,ValueError,http.client.HTTPException):
        return dict(receipt,error='未能下载，建议在原站确认访问条件。'),b''

def main():
    if sys.argv[1:] in (['xlsx'],['xlsx-sheet']):
        sys.path.insert(0,str(ROOT))
        from course_sheet import _xlsx
        route=sys.argv[1]=='xlsx-sheet'
        sheet=''
        if route:
            raw=sys.stdin.buffer.readline(2200)
            if not raw.endswith(b'\n'):raise ValueError
            sheet=json.loads(raw.decode('utf8'))
            if not isinstance(sheet,str) or len(sheet)>200 or re.search(r'[\x00-\x1f\x7f]',sheet):raise ValueError
        data=sys.stdin.buffer.read(BOOK_CAP+1)
        if not 0<len(data)<=BOOK_CAP:raise ValueError
        table=_xlsx(data,sheet,proof='route' if route else True)
        sys.stdout.buffer.write(json.dumps(table,ensure_ascii=False,separators=(',',':')).encode('utf8'))
        return
    if sys.argv[1:]!=['public']:raise ValueError
    url=sys.stdin.buffer.read(5000).decode('ascii')
    receipt,data=request_public(url)
    sys.stdout.buffer.write(json.dumps(receipt,ensure_ascii=False).encode('utf8')+b'\n'+data)

if __name__=='__main__':
    try:main()
    except Exception:sys.exit(2)
