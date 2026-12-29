"""A host proposes data; deterministic checks return dated evidence, never private rows.
The network branch only accepts the exact public GET address from a previous preview.
"""
from pathlib import Path
import datetime, json, hashlib, re, unicodedata
from collections import Counter
from functools import lru_cache
from urllib.parse import quote, urlparse
from urllib.request import build_opener, HTTPRedirectHandler, Request
from urllib.error import HTTPError, URLError
import course_review as base
import course_sheet as sheet

SPEC=base.VERIFY_SPEC
SYSTEM='\n'.join(SPEC['prompt'])
MAX=8388608
def clean(v,n=500):return base.scrub(v)[:n]
def arr(q):return q if isinstance(q,list)else []
def strings(a,n=160):return list(dict.fromkeys(v for x in arr(a)if(v:=clean(x,n))))
def norm(x):return re.sub(r'\s+',' ',unicodedata.normalize('NFKC',str(x or '')).lower()).strip()
def compact(s):return re.sub(r'[\s_./\\()（）\[\]·:：\-]+','',norm(s))
def public_page(v):
    if not isinstance(v,str)or len(v)>500 or not re.fullmatch(r'https://(?:[A-Za-z0-9-]+\.)+[a-zA-Z]{2,16}(?:/[a-zA-Z0-9\-._~/]*)?',v):return ''
    if re.search(r'(?:^|/)\.{1,2}(?:/|$)|sk-|ak-|ghp_|github_pat_|token|password|/auth/|secret|signin|api[_-]?key',v,re.I):return ''
    host=v.split('/')[2].lower()
    if re.search(r'(?:\.onion|\.local|\.localhost|\.internal|\.invalid|\.test|\.example|\.home|\.lan|\.arpa|\.nip\.io|\.sslip\.io|\.localtest\.me|\.localhost\.run)$|(?:^|\.)xn--',host):return ''
    return v

def intact(v,n):return isinstance(v,str)and clean(v,n)==v.strip()
def normalize(x):
    a={k:clean(x.get(k),1100) for k in ('name','table','route','scope','grain','time','build','test','backup')}
    for k in ('page','download'):a[k]=public_page(x.get(k))
    a['code']=clean(x.get('code'),160)
    a['reader']=x.get('reader')if x.get('reader')in ('wdi','socrata','grapher','fred','file')else 'manual'
    a['areas']=[v.upper() for v in strings(x.get('areas'))if re.fullmatch('[A-Z]{3}',v.upper())]
    a['keys']=strings(x.get('keys'))
    a['fields']=[dict(name=clean(f.get('name')),column=clean(f.get('column'),200),unit=clean(f.get('unit')),term=clean(f.get('term'),100),optional=f.get('optional')is True,type='number'if f.get('type')=='number'else'text')for f in arr(x.get('fields'))if isinstance(f,dict)and (clean(f.get('name'))or clean(f.get('column')))]
    a['where']=[dict(column=clean(c.get('column'),200),values=strings(c.get('values')))for c in arr(x.get('where'))if isinstance(c,dict)]
    for k in ('start','end'):
        v=x.get(k)
        a[k]=int(v) if sheet._integer(v) and 1000<=v<=9999 else None
    errors=[]
    if bool(a['start'])!=bool(a['end'])or a['start']and not 0<=a['end']-a['start']<=300 or any(x.get(k)!=a[k]for k in ('start','end')):errors.append('起止年份')
    for k,label,lim in [('fields','字段',16),('keys','唯一键',4),('areas','经济体',40),('where','筛选',8)]:
        raw=x.get(k)
        invalid=(raw is not None and not isinstance(raw,list))or len(a[k])>lim or len(a[k])!=len(arr(raw))
        if k=='fields' and (not a[k] or any(f.get('type')not in ('number','text')or f.get('column')is not None and not intact(f['column'],200) for f in arr(raw)if isinstance(f,dict))):invalid=True
        if k=='keys' and any(not intact(v,160)for v in arr(raw)):invalid=True
        if k=='areas' and len(set(a[k]))!=len(a[k]):invalid=True
        if k=='where' and not invalid:
            invalid=any(not c['column']or not intact(r.get('column'),200)or not 0<len(c['values'])<=100 or len(arr(r.get('values')))!=len(c['values'])or any(not intact(v,160)for v in arr(r.get('values'))) for c,r in zip(a[k],arr(raw)))
        if invalid:errors.append(label)
        a[k]=a[k][:lim]
    if x.get('time')is not None and not intact(x['time'],1100):errors.append('时间列')
    if errors:a['blocked']='、'.join(errors)+'需要调整，暂不起算。'
    return a
def parse(reply):
    x=base._decode(reply)
    sources=[normalize(s)for s in arr(x.get('sources'))if isinstance(s,dict)]
    if not 1<=len(sources)<=5 or len(sources)!=len(x['sources'])or not all(t['name']or t['table']for t in sources):
        raise ValueError('未得到 1–5 项独立来源，原方案仍在。可手动添加材料。')
    return dict(version=SPEC['version'],first=clean(x.get('first'),1200),join=clean(x.get('join'),1200),risk=clean(x.get('risk'),1200),sources=sources)

def permitted(url):
    if not public_page(url)or not re.search(r'\.(csv|tsv|json|geojson|xlsx)$',url,re.I):return False
    host=urlparse(url).hostname
    return host in SPEC['hosts']and (host!='raw.githubusercontent.com'or url.split('/')[3].lower()in SPEC['rawOwners'])
def endpoint(s):
    if s.get('blocked'):return None
    mode=s['reader'];code=s['code'];url=''
    if mode=='wdi':
        ids=list(dict.fromkeys(f['column']for f in s['fields']if re.fullmatch(r'[A-Z0-9]+(?:\.[A-Z0-9_]+){1,10}',f['column'])and len(f['column'])<90))
        if not 1<=len(ids)<=10:return None
        area=';'.join(s['areas'])or'all'
        span=f"&date={s['start']}:{s['end']}"if s['start']else''
        url=f"https://api.worldbank.org/v2/country/{area}/indicator/{';'.join(ids)}?source=2&format=json{span}&per_page=12000"
        kind='wdi'
    elif mode=='socrata':
        domain,_,key=code.lower().partition('/')
        if domain not in SPEC['soda']or '/'in key:return None
        if not key:
            if not 0<len(s['table'])<=128 or re.search(r'[\[\]@]',s['table']):return None
            url='https://api.us.socrata.com/api/catalog/v1?search_context='+domain+'&q='+quote(s['table'],safe="-_.!~*'()")+'&limit=3'
            kind='catalog'
        elif re.fullmatch('[a-z0-9]{4}-[a-z0-9]{4}',key):
            url='https://'+domain+'/resource/'+key+'.csv?$limit=2000'
            kind='csv'
    elif mode=='grapher'and re.fullmatch(r'[a-z0-9][a-z0-9._-]{1,139}',code):
        url='https://ourworldindata.org/grapher/'+code+'.csv';kind='csv'
    elif mode=='fred'and re.fullmatch('[a-zA-Z0-9_]{1,50}',code):
        url='https://fred.stlouisfed.org/graph/fredgraph.csv?id='+code;kind='csv'
    elif mode=='file'and permitted(s['download']):
        url=s['download'];kind=url.split('.')[-1].lower()
    return dict(type=kind,url=url,mode=mode)if url else None

def named(n,a):
    if n==a and n:return True
    if len(a)<3 or a not in n:return False
    return bool(re.search('[\u3400-\u9fff]',a)or re.search(r'(?:^|[^a-z0-9])'+re.escape(a)+r'(?:$|[^a-z0-9])',n))
def identity_for(s):
    return dict(name=s['table'],kind='data',source=s['name'],lead='',fields=s.get('fields',[]),
                start=s.get('start'),end=s.get('end'),page=s.get('page'))

def related(s):
    db=base._catalog()[0];n,t=norm(s['name']),norm(s['table'])
    allows,period=base.catalog_gate(identity_for(s))
    rank=[]
    for item in db['tables']:
        if not period(item):continue
        weight=10 if s['reader']=='wdi'and item['source']=='ext-world-bank-wdi'else 0
        for a in map(norm,[item['source'],item['title'],*item.get('aliases',[]),*db['aliases'].get(item['source'],[])]):
            if not allows(item['source'],a):continue
            if a and a in (n,t):weight=max(weight,5)
            elif named(n,a)or named(t,a):weight=max(weight,2)
        if weight:rank.append((weight,item))
    return [t for w,t in rank if w==max(x[0]for x in rank)][:3]
@lru_cache(maxsize=96)
def book_cache(k):
    return [(col,name,compact(col),compact(name))for col,name in base._catalog()[0]['books'][k]['fields'].items()]
def catalog(s):
    db,official,*_=base._catalog()
    selected=related(s)
    refs=[dict(title=t['title'],id=t['source'],note=t.get('note',''),url=official.get(t['source'],{}).get('url',''))for t in selected]
    tables=[]
    identity=norm(' '.join(filter(None,[s['table'],s.get('code'),s['name']])))
    for t in selected:
        for k in t.get('books',[]):
            if SPEC['kinds'].get(k)!='table':continue
            b=db['books'][k]
            for code,label,_,_ in book_cache(k):
                if not named(identity,norm(code)) and not(label and norm(label)in(norm(s['name']),norm(s['table']))):continue
                tables.append(dict(kind='table',title=t['title'],book=k,code=code,label=label or'',url=b['url']+code if k=='nbs'else b['url'],asof=b.get('date','')))
                if len(tables)>=6:break
    fields=[]
    for f in s['fields']:
        tokens=[q for q in map(compact,[f['term'],f['name'],f['column']])if len(q)>=(2 if re.search('[\u3400-\u9fff]',q)else 4)]
        top=[]
        for t in selected:
            for k in t.get('books',[]):
                kind=SPEC['kinds'].get(k,'field')
                if kind=='table':continue
                b=db['books'][k]
                for code,label,x,y in book_cache(k):
                    exact=bool(f['column'])and code==f['column']
                    score=1000 if exact else max([0]+[800 if u in (x,y)else 100+min(80,len(u))for u in tokens if u in (x,y)or(kind=='field' and re.search('[\u3400-\u9fff]',u)and u in y)])
                    if score:top.append(dict(score=score,title=t['title'],id=t['source'],book=k,kind=SPEC['kinds'].get(k,'field'),code=code,label=label or'',url=b['url']+code if k=='nbs'else b['url'],asof=b.get('date',''),exact=exact))
        top.sort(key=lambda v:(-v['score'],-int(v['code'][:4])if v['book']=='nbs'else 0))
        snapshots=[]
        for t in selected:
            rec=db['samples'].get(t['source'])
            if f['column']and rec and f['column'] in rec['counts']:
                snapshots.append(dict(id=t['source'],url=rec['url'],label=rec['label'],asof=rec['date'],rows=rec['rows'],filled=rec['counts'][f['column']]))
        fields.append(dict(name=f['name'],column=f['column'],hits=top[:3],snapshots=snapshots))
    official_rows=base.evidence(identity_for(s),1)['campus']
    return dict(refs=refs,tables=tables[:6],fields=fields,campus=[dict(name=x['name'],url=x['url'],access=(x.get('requirement')or{}).get('text',''),
        until=x.get('until')or'',status=x.get('status')or'',asof=(x.get('requirement')or{}).get('asof',''))for x in official_rows])
def analyze(reply):
    z=parse(reply)
    return dict(plan=z,items=[dict(catalog=catalog(s),request=endpoint(s))for s in z['sources']])


# Public HTTP is opt-in and always derived from the plan. No auth, no supplied headers, no redirects.
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args):raise ValueError('来源要求跳转，请到官网确认。')

def _scalar(v):return ''if v is None or isinstance(v,(dict,list))else str(v).lower()if type(v)==bool else str(v)

def _wdi(data,s):
    if not isinstance(data,list)or len(data)<2 or not isinstance(data[0],dict)or not arr(data[1]):raise ValueError('接口未返回可核查记录。请查指标代码和年份。')
    rows={};names={};seen=set()
    for x in data[1]:
        if not isinstance(x,dict):raise ValueError('接口未返回数据表。')
        c,d=x.get('countryiso3code'),x.get('date')
        ind=(x.get('indicator')or{}).get('id')
        if not ind or not c or not d or ind not in {f['column']for f in s['fields']}or s['areas']and c not in s['areas']:raise ValueError('响应中的经济体或指标与请求不符。')
        if (c,d,ind)in seen:raise ValueError('同一经济体、年份与指标重复，不能自动透视。')
        seen.add((c,d,ind));names[ind]=str(x['indicator'].get('value')or'')
        rows.setdefault((c,d),dict(countryiso3code=c,date=str(d)))[ind]=_scalar(x.get('value'))
    columns=['countryiso3code','date',*names]
    return dict(columns=columns,rows=[[r.get(k,'')for k in columns]for r in rows.values()],warnings=[],evidence=dict(
        labels=names,partial=str(data[0].get('pages'))!='1'or str(data[0].get('total'))!=str(len(data[1])),
        note='接口按经济体和年份对齐，指标代码为透视后的列。覆盖范围含汇总经济体时须另筛。'))

def _flat(data):
    rows=arr(data)
    if isinstance(data,dict):
        if isinstance(data.get('results'),list):rows=data['results']
        elif isinstance(data.get('data'),list):rows=data['data']
        elif data.get('type')=='FeatureCollection':rows=[r.get('properties') if isinstance(r,dict)else None for r in arr(data.get('features'))]
    if not rows or not all(isinstance(r,dict)for r in rows):raise ValueError('响应不是记录列表。请导出表格后核对。')
    cols=list(dict.fromkeys(k for r in rows for k,v in r.items()if not isinstance(v,(list,dict))))
    if not cols or len(cols)>300 or len(cols)*len(rows)>1800000:raise ValueError('表格为空或过大，请先缩小范围。')
    return dict(columns=cols,rows=[[_scalar(r.get(k))for k in cols]for r in rows],warnings=[],evidence=dict(
        partial=True,note='仅检查响应内的平面字段。忽略嵌套对象和几何图形。',labels={}))

def parse_bytes(raw,q,s):
    if not 0<len(raw)<=MAX:raise ValueError('未读到文件或超过 8 MB，请导出小表后核对。')
    kind=q['type']
    if kind in ('csv','tsv','xlsx'):
        if kind=='xlsx':
            try:t=sheet._xlsx(raw,'')
            except Exception:raise ValueError('未能读取工作表，请选好表头后另存为 CSV。')from None
        else:
            text=raw.decode('utf-8-sig')
            if text.lstrip().startswith('<'):raise ValueError('收到网页，未读到数据表。请确认登录或下载入口。')
            t=sheet._delimited(text,'\t'if kind=='tsv'else',')
        t['evidence']=dict(labels={},partial=True,note='只查返回的前 2,000 条，不能代表全表。'if q['mode']=='socrata'else'仅核对此次返回的文件，未确认发布方是否另有分页或新版。')
        return t
    try:data=json.loads(raw.decode('utf-8-sig'),parse_int=str,parse_float=str,parse_constant=lambda _:None)
    except (UnicodeError,ValueError,RecursionError):raise ValueError('没有收到可读的结构化数据。')from None
    if kind=='catalog':
        domain=s['code'].lower().rstrip('/')
        opts=[]
        for x in arr(data.get('results')):
            r=x.get('resource',{})
            if x.get('metadata',{}).get('domain')==domain and re.fullmatch('[a-z0-9]{4}-[a-z0-9]{4}',r.get('id',''))and r.get('type')=='dataset':
                opts.append(dict(code=domain+'/'+r['id'],title=str(r.get('name'))[:210],columns=[k for k in arr(r.get('columns_field_name'))if isinstance(k,str)][:200]))
        if not opts:raise ValueError('目录中没有可直接试读的数据表。请换用原表或修正检索词。')
        return dict(options=opts[:3])
    return _wdi(data,s)if kind=='wdi'else _flat(data)

def obtain(s,confirmed_url):
    q=endpoint(s)
    if not q or not confirmed_url or confirmed_url!=q['url']:raise ValueError('请先核对预览地址。只接受完全相同的公开数据地址。')
    try:
        req=Request(confirmed_url,headers={'Accept-Encoding':'identity','User-Agent':'LuwenCourse/3.0 (+public data check)'},method='GET')
        with build_opener(NoRedirect()).open(req,timeout=25)as response:
            if response.status!=200 or response.geturl()!=confirmed_url:raise ValueError('未取得预览地址的正常响应。')
            if int(response.headers.get('Content-Length')or 0)>MAX:raise ValueError('文件超过 8 MB，请从来源导出小表。')
            data=response.read(MAX+1)
    except HTTPError as e:raise ValueError(f'来源返回 HTTP {e.code}，未取得可核查数据。')from None
    except (OSError,URLError):raise ValueError('未能读取公开数据，可能是网络或服务限制。可下载原表后核对。')from None
    try:t=parse_bytes(data,q,s)
    except (UnicodeError,TypeError,KeyError,AttributeError):raise ValueError('未收到可直接核查的表格。可导出原表核对。')from None
    t['origin']=dict(url=confirmed_url,at=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z'),sha256=hashlib.sha256(data).hexdigest(),bytes=len(data))
    return t

import math
def annual(v):
    h=re.fullmatch(r'([12][0-9]{3})(?:年|[-/]([01]?[0-9])(?:[-/]([0-3]?[0-9])(?:[ T](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?)?)?)?',v.strip(),re.ASCII)
    if not h:return ''
    try:datetime.date(int(h[1]),int(h[2]or 1),int(h[3]or 1))
    except ValueError:return ''
    return h[1]
def _num(x):return bool(sheet.NUMBER.fullmatch(x) and math.isfinite(float(x)))


def verify(table,s,edits=None):
    """Count only explicitly mapped fields and keys in the observed rows. Never emit the rows."""
    if s.get('blocked'):raise ValueError(s['blocked'])
    columns,rows=table['columns'],table['rows']
    if not rows or not columns:raise ValueError('没有可检查的数据行。')
    if len(columns)>300 or len(rows)>100000 or len(rows)*len(columns)>1800000:raise ValueError('表格超过本地检查上限。')
    a=edits or {}
    if not isinstance(a,dict)or set(a)-{'mapping','keys','time','optional'}:raise ValueError('核验选项无效。')
    shape=[dict(name=f['name']or f['column'],column=f['column'])for f in s['fields']]
    fields=sheet.preview(columns,shape)['fields']
    mapping=a.get('mapping',[])
    if not isinstance(mapping,list)or (mapping and len(mapping)!=len(shape)):raise ValueError('请逐项选择字段。')
    changes={fields[i]['column']:code for i,code in enumerate(mapping)if code and fields[i]['column']}
    for i,code in enumerate(mapping):
        if code=='':shape[i]['column']=''
    def link(k):return changes.get(k,k)
    keys=a.get('keys',list(map(link,s['keys'])))
    time=a.get('time',link(s['time']))
    if not isinstance(keys,list)or not all(isinstance(v,str)for v in keys)or not isinstance(time,str):raise ValueError('键或时间列无效。')
    where=[dict(column=link(c['column']),values=c['values'])for c in s['where']]
    area=link('countryiso3code')
    if s['areas']:where.append(dict(column=area,values=s['areas']))
    bad_scope=any(f['column']not in columns for f in where)or bool(time and time not in columns)or bool((s['start']or s['time'])and not time)
    invalid_key=len(keys)<len(s['keys'])or any(k not in columns for k in keys)
    numeric=[code for i,f in enumerate(s['fields'])if f['type']=='number'and(code:=(mapping[i]if mapping else fields[i]['actual']))]
    optional=a.get('optional',[bool(f.get('optional'))for f in s['fields']])
    if not isinstance(optional,list)or len(optional)!=len(s['fields'])or not all(type(v)==bool for v in optional):raise ValueError('请逐项核对字段是否必需。')
    alerts=[]
    if invalid_key:alerts.append('方案中的主键没有全部找到，不判断唯一行数。')
    if bad_scope:alerts.append('时期列或筛选条件未对上。只看表头，不把全表行数算作目标样本。')
    conditions=[]if bad_scope else [(columns.index(c['column']),set(c['values']))for c in where]
    scoped=[]if bad_scope else [r for r in rows if all(r[p].strip()in v for p,v in conditions)]
    ti=columns.index(time)if time in columns else -1
    year='__luwen_year__'if ti>=0 else ''
    if year and year in columns:raise ValueError('本表使用了内部保留列名，请改名。')
    normalized=[[*r,annual(r[ti])]for r in scoped]if year else scoped
    period=dict(start=s['start'],end=s['end'])if year and s['start']else{}
    if normalized:
        report=sheet.inspect(dict(columns=[*columns,year]if year else columns,rows=normalized,warnings=table.get('warnings',[])),shape,
            dict(keys=[]if invalid_key else keys,numeric=numeric,year=year,mapping=mapping,**period))
        if any(optional):
            original=report['fields'];req=[i for i in range(len(shape))if not optional[i]]
            names=[original[i]['actual']for i in req]
            report=sheet.inspect(dict(columns=[*columns,year]if year else columns,rows=normalized,warnings=table.get('warnings',[])),[shape[i]for i in req],
                dict(keys=[]if invalid_key else keys,numeric=[k for k in numeric if k in names],year=year,mapping=[mapping[i]for i in req]if mapping else[],**period))
            report['fields']=original
            if not req:alerts.append('没有必需的度量，请核对列的用途。')
        alerts.extend(report['issues']+report['warnings'])
    else:
        preview=sheet.inspect(dict(columns=columns,rows=rows[:1]),shape,dict(mapping=mapping))
        report=dict(scopedRows=0,complete=None,fields=[dict(f,valid=0,missing=0,numeric=0)for f in preview['fields']],period=None,completeGaps=None,duplicateKeys=None,badKeys=None)
        if not bad_scope:alerts.append('指定分类没有匹配的记录。')
    info=table.get('evidence')or dict(partial=True,note='只核对此次导入内容，来源与版本由使用者确认。',labels={})
    counts=Counter();valid=set();found=set();expected=s['areas']
    for row in normalized:
        if year and(not row[-1]or s['start']and not s['start']<=int(row[-1])<=s['end']):continue
        if expected and area in columns:found.add(row[columns.index(area)].strip())
        if report['complete']is None:continue
        parts=tuple(row[columns.index(k)].strip()for k in keys)
        if any(v.lower()in sheet.MISSING for v in parts):continue
        counts[parts]+=1
        if all(optional[i]or (v:=row[columns.index(f['actual'])].strip()).lower()not in sheet.MISSING and(s['fields'][i]['type']!='number'or _num(v))for i,f in enumerate(report['fields'])):valid.add(parts)
    valid={k for k in valid if counts[k]==1}
    if report['complete']is not None and len(valid)!=report['complete']:alerts.append('键有特殊值，不计算跨表交集。');valid.clear()
    if not bad_scope and expected and area in columns and set(expected)-found:alerts.append('要求的经济体没有全部出现。')
    if info['partial']:alerts.append('这次读到的记录不证明覆盖全量。')
    if not time:alerts.append('没有核定时间列。')
    panel=None
    if s['start']and len(keys)>1 and time and time in keys and report['complete']is not None and len(valid)==report['complete']:
        groups={};without=[k for k in keys if k!=time];n=s['end']-s['start']+1
        for row in normalized:
            if not row[-1]or not s['start']<=int(row[-1])<=s['end']:continue
            parts=tuple(row[columns.index(k)].strip()for k in keys)
            if any(v.lower()in sheet.MISSING for v in parts):continue
            key=tuple(row[columns.index(k)].strip()for k in without)
            years=groups.setdefault(key,Counter())
            if parts in valid:years[row[-1]]+=1
        panel=dict(objects=len(groups),objectKeys=without,years=n,covered=sum(len(g)==n for g in groups.values()),
                   multiple=sum(any(x>1 for x in g.values())for g in groups.values()),unitYears=sum(map(len,groups.values())))
        if panel['covered']<panel['objects']:alerts.append('部分已见对象未逐年取得完整记录。')
        if panel['multiple']:alerts.append('同一对象在一年内有多条记录，按年分析前须确定汇总方式。')
    elif s['start']and len(keys)>1:alerts.append('年份按全表统计，不能证明各对象逐年都有数据。')
    result=dict(origin=table.get('origin')or dict(local=True),rows=len(rows),scoped=None if bad_scope else report['scopedRows'],keys=keys,time=time,where=where,panel=panel,
        fields=[dict(f,optional=optional[i],label=str(info['labels'].get(f['actual'],'')))for i,f in enumerate(report['fields'])],complete=report['complete'],duplicateKeys=report['duplicateKeys'],
        badKeys=report['badKeys'],period=report['period'],gaps=report['completeGaps'],alerts=list(dict.fromkeys(alerts)),note=info['note'],partial=info['partial'] is True)
    return dict(result=result,valid=valid)

def overlap(a,b):
    if not a or not b:return None
    x,y=a['result'],b['result']
    if x['complete']is None or y['complete']is None or len(a['valid'])!=x['complete']or len(b['valid'])!=y['complete']or len(x['keys'])!=len(y['keys']):return None
    return dict(basis='ordered-key-text',left=x['complete'],right=y['complete'],shared=len(a['valid']&b['valid']))

def prepare(brief,draft,direction='',feedback=''):
    data=dict(brief=base._private_text(brief),direction=base._private_text(direction),draft=base._private_text(draft))
    if not data['brief']or not data['draft']:raise ValueError('需要任务与首稿。')
    if feedback:data['feedback']=base._private_text(feedback)
    return dict(system=SYSTEM,input=json.dumps(data,ensure_ascii=False,separators=(',',':')))
def handle(brief='',draft='',direction='',feedback='',proposal_json=''):
    if not proposal_json:return prepare(brief,draft,direction,feedback)
    return analyze(proposal_json)
def _at(z,index):
    if type(index)!=int or not 1<=index<=len(z['sources']):raise ValueError('请按顺序选择正确的表序号。')
    return z['sources'][index-1]
def read_public(proposal_json,index,confirmed_url,second_index=None,second_url=''):
    z=parse(proposal_json)
    sources=[(_at(z,index),confirmed_url)]
    if second_index is not None:
        if second_index==index:raise ValueError('请指定不同表。')
        sources.append((_at(z,second_index),second_url))
    if any((endpoint(s)or{}).get('url')!=url for s,url in sources):raise ValueError('请核对与上一步完全相同的公开地址。')
    audits=[]
    for s,url in sources:
        t=obtain(s,url)
        if 'options'in t:return dict(options=t['options'],origin=t['origin'])
        audits.append(verify(t,s))
    return dict(result=audits[0]['result'],second=audits[1]['result']if len(audits)>1 else None,overlap=overlap(*audits)if len(audits)>1 else None)

def main():
    import argparse,sys
    parser=argparse.ArgumentParser(description='鹭问 · 在本机核对来源。只输出列名与统计，默认离线。序号从 1 开始。')
    parser.add_argument('proposal',type=Path,help='核查提案 JSON 或网页导出结果')
    parser.add_argument('--index',type=int,default=1)
    parser.add_argument('--file',type=Path)
    parser.add_argument('--sheet',default='')
    parser.add_argument('--edits',type=Path,help='JSON，可用键为 mapping,keys,time,optional')
    parser.add_argument('--compare',type=Path,help='第二个本机文件')
    parser.add_argument('--second-index',type=int,default=2)
    parser.add_argument('--second-edits',type=Path)
    parser.add_argument('--confirm-url',help='只接受上一阶段预览的完整公开地址')
    a=parser.parse_args()
    try:
        obj=json.loads(a.proposal.read_text('utf-8-sig'))
        q=json.dumps(obj.get('plan',obj),ensure_ascii=False)
        if a.file:
            if a.confirm_url:raise ValueError('离线核对不能同时请求网络。')
            z=parse(q)
            def local(f,i,opts,tab=''):
                return verify(sheet.load(f,tab),_at(z,i),json.loads(opts.read_text('utf-8-sig'))if opts else None)
            left=local(a.file,a.index,a.edits,a.sheet)
            result=dict(result=left['result'])
            if a.compare:
                right=local(a.compare,a.second_index,a.second_edits)
                result.update(second=right['result'],overlap=overlap(left,right))
        elif a.confirm_url:result=read_public(q,a.index,a.confirm_url)
        else:result=analyze(q)
        print(json.dumps(result,ensure_ascii=False,indent=2))
    except (OSError,UnicodeError,json.JSONDecodeError,TypeError,AttributeError,KeyError):
        sys.exit('无法读取本机表或核查提案，请检查文件及格式。')
    except ValueError as e:sys.exit(str(e))
if __name__=='__main__':main()

