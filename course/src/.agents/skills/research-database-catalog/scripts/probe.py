"""Check exact public sample fields. No supplied URL, query text or credentials.

Use the publisher's small, predefined example only. A nonempty column is
neither proof of a complete panel nor confirmation of anybody's entitlement.
"""
from __future__ import annotations

import csv
from datetime import datetime, timezone
import io
import json
import urllib.error
from urllib.parse import urlsplit
import urllib.request

from atlas_data import dataset

MAX_BYTES = 900_000
MAX_ROWS = 500
PUBLIC_HOSTS = frozenset({
    "api.worldbank.org","ghoapi.azureedge.net","earthquake.usgs.gov","comtradeapi.un.org","rplumber.ilo.org",
    "api.gbif.org","api.obis.org","api.openalex.org","api.crossref.org","collectionapi.metmuseum.org",
    "data.unesco.org","data.cityofnewyork.us","data.cityofchicago.org","archive-api.open-meteo.com",
    "api.waterdata.usgs.gov","ssd-api.jpl.nasa.gov","exoplanetarchive.ipac.caltech.edu","gea.esac.esa.int",
})


def records(blob, spec):
    if len(blob)>MAX_BYTES:
        raise ValueError("样本过大")
    text=blob.decode("utf-8-sig")
    if spec["format"]=="csv":
        reader=csv.DictReader(io.StringIO(text,newline=""))
        result=[]
        for row in reader:
            if len(result)>=MAX_ROWS:
                break
            result.append(row)
        return result
    raw=json.loads(text)
    for part in spec.get("path",[]):
        raw=raw[part]
    if spec["format"]=="daily":
        n=len(raw["time"])
        if any(not isinstance(a,list) or len(a)!=n for a in raw.values()):
            raise ValueError("列长不同")
        return [{k:v[i] for k,v in raw.items()} for i in range(min(n,MAX_ROWS))]
    if spec["format"]=="matrix":
        return [dict(zip(raw["fields"],row,strict=True)) for row in raw["data"][:MAX_ROWS]]
    if isinstance(raw,dict):
        raw=[raw]
    if not isinstance(raw,list):
        raise ValueError("样本格式不符")
    if spec.get("properties"):
        raw=[r["properties"] for r in raw[:MAX_ROWS]]
    return raw[:MAX_ROWS]


def populated(row, path):
    """If a nested array has a value count its parent record exactly once."""
    if isinstance(row,list):
        return any(populated(child,path) for child in row)
    if path:
        return isinstance(row,dict) and path[0] in row and populated(row[path[0]],path[1:])
    if isinstance(row,dict):
        return any(populated(v,[]) for v in row.values())
    return row is not None and str(row).strip().casefold() not in ("","null","na","n/a","nan","..")


def summarize(rows, columns):
    if not rows or not all(isinstance(row,dict) for row in rows):
        raise ValueError("没有可核对的记录")
    known=set().union(*(r.keys() for r in rows))
    counts={col:sum(populated(row,col.split(".")) for row in rows)
            for col in columns if col.split(".")[0] in known}
    if not counts:
        raise ValueError("样本没有返回指定列")
    return {"rows":len(rows),"counts":counts}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None


def download(url):
    parts=urlsplit(url)
    if parts.scheme!="https" or parts.netloc not in PUBLIC_HOSTS or parts.fragment:
        raise ValueError("未收录此样本地址")
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
    request=urllib.request.Request(url,headers={"Accept":"application/json,text/csv","User-Agent":"Luwen-sample/3"})
    with opener.open(request,timeout=13) as reply:
        return reply.read(MAX_BYTES+1)


def snapshot(source, columns, live=False):
    providers=dataset()["routing"]["samples"]
    spec=providers.get(source)
    if not spec:
        if live:
            raise ValueError("该来源暂无可复查的固定样本")
        return None
    known=spec["counts"]
    selected=[k for k in columns if k in known]
    if not selected:
        if live:
            raise ValueError("该样本未含指定列")
        return None
    if live:
        if not spec.get("live"):
            raise ValueError("该来源只有离线抽查记录")
        try:
            counts=summarize(records(download(spec["url"]),spec),selected)
        except (OSError,ValueError,KeyError,IndexError,TypeError,csv.Error) as exc:
            raise ValueError("本次未能核对，未使用历史抽查替代。请查看来源。") from exc
        return dict(counts,urls=[spec["url"]],date=datetime.now(timezone.utc).date().isoformat(),
                    label=spec["label"],live=True)
    return dict(rows=spec["rows"],counts={k:known[k] for k in selected},
                urls=[spec["url"]],date=spec["date"],label=spec["label"])
