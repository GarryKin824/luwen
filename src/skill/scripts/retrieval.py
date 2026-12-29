"""Publisher metadata search shared with web/src/retrieval.js.

Each document is a publisher key, label, book and source. Retrieval is a hint
for locating a record. Only exact membership in a scoped book proves a key.
"""
from collections import defaultdict
from functools import lru_cache
import re
from math import log2
from urllib.parse import quote

from atlas_data import dataset
from sourcing import norm, match


def routing():
    return dataset()["routing"]


def policy():
    return routing()["policy"]


def kind(book):
    return policy()["kinds"].get(book,"column")


def link(book,code):
    url=policy()["links"].get(book)
    if not url:
        return routing()["books"][book]["url"]
    if not re.fullmatch(r"[A-Za-z0-9_./-]+",code) or '..' in code or code.startswith('/'):
        return routing()["books"][book]["url"]
    return url+quote(code,safe='/')+('/default/table?lang=en' if book=='eurostat' else '')


@lru_cache(maxsize=1)
def analyzer():
    p=policy()
    noise=set(p["ignored"])
    filler=re.compile(p["primary"])
    return noise,filler


def tokens(text):
    noise,filler=analyzer()
    keys=set()
    spaced=re.sub(r"([a-z])([A-Z])",r"\1 \2",text)
    for w in re.findall(r"[a-z][a-z0-9]+|[\u3400-\u9fff]+",norm(spaced)):
        if w[0].isascii():
            if w not in noise and len(w)>2:
                keys.add(w[:-1] if len(w)>4 and w.endswith("s") and w[-2]!="s" else w)
        else:
            for part in filler.split(w):
                keys.update(part[i:i+2] for i in range(len(part)-1))
    return keys


def dimensions(v,context):
    """The raw inputs may be finer than the planned unit of analysis."""
    conf=policy()
    def detect(name,text):
        return next((k for k,p in conf[name+"Words"].items() if match(p,text)),'')
    raw=' '.join([v["name"],*v.get("terms",[])])
    local=detect("unit",raw) or detect("unit",v["measure"])
    region=match(conf["unitWords"]["region"],context)
    return ("region" if local=="region" or region and v.get("level") in (None,"","country") else v.get("level") or local,
            v.get("frequency") or detect("frequency",raw) or detect("frequency",v["measure"]))


def compatible(t,dims):
    level,frequency=dims
    if level in policy()["exclusions"].get(t['level'],[]):
        return False
    order=policy()["frequencies"]
    return not (frequency in order and t['frequency'] in order[:4] and
                order.index(frequency)<order.index(t['frequency']))


@lru_cache(maxsize=1)
def latest_edition():
    return max(int(c[:4]) for c in routing()["books"]["nbs"]["fields"])


def relevant_year(book,code,years):
    if book!="nbs":
        return True
    bounds=[y for y in years if y]
    edition=int(code[:4])
    # Publication date is a locator only. The table header determines data years.
    return edition==min(latest_edition(),(max(bounds)+1) if bounds else latest_edition())


@lru_cache(maxsize=1)
def index():
    docs=[]
    lookup=defaultdict(list)
    postings=defaultdict(list)
    seen=set()
    r=routing()
    for t in r["tables"]:
        for b in t.get("books",[]):
            for code,label in r["books"][b]["fields"].items():
                if (t['source'],b,code) in seen:
                    continue
                seen.add((t['source'],b,code))
                name=label if kind(b)=="index" else code+' '+label
                translated=r["books"][b].get("translations",{}).get(code,"")
                words=sorted(tokens(name+' '+translated))
                doc=len(docs)
                docs.append((t,b,code,label,words))
                lookup[norm(code)].append(doc)
                for word in words:
                    postings[word].append(doc)
    weights={w:1+int(log2((1+len(docs))/(1+len(rows)))) for w,rows in postings.items()}
    return docs,lookup,postings,weights


def lookup_terms(terms,selected=None,years=(),limit=24):
    """Weighted token overlap with a short-label penalty and source scoping."""
    docs,codes,postings,weights=index()
    ranked={}
    for raw in dict.fromkeys(norm(s) for s in terms if s):
        if len(raw)<2:
            continue
        for d in codes.get(raw,[]):
            t,b,c,label,words=docs[d]
            if selected is None or t["source"] in selected:
                ranked[d]=100
        terms=tokens(raw)
        keys=sorted(w for w in terms if w in weights and len(postings[w])<len(docs)/5)
        if not keys:
            continue
        accum=defaultdict(int)
        total=sum(weights[k] for k in keys)
        for w in keys:
            for d in postings[w]:
                accum[d]+=weights[w]
        for d,common in accum.items():
            t,b,c,label,words=docs[d]
            if selected is not None and t['source'] not in selected:
                continue
            if not relevant_year(b,c,years):
                continue
            if not words or common<max(5,total*.24):
                continue
            docsum=sum(weights[w] for w in words)
            score=int(82*2*common/(total+docsum)+.5)
            other=routing()["books"][b].get("translations",{}).get(c,"")
            if raw==norm(label) or raw==norm(other) or raw==norm(c.replace("_"," ")):
                score=97
            elif len(raw)>=3 and (raw in norm(label) or raw in norm(other)):
                score=max(score,min(86,50+4*len(raw)))
            if score>=24:
                ranked[d]=max(ranked.get(d,0),score)
    out=[]
    for i,score in sorted(ranked.items(),key=lambda x:(-x[1],x[0])):
        t,b,c,label,_=docs[i]
        out.append(dict(source=t["source"],table=t["title"],code=c,label=label,
                        book=b,kind=kind(b),proof=link(b,c),score=score))
        if len(out)>=limit:
            break
    return out
