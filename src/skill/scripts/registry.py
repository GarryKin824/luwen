"""Decide which table, if any, supports each *raw* measurement.

Four separate steps, shared with web/src/registry.js: eligibility, independent
retrieval, field binding and evidence ranking. The host may nominate sources and
columns, but cannot declare evidence, URLs, access or sample size.
"""
from __future__ import annotations
from collections import Counter
from functools import lru_cache
import re

import retrieval as meta
from probe import snapshot
from sourcing import norm, match, key, resolve, incompatible_field, restrictions, permitted, contains


@lru_cache(maxsize=1)
def index():
    data=meta.routing()
    result={}
    for table in data["tables"]:
        names={key(k) for k in table.get("aliases",[])+[table["title"],table["source"]]}
        lookup={}
        for b in table.get("books",[]):
            for code,label in data["books"][b]["fields"].items():
                lookup[norm(code)]=(code,b,label)
        result[table["source"]]=(table,lookup,names)
    return result


@lru_cache(maxsize=1)
def generic_set():
    return set(meta.policy()["generic"])


def generic(term):
    return norm(term) in generic_set()


def cohort(variables):
    """Only identifiers may borrow a table identity, never an outcome."""
    return Counter(s for v in variables if v.get("mode") not in ("manual","collect")
                   for s in set(s for name in v.get("databases",[]) for s in resolve(name)))


def named(t,names,db):
    for i,proposal in enumerate(db):
        p=key(proposal)
        clean=re.sub(r"(?:database|catalog|dataset|api|数据库|数据集)$","",p)
        if p in names or clean in names or t["source"] in resolve(proposal):
            return 1+i
    return 0


def admissible(t,scope,years):
    if match(t.get("avoid"),scope) or t.get("stop") and not match(t["stop"],scope):
        return False
    if t.get("wave") and not any(years) and t.get("end",9999)<max(
            (x[0]["end"] for x in index().values() if x[0].get("wave")),default=0):
        return False
    return not any(y and (t.get("start",0)>y or y>t.get("end",9999)) for y in years)


def allowed(sid,v,context,years):
    table=index().get(sid)
    if not table:
        return True
    t=table[0]
    return admissible(t,context,years) and meta.compatible(t,meta.dimensions(v,context))


def rules_for(t,name,body):
    for title in (True,False):
        for rule in t.get("rules",[]):
            codes,positive,negative,required=(rule+["",""])[:4]
            if match(positive,name if title else body) and not match(negative,body) and (not required or match(required,body)):
                return codes.split("+"),title
    return [],False


def declarations(v):
    # English words lifted from prose and numbers without an explicit code
    # marker are *not* field declarations.
    body=v["measure"]
    coded=re.findall(r"(?<![A-Za-z0-9_])(?:[A-Za-z][A-Za-z0-9]*[._][A-Za-z0-9_.]*[A-Za-z0-9])(?![A-Za-z0-9_])",body)
    coded+=re.findall(r"(?:元素|element|指标|代码|code)[^0-9]{0,9}([0-9]{3,6})(?![0-9])",body,re.I)
    if v.get("columns"):
        coded=[c for c in coded if c.count(".")>=2 or c.isdigit()]
    proposed=v.get("columns",[])
    coded=[c for c in coded if norm(c)!=norm(v["name"])]
    return list(dict.fromkeys(norm(c) for c in [*proposed,*coded] if c))


def equivalents(k,lookup):
    if k in lookup:
        return lookup[k][0]
    for name,aliases in meta.policy()["aliases"].items():
        values=[name,*(norm(a) for a in aliases)]
        if k in values:
            options=list(dict.fromkeys(lookup[a][0] for a in values if a in lookup))
            if len(options)==1:
                return options[0]
    return None


def expand_fields(fields,t,lookup):
    """Expand only ranges whose entire series exists in the same codebook."""
    out=[]
    for c in fields:
        end=t.get("ranges",{}).get(c)
        if end:
            n=int(re.search(r"\d+",end)[0])
            series=[re.sub(r"\d+",str(i),c,count=1) for i in range(1,n+1)]
            if all(norm(x) in lookup for x in series):
                out.extend(series)
                continue
        out.append(c)
    return list(dict.fromkeys(out))


def evidence(t,lookup,fields,missing,body,hit):
    sid=t["source"]
    info=dict(source=sid,table=t["title"],join=t["join"],note=t.get("note",""),status="unchecked")
    parts=[]
    for code in fields:
        c,b,label=lookup[norm(code)]
        title=meta.routing()["books"][b].get("translations",{}).get(c) or label
        parts.append(dict(code=c,label=title or c,proof=meta.link(b,c),status="columns",
                          note=title or "原表列名。核对单位、时期及实际样本。"))
    if parts:
        code=" + ".join(fields)
        for begin,end in t.get("ranges",{}).items():
            seq=expand_fields([begin],t,lookup)
            if len(seq)>1:
                code=code.replace(" + ".join(seq),begin+"–"+end)
        info.update(status="columns",code=code,parts=parts,proof=parts[0]["proof"])
        for field in fields:
            b=lookup[norm(field)][1]
            template=meta.policy()["dataLinks"].get(b)
            if template and re.fullmatch(r"[A-Za-z0-9_.-]+",field) and not ".." in field:
                info.setdefault("records",[]).append(dict(code=field,url=template[0]+field+template[1]))
        if len(parts)==1 and meta.kind(lookup[norm(fields[0])][1])=="indicator" and lookup[norm(fields[0])][1] in meta.policy()["links"]:
            info["url"]=info["proof"]
        if len(parts)==1 and parts[0]["label"]!=fields[0]:
            info["note"]=parts[0]["label"]+"。"+info["note"]
        if missing:
            info.update(status="incomplete",unmatched=missing,warning="待核对输入："+'、'.join(missing[:3]))
        if sample:=snapshot(sid,fields):
            info["probe"]=sample
    elif hit:
        # A label hit is a path into the dictionary, not a verified variable.
        info.update(status="documented",reference=hit["code"],proof=hit["proof"],
                    note="目录条目 "+hit["code"]+" · "+hit["label"]+"。"+info["note"])
        if hit["kind"]=="index":
            info["url"]=hit["proof"]
    else:
        for pattern,ref,note,url in t.get("data",[]):
            if match(pattern,body):
                info.update(status="documented",table=t["title"]+" · "+ref,note=note+" "+info["note"],proof=url)
                break
    return info


def collect(v,context,years=(),support=None):
    if v.get("mode") in ("manual","collect"):
        return []
    p=meta.policy()
    w=p["weights"]
    support=support or {}
    name=v["name"]
    body=name+' '+v["measure"]
    ids=declarations(v)
    raw=v.get("terms",[])
    db=v.get("databases",[])
    level,freq=meta.dimensions(v,context)
    bind=v.get("role")=="id" or generic(name) or match(p["binding"],name)
    terms=[a for a in [name,*raw,*v.get('columns',[])] if not generic(a)]
    anchor={}
    for sid,(t,lookup,names) in index().items():
        if not admissible(t,context,years) or not meta.compatible(t,(level,freq)):
            continue
        position=named(t,names,db)
        focus=match(t['match'],body)
        subject=match(t['match'],context)
        exact=any(i in lookup and not generic(i) and not i.isdigit() and len(i)>=4 and re.search(r'[._]',i) for i in ids)
        shared=bind and support.get(sid,0)>0
        if not(position or focus or subject or exact or shared):
            continue
        anchor[sid]=(position,focus,subject,exact,shared)
    if not anchor:
        return []
    candidates=meta.lookup_terms(terms,set(anchor),years,90)
    labels={}
    regional=level=="region" or match(p["unitWords"]["region"],context)
    for item in candidates:
        sid=item["source"]
        if item["score"]==100 and item["kind"]!="index" or not item["label"]:
            continue
        if incompatible_field(v,item["code"],item["label"]) or item["kind"]!="index" and item["score"]<90:
            continue
        value=item["score"]
        if item["kind"]=="index" and regional and match("分地区|各地区|各省|省级|regional|NUTS",item["label"]):
            value+=14
        if value>=42 and value>labels.get(sid,(0,None))[0]:
            labels[sid]=(value,item)
    hits=[]
    for sid,(position,focus,subject,exact,shared) in anchor.items():
        t,lookup,_=index()[sid]
        rule,title=rules_for(t,name,body)
        strength,hit=labels.get(sid,(0,None))
        # A partial label in an unrelated table must not rescue an incorrect
        # nomination. Explicit codes can still independently establish a match.
        if hit and not (focus or subject or shared) and strength<90:
            strength,hit=0,None
        fields=[]
        missing=[]
        for identifier in ids:
            c=equivalents(identifier,lookup)
            if not c or meta.kind(lookup[norm(c)][1])=="index":
                missing.append(identifier)
                continue
            if c.isdigit() and not position and not title:
                continue
            if generic(c) and not (position or bind or title or exact or c.upper()==identifier.upper() and subject):
                continue
            fields.append(c)
        for word in ([name,*raw] if not fields else []):
            k=norm(word)
            if k in lookup and len(k)>=3 and not generic(k) and not k.isdigit() and meta.kind(lookup[k][1])!="index":
                if position or focus or subject or exact:
                    fields.append(lookup[k][0])
        fields=[c for c in fields if not incompatible_field(v,c,lookup[norm(c)][2])]
        strong=[c for c in fields if not generic(c)]
        # Do not transfer supplied column names from one candidate to another.
        if not (position or title or strong or hit and (focus or subject) or (shared or bind and subject) and fields):
            continue
        if not position and not exact and not (focus or strong or shared or bind and fields and subject or hit and strength>=60):
            continue
        if not position and not exact and generic(name) and not shared and not (fields and subject):
            continue
        if title and rule and strong and not set(rule).intersection(strong):
            # Conflicting elements: do not present both as verified inputs.
            families={meta.kind(lookup[norm(c)][1]) for c in rule}
            if families & {"element","indicator"}:
                conflicts=[c for c in strong if meta.kind(lookup[norm(c)][1]) in families]
                missing.extend(conflicts)
                fields=[c for c in fields if c not in conflicts]
                strong=[c for c in strong if c not in conflicts]
        semantic=rule if not strong or title and set(rule).intersection(fields) else []
        # A title that matches only a counting word cannot prove the object
        # being counted. A secondary mention of a key cannot prove a measure.
        if not fields and semantic and (not title or not meta.tokens(re.sub(
                r"数量|计数|总额|取值|总计|总量|均值|次数|比例|比率|人数|固定效应|估计|计算|分组|变量","",name))):
            if not bind:
                semantic=[]
        if not fields and semantic and v.get("mode")=="calculate":
            title_pattern=next((r[1] for r in t.get("rules",[]) if r[0]=="+".join(semantic) and match(r[1],name)),"")
            title_hit=re.search(title_pattern,name,re.I) if title_pattern else None
            if title_hit and not meta.tokens(title_hit[0]) and not bind:
                semantic=[]
        fields=expand_fields(list(dict.fromkeys(semantic+fields))[:8],t,lookup)
        fields=[c for c in fields if not incompatible_field(v,c,lookup[norm(c)][2])]
        if not fields and not position and not hit:
            continue
        if fields and all(generic(c) for c in fields) and not bind and not title and not position:
            fields=[]
        if not fields and not position and not hit:
            continue
        unknown=list(dict.fromkeys(missing))
        record=evidence(t,lookup,fields,unknown,body,hit)
        score=((max(1,w["source"]-7*(position-1)) if position else 0)
               +(w["field"]+w["otherField"]*min(3,len(strong)-1) if strong else 0)
               +(w["name"] if title else 0)+(w["context"] if focus or subject else 0)
               +(w["dictionary"]*strength//100 if hit else 0)+(w["cohort"] if shared else 0)
               +(w["level"] if t["level"]==level else 0)+(w["frequency"] if t["frequency"]==freq else 0)
               +(w["input"] if fields else 0)+(w["incomplete"] if unknown and fields else 0))
        hits.append((score,record))
    return sorted(hits,key=lambda x:-x[0])



def combine(v,context,years,current,allow,support=None):
    """Merge independent proofs. Keep scoped observed samples and hard gaps."""
    matches=collect(v,context,years,support)
    entries={it["source"]:(n,it) for n,it in matches if allow(it["source"])}
    if current and not current.get("alternatives"):
        if current.get("status")=="gap":
            original=index().get(current.get("source"))
            if not original or not original[0].get("wave"):
                return current
            entries={k:r for k,r in entries.items() if index()[k][0].get("wave") and k!=current.get("source")}
            if not entries:
                return current
        else:
            return current
    elif current:
        for i,x in enumerate(current.get("bySource") or [current]):
            sid=x["source"]
            if not allow(sid):
                continue
            n,m=entries.get(sid,(0,None))
            # If a full original column list was supplied, the scoped check
            # has to cover every field rather than a single legacy keyword.
            bind=m and (v.get("columns") or v.get("level") or v.get("frequency"))
            if bind and m["status"] in ("columns","incomplete"):
                if x.get("status") in ("partial","observed","choose","proxy","extract"):
                    entries[sid]=(max(n,meta.policy()["weights"]["legacy"]-i),x)
                continue
            entries[sid]=(max(n,meta.policy()["weights"]["legacy"]-i),x)
    if not entries:
        return current
    ordered=[it for n,it in sorted(entries.values(),key=lambda x:-x[0])]
    preferred=next((x for x in ordered if x["source"]==v.get("source")),ordered[0])
    return dict(preferred,bySource=ordered,alternatives=True)


def ordering(v,proofs,ranked):
    """Do not pad evidence-backed answers with unrelated topic neighbors."""
    proven=list(proofs)
    named_sources={sid for name in v.get("databases",[]) for sid in resolve(name)}
    if proven and any(k in index() for k in proven):
        supported=[k for k in proven if proofs[k].get("status") not in ("unchecked","filtered","gap")]
        if supported:
            proven=[k for k in proven if k in supported or k==v.get("source")]
            ranked=[k for k in ranked if k==v.get("source")]
        top=next((index()[k][0]["level"] for k in proven if k in index()),None)
        if named_sources.intersection(proven):
            proven=[k for k in proven if k in named_sources or k not in index() or index()[k][0]["level"]==top]
        ranked=[k for k in ranked if k in named_sources or k==v.get("source")]
    values=list(dict.fromkeys(proven+ranked))
    chosen=v.get("source")
    if chosen in values:
        values=[chosen]+[k for k in values if k!=chosen]
    return values[:4]


def search(query,source=None,limit=16):
    term=norm(query.strip())
    if not term:
        raise ValueError("请输入原始字段或指标名。")
    from discovery import parse_query
    years=parse_query(term)
    eligible={k for k,(t,_,_) in index().items() if (not source or source==k) and admissible(t,term,years)}
    if not eligible:
        return []
    hits=meta.lookup_terms([term],eligible,years,limit=limit)
    def includes(text):
        return contains(text,term) if re.fullmatch('[a-z]{2,5}',term) else term in text
    used={(r["source"],r["code"]) for r in hits}
    for sid,(t,lookup,_) in index().items():
        if sid not in eligible:
            continue
        if len(hits)>=limit:
            break
        for k,(c,b,title) in lookup.items():
            if (sid,c) not in used and (includes(k) or includes(norm(title))):
                hits.append(dict(source=sid,table=t["title"],code=c,book=b,label=title,
                                 proof=meta.link(b,c),kind=meta.kind(b),score=0))
                if len(hits)>=limit:
                    break
    return hits


def suggest(query,years=(),allow=lambda _:True):
    """Compact publisher vocabulary for the design stage. No proposed answer."""
    selected=[]
    limits=restrictions(query)
    eligible={k for k,(t,_,_) in index().items() if allow(k) and permitted(k,limits)
              and allowed(k,dict(name=query,measure=''),query,years)}
    matches=meta.lookup_terms([query],eligible,years,36)
    for sid,(t,lookup,_) in index().items():
        if sid not in eligible:
            continue
        direct=match(t["match"],query)
        entries=[h for h in matches if h["source"]==sid and h["score"]>=(34 if direct else 65)]
        if not direct and not entries:
            continue
        fields=[]
        for rule in t.get("rules",[]):
            codes,pattern,neg,required=(rule+["",""])[:4]
            if match(pattern,query) and not match(neg,query) and (not required or match(required,query)):
                fields.extend(codes.split("+"))
        fields.extend(r["code"] for r in entries[:5])
        choices=[]
        for code in list(dict.fromkeys(fields))[:10]:
            _,b,label=lookup[norm(code)]
            title=meta.routing()["books"][b].get("translations",{}).get(code) or label
            choices.append(code+(" "+title[:50] if title else ""))
        selected.append((len(choices)+3*int(direct),[sid,t["title"],t["join"],choices]))
    from discovery import index as sources
    for sid,src in sources().items():
        if src["kind"]!="馆藏" or not allow(sid) or not permitted(sid,limits):
            continue
        if not any(len(name)>=2 and contains(norm(query),norm(name)) for name in meta.routing()["aliases"].get(sid,[])):
            continue
        notes=[src.get("requirement",{}).get("text"),*(n[0] for n in src.get("notes",[])),"具体表名、字段和个人导出权限待核。"]
        selected.append((20,[sid,src["name"],src["status"],list(filter(None,notes))]))
    return [v for _,v in sorted(selected,key=lambda a:-a[0])[:6]]



def review_options(v,records,years):
    """Nearby definitions for host review. Never convert similarity into proof."""
    out=[]
    terms=[s for s in [v["name"],*v["terms"]] if not generic(s)]
    for record in records[:3]:
        sid=record["source"]
        if sid not in index():
            continue
        definitions=[[part["code"],part["label"]] for part in record.get("parts",[])
                     if part.get("code") and part.get("label") and part["code"]!=part["label"]][:8]
        used={code for code,_ in definitions}
        options=[]
        if terms:
            for found in meta.lookup_terms(terms,{sid},years,10):
                if found["code"] not in used and found["score"]>=34:
                    options.append([found["code"],found["label"]])
        if definitions or options:
            out.append(dict(source=sid,definitions=definitions,related=options[:4]))
    return out
