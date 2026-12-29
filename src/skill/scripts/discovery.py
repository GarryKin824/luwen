"""Local retrieval, question interpretation and batch access for the Luwen skill."""
from __future__ import annotations

import csv
from datetime import date
from functools import lru_cache
import io
import json
from pathlib import Path
import re
from statistics import mean
import unicodedata

import sourcing
from atlas_data import ASSETS, dataset, series, records, read, wdi_text, wdi_gap
from regions import match_domain,matching_tables
from public_data import available,items, list_places, query_data, export, page, TIMESETS, WEATHER


def norm(s):
    return " ".join(unicodedata.normalize("NFKC",str(s)).casefold().split())


def compact(s):
    return re.sub(r"[\s,，()、_.–—\-&/]","",norm(s))


def hit(text,term):
    if not term:
        return False
    if re.fullmatch("[a-z0-9]{1,5}",term):
        return bool(re.search(r"(?<![a-z0-9])"+re.escape(term)+r"(?![a-z0-9])",text))
    return term in text


@lru_cache(maxsize=1)
def index():
    return {v["id"]:v for v in dataset()["sources"]}


@lru_cache(maxsize=1)
def concepts():
    return {v["id"]:v for v in dataset()["concepts"]+dataset()["routing"]["paths"]}


def accept(obj,access):
    return (not access or access=="all" or access=="public" and obj["kind"]=="公开"
            or access=="campus" and obj["kind"]=="馆藏"
            or access=="trial" and obj.get("status")=="试用" and
            obj.get("until","9999")>=date.today().isoformat())


def base(s):
    return {k:s[k] for k in ("id","name","kind","url","direct","status","until","notes","scope") if s.get(k)}


def detect(q, entries, attrs):
    text=norm(q)
    found=[]
    for item in entries:
        words=sorted({norm(w) for w in attrs(item) if w and len(w)>1},key=lambda w:(-len(w),w))
        for word in words:
            if hit(text,word):
                found.append((text.index(word),word,item))
                break
    result=[]
    for pos,word,item in sorted(found,key=lambda x:(-len(x[1]),x[0])):
        if not any(p<=pos and pos+len(word)<=p+len(w) for p,w,_ in result):
            result.append((pos,word,item))
    return [i for pos,word,i in sorted(result,key=lambda x:x[0])]


def tool_fit(sid,kind):
    choices=dataset()["tools"].get(sid,{}).get("options",[])
    return not kind or any(norm(kind) in [norm(k) for k in c["types"]] for c in choices)


def related(q,field):
    paths=sourcing.path_hits(q,q)
    eligible=[t for t in dataset()["concepts"] if sourcing.eligible(t,q,q)]
    found=detect(q,eligible,lambda t:[t["label"],*t["words"]])
    found.extend(t for t in eligible if t not in found and sourcing.signal(t,norm(q),q))
    return sourcing.distinct([t for t in paths+found
                              if not field or t["subject"]==field])



def actual_grain(text):
    groups=[('hour',r'每小时|按小时|逐小时|小时级|hourly'),
            ('day',r'逐日|每天|每个交易日|日频|每日|按日|日度|daily'),
            ('week',r'按周|周度|每周|周频|weekly'),
            ('quarter',r'季度|按季|季频|quarterly'),
            ('month',r'每个?月|各月|按月|月频|月度|月表|月报|月值|月均|月[降气雨]|逐月|年[—-]月|淡旺季|monthly'),
            ('year',r'年度|逐年|按年|每年|年频|annual')]
    return next((k for k,p in groups if re.search(p,text,re.I)),'')


def material_hits(q):
    """Score published fields separately from named databases. No permission is inferred."""
    db=dataset()
    result={}
    text=compact(q)
    times=parse_query(q)
    if not text or len(text)>1000:return result
    if re.search(sourcing.policy()["library"],q) and (re.search(db['terms']['xm'],q) or not re.search(db['terms']['other'],q)):
        result["xm-book"]=(135,"厦门年鉴 · 表 9-13 · 公共图书馆藏书，仅覆盖厦门市，需核对纸质与电子图书口径。")
    if re.search(db['terms']['xm'],q) and not re.search(db['terms']['other'],q):
        grain=actual_grain(q)
        rules={a:(b,c) for a,b,c in db['terms']['city']}
        for code,table in db['local']['city'].items():
            freq='month' if table['dimension']=='月份' else 'year'
            label=table['name']
            pattern,deny=rules.get(code,('(?!)','(?!)'))
            if re.search(deny,q) and (not grain or grain==freq):continue
            if code in ('college','xmu') and not re.search(db['terms']['studentCount'],q):continue
            cols=[s for s in table['columns'] if len(s)>=2 and not re.fullmatch('全市|市区|其它|其他|岛内|岛外|思明|湖里|海沧|集美|翔安|同安',s)]
            names=[label,*cols]
            if freq=='month':names.append(re.sub(r'^(?:岛内|全市)?月均?','',label))
            if not (re.search(pattern,q) or any(compact(s) in text.replace('降水','降雨') for s in names)):continue
            years=[int(db['date'][:4])-1] if freq=='month' else [r[0]for r in table['rows']]
            ok=(not grain or freq==grain) and not any(y and not years[0]<=y<=years[-1] for y in times)
            sid='xm-book' if table.get('tid') else 'xm-tour'
            desc=('原表' if ok else '仅供对照，所需时间口径不匹配')+' · '+label+' · '+str(years[0])+'–'+str(years[-1])+' · '+table['dimension']
            result[sid]=max(result.get(sid,(0,'')),(140 if ok else 9,desc))
    if len(text)>=4 and len(text)<=22:
        for sid,r in index().items():
            name=re.sub(r'(?:19|20)\d{2}(?:年|版)?$','',compact(r['name']))
            if len(text)<len(name)<=len(text)+12 and any(name.startswith(text[:i]) and name.endswith(text[i:]) for i in range(2,len(text)-1)):
                result.setdefault(sid,(93,'刊名简称'))
    import retrieval
    import registry
    if len(text)>=3:
        for f in retrieval.lookup_terms([q],None,times,14):
            if f['score']<71 or not registry.allowed(f['source'],dict(name=q,terms=[],measure=''),q,times):continue
            if f['source'] not in result:
                result[f['source']]=(148 if f['score']>=95 else 91, '字段目录 · '+f['code']+' · '+f['label'])
    return result


def source_hits(q,access="all",field=None,exclude=(),kind=None):
    query=norm(q)
    terms=query.split()
    ranked=[]
    found={}
    fields={i for t in concepts().values() if t["subject"]==field for i in t["sources"]} if field else None
    import registry
    identities=sourcing.parent_sources(query)
    limits=sourcing.restrictions(query)
    years=parse_query(query)
    variable=dict(name=query,measure='',terms=[])
    standalone=identities and re.fullmatch("[a-z0-9_-]+",query)
    for t in related(q,field):
        for i,sid in enumerate(t["sources"]):
            found.setdefault(sid,(32-i,t["label"]))
    published=material_hits(query)
    requested=actual_grain(query)
    granularity=('hour','day','week','month','quarter','year')
    table_index={r['source']:r for r in dataset()['routing'].get('tables',[])}
    for sid,s in index().items():
        if ((fields is not None and sid not in fields) or sid in exclude or
            (standalone and sid not in identities) or
            not accept(s,access) or not tool_fit(sid,kind)):
            continue
        words=[norm(w) for w in [sid,s["name"],s.get("full",""),*s["tags"]]]
        main=" ".join(words)
        detail=norm(" ".join([main,sourcing.positive(s["scope"]),s["subject"]]))
        score,why=found.get(sid,(0,""))
        freq=table_index.get(sid,{}).get('frequency')
        if requested and freq in granularity and query not in words and sid not in identities and granularity.index(freq)>granularity.index(requested):
            continue
        if not query:
            score,why=2,"目录"
        elif sid in identities or query in words:
            score,why=170,"名称或别名"
        elif all(hit(main,w) for w in terms):
            score,why=120,"库名"
        elif all(hit(detail,w) for w in terms):
            score,why=70,"收录范围"
        elif len(compact(query))>=5 and compact(query) in compact(main):
            score,why=46,"相近名称"
        if sid in published and published[sid][0]>score:score,why=published[sid]
        if score:
            if query and sid not in identities and (not sourcing.permitted(sid,limits) or not sourcing.fits(sid,variable,query)
                    or not registry.allowed(sid,variable,query,years)):
                continue
            if s.get('status')=='正式':
                score+=1
            if (sid=="13543612" and query in ("知网","cnki","中国知网") or
                    sid=="13543632" and query in ("wos","web of science")):
                score+=40
            ranked.append((-score,norm(s["name"]),sid,why))
    return [(sid,why) for _,_,sid,why in sorted(ranked)]


def details(sid):
    if sid not in index():
        raise ValueError("没有该来源")
    return {"source":index()[sid], "concepts":[t["label"] for t in concepts().values() if sid in t["sources"]],
            "tools":dataset()["tools"].get(sid)}


def tools_for(query="",kind=None,limit=8,include_archived=False,access="all"):
    q=norm(query)
    tools=dataset()["tools"]
    ordered=[k for k,why in source_hits(query,access=access)]
    exact=[sid for sid in ordered if q==sid or q==norm(index()[sid]["name"])]
    if exact:
        ordered=exact
    more=[k for k,row in tools.items() if k not in ordered and accept(index()[k],access)
          and not exact and q and any(hit(norm(c['name']),q) for c in row["options"])]
    result=[]
    for sid in ordered+more:
        if sid not in tools:
            continue
        matches=[c for c in tools[sid]["options"] if not kind or norm(kind) in [norm(k) for k in c["types"]]]
        if matches:
            result.append(dict(source=base(index()[sid]),checked=tools[sid]["checked"],options=matches))
    if include_archived and access=="all":
        for row in records("archived_tools"):
            if q and not hit(norm(row["title"]+" "+row["source_id"]),q):
                continue
            matches=[c for c in row["candidates"] if not kind or norm(kind) in norm(c["kind"])]
            if matches:
                result.append(dict(source=dict(id=row["source_id"],name=row["title"],kind="本期目录未列"),
                                   checked=row["checked_on"],options=matches))
    return dict(count=len(result),results=result[:limit],
                note="工具、模块、下载权限和配额分别判断。仅有文档的选项未通过运行验证。")


def changes():
    return json.loads(read(ASSETS/"changes.json"))|{"note":"按目录编号比对。同名入口可能换号，未列不等于停订。"}


def parse_query(q):
    text=norm(q)
    years=[int(i) for i in re.findall(r"(?<!\d)(?:18|19|20|21)\d{2}(?!\d)",text)]
    lo=years[0] if years else None
    hi=years[1] if len(years)>1 else lo
    if len(years)==1 and re.search(r"以来|年后|年起|以后|至今",text):
        hi=None
    if not years:
        value=r"([1-9][0-9]?|[一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])"
        flat=re.sub(r"\s+","",text)
        m=re.search(r"(?:最近|近|过去|这|前|此前)的?"+value+"年",flat)
        if not m:
            m=re.search(r"(?<![0-9一二三四五六七八九十百千万零])"+value+"年内",flat)
            if m and re.search(r"(?:后|起|之后的|毕业|入学|上市|出生|发病|入职|成立)$",flat[:m.start()]):return None,None
        if m:
            raw=m[1].replace("两","二")
            digits="零一二三四五六七八九"
            a,_,b=raw.partition("十")
            span=int(raw) if raw.isdigit() else (digits.index(a) if not _ else (digits.index(a) if a else 1)*10+(digits.index(b) if b else 0))
            y=max(date.today().year,int(dataset()['date'][:4]))
            if re.search(r"(?:未来|今后|接下来|往后)的?$",flat[:m.start()]):return y+1,y+span
            return y-span,y-1
    return lo,hi


def guide(t,access,exclude):
    src=[base(index()[k]) for k in t["sources"] if k not in exclude and accept(index()[k],access)]
    return dict(id=t["id"],concept=t["label"],measure=t.get("metric",t["label"]),hint=t.get("hint"),
                candidates=src,needs_data=not src)


def explore(query="",field=None,access="all",limit=5,exclude=()):
    if not query and not field:
        raise ValueError("请提供研究问题或学科")
    if field and field not in {t['subject'] for t in concepts().values()}:
        raise ValueError("请用 fields 查看学科名称")
    eligible=[t for t in concepts().values() if not field or t["subject"]==field]
    relevant=related(query,field) if query else eligible
    if len(relevant)>1:
        relevant=[t for t in relevant if t["id"]!="sci-paper"]
    tags={"rd-cfps":["CFPS"],"rd-charls":["CHARLS"],"rd-pisa":["PISA"],"rd-cgss":["CGSS"],
          "rd-chfs":["CHFS"],"rd-pubmed":["PubMed"],"tech-oa":["OpenAlex"],
          "tech-cr":["Crossref"],"geo-ghcn":["GHCN"],"archive-art":["MoMA"]}
    mentioned=detect(query,index().values(),lambda s:[s["name"],*tags.get(s["id"],[]),
                      *(w for w in s["tags"] if re.fullmatch("[A-Z0-9]{3,12}|知网|国泰安|北大法宝|国家统计局|世界银行",w))])
    identities=sourcing.resolve(query)
    if identities:
        mentioned=[index()[sid] for sid in identities]
    literal=[base(s) for s in mentioned if s["id"] not in exclude and accept(s,access)]
    direct=[base(index()[k]) for k,w in source_hits(query,access,field,exclude)[:limit]]
    best=[guide(t,access,exclude) for t in relevant[:limit]]
    # Reuse the plan's geographic and date restrictions for a free-text wish.
    import field_check, registry
    ctx=field_check.context(dict(question=query,unit="",variables=[]))
    limits=sourcing.restrictions(query)
    variable=dict(name=query,measure="",terms=[])
    rules=dataset()["routing"]
    def relevant_source(s):
        return (field_check.allowed(s["id"],ctx) and sourcing.permitted(s["id"],limits)
                and sourcing.fits(s["id"],variable,query)
                and registry.allowed(s["id"],variable,query,ctx["years"])
                and (not s.get("until") or s["until"]>=date.today().isoformat())
                and sourcing.eligible(rules["sourceGuards"].get(s["id"],{}),query,query))
    literal=[s for s in literal if relevant_source(s)]
    direct=[s for s in direct if relevant_source(s)]
    for t in best:
        t["candidates"]=[s for s in t["candidates"] if relevant_source(s)]
        t["needs_data"]=not t["candidates"]
    if re.search(dataset()["terms"]["schoolStudy"],query):
        for t in best:
            t["candidates"]=[s for s in t["candidates"] if s["id"]!="student-study"]
            t["needs_data"]=not t["candidates"]
        direct=[s for s in direct if s["id"]!="student-study"]
    if re.search("大学生|本科生|研究生|高校学生",query):
        direct=[s for s in direct if s["id"]!="rd-pisa"]
        for t in best:
            t["candidates"]=[s for s in t["candidates"] if s["id"]!="rd-pisa"]
            t["needs_data"]=not t["candidates"]
            if t["id"]=="rd-pisa-score":
                t.update(candidates=[],needs_data=True,hint="PISA 以 15 岁左右在校生为主。需要大学生本人的成绩记录或专门调查。")
    if query:
        variable={"name":"","measure":query,"terms":[]}
        for t in best:
            checks=sourcing.evidence(variable,[concepts()[t["id"]]],query,ctx["years"])
            by_id={row["id"]:row for row in t["candidates"]}
            checks=[check for check in checks if check["source"] in by_id]
            if checks:
                t["field_check"]=checks[0]
                for check in checks[1:]:
                    by_id[check["source"]]["field_check"]=check
                order=dict.fromkeys([p["source"] for p in checks]+list(by_id))
                t["candidates"]=[by_id[sid] for sid in order]
    tables=matching_tables(norm(query)) if actual_grain(query) not in ("day","hour","week") and "xm-book" not in exclude and sourcing.permitted("xm-book",limits) and access in ("all","public") else []
    if not tables and not re.search(dataset()['terms']['other'],query) and sourcing.match(sourcing.policy()["library"],query) and any(s['id']=='xm-book' for s in direct):
        table=dataset()['local']['city']['books']
        tables=[dict(id=table['tid'],title='厦门市 · '+table['name']+'（仅覆盖厦门，需另核纸质与电子图书口径）',url=dataset()['local']['base']+table['tid']+'.html')]
    return dict(mentioned=literal[:limit],items=best,other_sources=direct,tables=tables,
                snapshot=dataset()["date"],range_hint=parse_query(query))


def direct_data(q,start=None,end=None):
    text=norm(q)
    parsed=parse_query(text)
    start=start if start is not None else parsed[0]
    end=end if end is not None else parsed[1]
    if start is not None and end is not None and start>end:
        raise ValueError('年份顺序有误')
    local=match_domain(text,start,end)
    grain=actual_grain(text)
    if local and local.get('dataset')=='xiamen':
        t=dataset()['local']['city'][local['measure']]
        if grain and grain!=('month' if t['dimension']=='月份' else 'year'):return None
    if local and local.get('measure')=='books' and re.search('纸质|电子书|纸本|电子图书',text):
        return None
    if local:return local
    if grain and grain!='year':return None
    rules=dataset()["terms"]
    if re.search("论文摘要|数据库|从哪找|数据源|哪个库|研究方法|文献综述|作者|期刊",text):
        return None
    if re.search("厦门|鹭岛|xiamen",text) and not re.search(rules["other"],text) and not re.search("预报|小时|厦门和|福州|泉州|北京|上海|台风|海温|每月|哪个月|逐月|各月|按月|月份|哪些月|影响|导致|为什么|相关|关系|压力|原因",text):
        if re.search(rules["cause"],text) or (re.search("降水|雨量|降雨|下雨",text) and re.search("气温|温度",text)):
            return None
        if re.search("海平面|验潮",text):
            return dict(dataset="sea",start=start,end=end)
        if re.search("气温|高温|夏天|夏季|天气|炎热|雨量|雨天|降雨|降水|下雨|变热|变暖|更热|暴雨|雨日",text):
            mode=("wet" if re.search("暴雨|雨日|雨天|下雨天",text) else "mm" if re.search("雨|降水",text) else
                  "hot" if re.search("高温|最高气温",text) else "warm" if re.search("夏|天数|达到|超过",text) else "avg")
            m=re.search(r"(\d{1,2}(?:[.]\d+)?)\s*(度|°c|毫米|mm)",text)
            return dict(dataset="weather",mode=mode,threshold=float(m[1]) if m else 50 if "暴雨" in text else None,
                        start=start or 1981,end=end or 2024)
    if re.search("moma|纽约现代艺术博物馆",text) and not re.search("作者|艺术家|国籍|性别|创作",text):
        return dict(dataset="museum",start=start or 2016,end=end)
    if re.search("系外行星|exoplanet",text) and not re.search("质量|轨道|半径|宜居|距离|生命",text):
        return dict(dataset="planet",start=start or 2016,end=end)
    region_text=re.sub(rules["wdi"]["urbanLabel"],"城镇",text)
    if re.search(sourcing.policy()["region"],region_text,re.I) or re.search(rules["unmatchedScope"],region_text) or re.search(rules["xm"],text) or re.search("厦门|各省|城市间|城市的|各市|地级市|市级|省份|省级|省会|北京|上海|广州|福建|浙江|广东|省的|市的|个体|本科|大学生|学生|受访者|公司|企业|家庭|居民|问卷|小时|日度|季度|每月|生育意愿",text):
        return None
    if wdi_gap(text):
        return None
    target=wdi_text(text)
    ids=[i["id"] for i in detect(target,dataset()["measures"],
         lambda m:[wdi_text(w) for w in [m["label"],m["original"],m["id"],*m["words"]]])]
    if re.search("寿命|活得.{0,2}[长久]|长寿",text):
        female=bool(re.search("女性|女生|女人|男女|女的|男性.*女",text))
        male=bool(re.search("男性|男生|男人|男女|男的|女性.*男",text))
        if female or male:
            ids=(["SP.DYN.LE00.FE.IN"] if female else [])+(["SP.DYN.LE00.MA.IN"] if male else [])
    if not ids and re.search("人口",target) and not re.search("户籍|密度|老龄|年龄|流动|城乡|外来|性别|教育|迁|出生|素质|结构|青少年|就业|失业|占比|比重|比例|城镇|城市|岁",target):
        ids=["SP.POP.TOTL"]
    if not ids or (len(ids)==1 and re.search(rules["cause"],text) and not re.search("为什么|原因",text)):
        return None
    text=re.sub("国内生产总值|世界银行|world bank"," ",text)
    for short,long in (("中美","中国和美国"),("中日","中国和日本"),("中韩","中国和韩国"),("日韩","日本和韩国"),("中印","中国和印度")):
        text=text.replace(short,long)
    loc=detect(text.replace('中国香港','香港').replace('中国澳门','澳门'),list(dataset()["countries"]),
                 lambda k:[k,dataset()["countries"][k],dataset()["english"][k],
                           *{"CHN":["我国","国内","全国"],"WLD":["全球"],"HKG":["香港"],"MAC":["澳门"]}.get(k,[])])
    if len(loc)==2:
        def country(k):
            return "(?:"+re.escape(dataset()["countries"][k])+"|"+k+")"
        if re.search(country(loc[1])+rules["wdi"]["minus"]+country(loc[0]),target,re.I):
            loc.reverse()
    cross=bool(re.search("各国|各经济体|哪些国家|国家越|跨国|越.*越|世界上|国家之间|最多的国家|全球.*(?:相关|关联|关系)",text))
    if cross and loc==["WLD"]:
        loc=[]
    if not loc and not cross:
        return {"dataset":"world","indicators":ids,"countries":[],"start":start,"end":end,"needs_location":True}
    if cross and not loc:
        loc=["ALL"]
        if end is None:
            targets=series()["world"]["series"]
            end=next((yr for yr in range(2025,1959,-1)
                     if sum(all(k in targets[m]["data"] and targets[m]["data"][k][yr-1960] is not None for m in ids)
                            for k in dataset()["countries"] if k!="WLD")>=60),2023)
        start=start or end
    return dict(dataset="world",indicators=ids,countries=loc,start=start or 1990,end=end)


def wish(query,limit=5,access="all",exclude=(),start=None,end=None):
    if not query.strip() or len(query)>12000:
        raise ValueError("问题长度应为 1 到 12000 字符。")
    result=explore(query,access=access,limit=limit,exclude=exclude)
    import registry
    result["source_guide"]=registry.suggest(query,[start,end] if start or end else parse_query(query),
        lambda k:k not in exclude and accept(index()[k],access) and
        (not index()[k].get("until") or index()[k]["until"]>=date.today().isoformat()))
    request=direct_data(query,start,end)
    if request and re.search(dataset()["fieldEvidence"]["summaries"].get(request.get("dataset"),"(?!)"),query,re.I):
        request=None
    if request and request.get("dataset")=="world" and "ext-world-bank-wdi" in exclude:
        request=None
    if request and request.get("dataset")=="xiamen" and any(("xm-tour" if k=="visits" else "xm-book") in exclude for k in (request["measure"],request.get("compare")) if k):
        request=None
    if request and request.get("dataset")!="world" and {"student":"student-study","weather":"geo-ghcn","planet":"tech-nasa","sea":"geo-psmsl","museum":"archive-art"}.get(request["dataset"]) in exclude:
        request=None
    if request:
        from study import source_ids
        limits=sourcing.restrictions(query)
        if any(not sourcing.permitted(sid,limits) for sid in source_ids(request)):
            request=None
    if request and access in ("all","public"):
        request={k:v for k,v in request.items() if v is not None}
        result["request"]=request
        if not request.get('needs_location'):
            try:
                data=query_data(**request)
                result["observations"]=page(data,limit=80)
            except ValueError as e:
                result["gap"]=str(e)
        else:
            result["gap"]="未指明经济体。可比较各地或询问用户，不要默替为某个地区。"
    elif not request and wdi_gap(query) and re.search("世界银行|wdi|国家|各国|跨国|两国|哪国",query,re.I):
        result["gap"]=wdi_gap(query)
    result["hint"]="先核对变量定义和样本范围。观测不覆盖愿望时只描述能回答的部分。"
    return result


COMMANDS={"wish","explore","fields","indicators","countries","changes","tools","batch","paper","headers","trial"}


def add_commands(sub):
    sub.add_parser("fields",help="列出学科、数据版本与可用数据集。")
    sub.add_parser("changes",help="馆方目录与上一快照的差异。")
    for key in ("countries","indicators"):
        p=sub.add_parser(key,help="列出世界银行经济体或指标代码。")
        p.add_argument("query",nargs="?",default="")
    for name,helptext in [
            ("wish","从一句话发现资料并读取匹配的公开统计。"),("explore","按学科、概念和访问方式寻找数据。"),
            ("paper","从论文片段识别来源和概念。"),("headers","仅从列名建议指标和相关来源。"),
            ("trial","按概念或来源 ID 核对备选。"),("tools","查 MCP、API、SDK、Skill、CLI 和导出方式。")]:
        p=sub.add_parser(name,help=helptext)
        p.add_argument("--limit",type=int,default=6)
        p.add_argument("--access",choices=("all","public","campus","trial"),default="all")
        if name in ("paper","headers"):
            g=p.add_mutually_exclusive_group(required=True)
            g.add_argument("--text")
            g.add_argument("--file",type=Path)
        else:
            p.add_argument("query",nargs="?" if name in ("tools","explore") else None,default="")
        if name=="tools":
            p.add_argument("--kind",help="例如 MCP、API、SDK、Skill、CLI")
            p.add_argument("--archived",action="store_true",help="包括历史记录")
        else:
            p.add_argument("--exclude",action="append",default=[])
        if name=="explore":
            p.add_argument("--field")
        if name in ("wish","trial"):
            p.add_argument("--start",type=int)
            p.add_argument("--end",type=int)
    p=sub.add_parser("batch",help="批量读取内置数据，可导出 CSV、JSON。")
    p.add_argument("dataset",choices=TIMESETS)
    p.add_argument("--countries")
    p.add_argument("--indicators")
    p.add_argument("--start",type=int)
    p.add_argument("--end",type=int)
    p.add_argument("--mode",choices=list(WEATHER))
    p.add_argument("--compare",choices=list(available()["xiamen"]))
    p.add_argument("--measure",choices=list(available()["xiamen"]))
    p.add_argument("--course",choices=list(available()["student"]["course"]))
    p.add_argument("--feature",choices=list(available()["student"]["feature"]))
    p.add_argument("--threshold",type=float)
    p.add_argument("--live",action="store_true",help="仅 world。按代码向世界银行请求数据。")
    p.add_argument("--out",type=Path,help="指定新 CSV 或 JSON 文件，写入全部筛选行。")
    p.add_argument("--offset",type=int,default=0)
    p.add_argument("--limit",type=int,default=100,help="仅限输出到终端的行数，最大 500。")


def trial(item,access="all",exclude=(),start=None,end=None):
    if start and end and start>end:
        raise ValueError("年份范围有误。")
    if item in index():
        if item in exclude or not accept(index()[item],access):
            return {"excluded":True}
        return details(item)
    if item not in concepts():
        raise ValueError("请检查概念 ID 或来源 ID")
    t=concepts()[item]
    result=guide(t,access,exclude)
    if t.get("bounds") and result["candidates"] and result["candidates"][0]["id"]==t["sources"][0]:
        lo,hi=t["bounds"]
        result.update(first_source_window=[lo,hi],conflict=bool(start and lo and start<lo or end and hi and end>hi))
    else:
        result["conflict"]=None
    return result


def fields():
    return dict(subjects=sorted({t["subject"] for t in concepts().values()}),**available(),
                snapshot=json.loads(read(ASSETS/"snapshot.json")))


def run(a):
    cmd=a.command
    if hasattr(a,"limit") and not 1<=a.limit<=500:
        raise ValueError("limit 必须在 1–500 之间。")
    if cmd=="fields":
        return fields()
    if cmd=="changes":
        return changes()
    if cmd=="countries":
        return list_places(a.query)
    if cmd=="indicators":
        return items(a.query)
    if cmd=="batch":
        if a.out and a.offset:
            raise ValueError("--out 输出全表，不能与 --offset 同用。")
        table=query_data(a.dataset,a.countries,a.indicators,a.start,a.end,a.mode,a.threshold,a.live,measure=a.measure,course=a.course,feature=a.feature,compare=a.compare)
        return export(table,a.out) if a.out else page(table,a.limit,a.offset)
    if cmd=="tools":
        return tools_for(a.query,a.kind,a.limit,a.archived,a.access)
    if cmd=="trial":
        return trial(a.query,a.access,a.exclude,a.start,a.end)
    if cmd in ("headers","paper"):
        if a.file:
            with a.file.open(encoding="utf-8-sig",newline="") as f:
                q=f.readline(12001) if cmd=="headers" else f.read(12001)
        else:
            q=a.text or ""
        if cmd=="headers":
            q=q.splitlines()[0] if q else ""
        if len(q)>12000:
            raise ValueError("长度超过 12000 字符。请选取相关片段。")
        return explore(q,access=a.access,limit=a.limit,exclude=a.exclude)
    if cmd=="wish":
        return wish(a.query,a.limit,a.access,a.exclude,a.start,a.end)
    return explore(a.query,a.field,a.access,a.limit,a.exclude)
