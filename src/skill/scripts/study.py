"""Validate a research design, retrieve sources, and trial a read-only data request.

The host supplies the reasoning and decides which of its real connectors to call.
Untrusted plans can only select bundled data. No arbitrary URLs, files or code.
"""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
from pathlib import Path
from statistics import correlation, fmean

from atlas_data import dataset, local_data
from discovery import index, base, accept, norm
from datetime import date
import sourcing
from public_data import query_data, export
import field_check
import registry
import sample_check


ROLES = dict(x="X 解释变量", y="Y 结果变量", control="控制变量", group="分组", mediator="中介变量",
             moderator="调节变量", instrument="工具变量", id="匹配键", indicator="指标")


def specification():
    return dataset()["research"]


def short(text, limit):
    if not isinstance(text, str) or not text.strip() or len(text) > limit or "\0" in text:
        raise ValueError("方案含空白、过长或无效字段。")
    return " ".join(text.split())


def _next_session(plan):
    """Align explicit future-date instructions, leaving contemporaneous inputs unchanged."""
    scope = '。'.join([plan['question'], plan['unit'], plan['method'], *plan['steps']])
    lead = re.compile(r'(?:下一|下个|下一个|次一)交易日|t\s*[+＋]\s*1(?![0-9])', re.I)
    if '交易日' not in scope or not lead.search(scope):
        return
    for v in plan['variables']:
        if ((not lead.search(v['name'] + v['measure']) and '次日' not in v['name'])
                or re.search(r'已(?:前移|移位|错位|映射)|基准日键|滞后键', v['measure'])):
            continue
        value = re.sub(r'(^|[；;，,。])\s*(?:与|和)\s*(?:t\s*日?|当日)\s*按(?:交易日期|交易日|日期)'
                       r'(?:匹配|对齐|合并|配对)(?=$|[；;，,。])',
                       r'\1按交易所日历取 t 的下一交易日值', v['measure'], flags=re.I)
        value = re.sub(r'(^|[；;，,。])(?:用于|按|将|把)?\s*(?:t(?:日)?\s*(?:与|和|、|及|到|至|→)\s*t\s*[+＋]\s*1(?:日)?|当日与次日|当日与下一交易日)'
                       r'\s*(?:按|在|做|进行)?同(?:一)?(?:交易|日历|自然)?日(?:合并|配对|匹配|对齐)',
                       r'\1按交易所日历把 t 与下一交易日配对，任一端缺测则剔除该对，不跨缺口顺延', value, flags=re.I)
        if len(value) <= 500:
            v['measure'] = value


def clean_plan(raw):
    if not isinstance(raw, dict):
        raise ValueError("请提供结构化研究方案。")
    result = {k: short(raw.get(k), n) for k, n in (
        ("question", 500), ("unit", 500), ("method", 1000),
        ("limitation", 800), ("fallback", 800))}
    steps = raw.get("steps")
    if isinstance(steps,list):
        steps=[s for s in steps if not isinstance(s,str) or s.strip()]
    if not isinstance(steps, list) or not 1 <= len(steps) <= 6:
        raise ValueError("请写明 1 到 6 个可执行步骤。")
    result["steps"] = [short(v, 600) for v in steps]
    variables = raw.get("variables")
    if not isinstance(variables, list) or not 1 <= len(variables) <= 8:
        raise ValueError("请提供 1 到 8 个变量及其度量方法。")
    # Handoff carries only bounded, non-executable restrictions. They can narrow a
    # query but never override public_only, explicitly excluded IDs, or permissions.
    constraints=raw.get("constraints")
    if isinstance(constraints,dict):
        safe={}
        for k in ("include","exclude"):
            if isinstance(constraints.get(k),list):
                safe[k]=[sid for sid in constraints[k][:30] if isinstance(sid,str) and sid in index()]
        if isinstance(constraints.get("outside"),list):
            safe["outside"]=sourcing.safe_names([s for s in constraints["outside"][:3] if isinstance(s,str) and len(s)<=64])
        safe.update({k:True for k in ("publicOnly","campus","daily","region","nav","historicStation","existingOnly") if constraints.get(k) is True})
        if safe:
            result["constraints"]=safe
    result["variables"] = []
    for item in variables:
        if not isinstance(item, dict):
            raise ValueError("变量必须有名称和度量方法。")
        label = short(item.get("name"), 80)
        terms = item.get("terms", [])
        if isinstance(terms,list):
            terms=[t for t in terms if not isinstance(t,str) or t.strip()]
        if not isinstance(terms, list) or len(terms) > 4:
            raise ValueError("每个变量最多 4 个短检索词。")
        v = dict(name=label, measure=re.sub("ESCSESCS","ESCS",short(item.get("measure"),500),flags=re.I),
                 terms=[short(t, 80) for t in terms])
        if isinstance(item.get("role"),str) and item["role"] in ROLES:
            v["role"]=item["role"]
        if sourcing.descriptive(result["question"]):
            if v.get("role")=="id" or re.fullmatch("(?:统计|调查|固定|报告|观察|交易|样本|观测)?(?:年|年份|年度|日期|月份|时间|年度代码)",label):
                v["role"]="id"
            elif v.get("role")!="group":
                v["role"]="indicator"
        if item.get("mode") in ("lookup","calculate","collect","manual"):
            v["mode"]=item["mode"]
        for attr,group in (("level","levels"),("frequency","frequencies")):
            if item.get(attr) in dataset()["routing"]["policy"][group]:
                v[attr]=item[attr]
        inputs=item.get("columns",[])
        if not isinstance(inputs,list) or len(inputs)>8:
            raise ValueError("每个变量最多列 8 项原始字段。")
        if inputs:
            v["columns"]=[short(k,90) for k in inputs]
        proposed=item.get("databases",[])
        if not isinstance(proposed,list) or len(proposed)>3:
            raise ValueError("每个变量最多 3 个候选库名。")
        if proposed:
            v["databases"]=[short(name,64) for name in proposed]
        if item.get("source"):
            v["source"] = short(item.get("source"), 100)
        result["variables"].append(v)
    _next_session(result)
    return result


def source_ids(req):
    name = req["dataset"]
    if name == "xiamen":
        return list(dict.fromkeys("xm-tour" if k == "visits" else "xm-book"
                                  for k in [req["measure"], req.get("compare")] if k))
    return [specification()["sources"][name]]


def verified_request(raw, text):
    rules = specification()
    if not isinstance(raw, dict) or not isinstance(raw.get("dataset"), str):
        raise ValueError("请指定数据集。")
    kind = raw["dataset"]
    if kind not in rules["fields"] or set(raw)-{"dataset", *rules["fields"][kind]}:
        raise ValueError("只允许使用内置数据集的取数参数。")
    if re.search(dataset()["fieldEvidence"]["summaries"].get(kind, "(?!)"),text,re.I):
        raise ValueError("汇总表不能回答这个明细问题，请按变量核对原始记录。")
    req = {k: v for k, v in raw.items() if v is not None}
    if any(type(req[k]) is not int or not 1800 <= req[k] <= 2200
           for k in ("start", "end") if k in req):
        raise ValueError("年份应为整数。")
    if req.get("start", 1800) > req.get("end", 2200):
        raise ValueError("开始年份晚于结束年份。")
    if "threshold" in req and (type(req["threshold"]) not in (float,int)
                                 or not math.isfinite(req["threshold"])):
        raise ValueError("阈值必须是有限数值。")
    for k in ("feature", "course", "mode", "measure", "compare"):
        if k in req and not isinstance(req[k], str):
            raise ValueError("取数代码应为字符串。")
    if kind == "world":
        if re.search(rules["regional"], text) or re.search(dataset()["terms"]["xm"], text):
            raise ValueError("世界银行的经济体年表不能替代所需的地区、个人或高频数据。")
        for k, options, limit in [("countries", {*dataset()["countries"], "ALL"}, 6),
                                  ("indicators", {m["id"] for m in dataset()["measures"]}, 6)]:
            values = req.get(k)
            if (not isinstance(values, list) or not 1 <= len(values) <= limit or
                    not all(isinstance(v, str) and v in options for v in values)
                    or len(set(values)) != len(values) or "ALL" in values and len(values) != 1):
                raise ValueError("请核对经济体或指标代码。每次试取 1 到 6 个不同代码。")
    elif kind == "student":
        if re.search(rules["excludeStudent"], text, re.I):
            raise ValueError("葡萄牙两所中学的样本不覆盖这个人群。")
        if req.get("course") not in local_data()["student"] or not req.get("feature"):
            raise ValueError("请明确课程和分组字段。")
    elif kind in ("xiamen", "weather", "sea"):
        if not re.search(dataset()["terms"]["xm"], text, re.I) or re.search(dataset()["terms"]["other"], text):
            raise ValueError("厦门市或厦门站数据无法覆盖指定的地区范围。")
        if kind == "xiamen" and req.get("measure") not in local_data()["city"]:
            raise ValueError("请指定厦门统计表代码。")
        if kind == "weather" and "mode" not in req:
            raise ValueError("请指定站点观测指标。")
    return req


def tool_key(value):
    return re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", norm(value))


def connector_hints(sid, connected):
    """Match user-supplied host tool names. This is not an access check."""
    options = dataset()["tools"].get(sid, {}).get("options", [])
    picks = []
    for opt in options:
        if "仅供对照" in opt["types"]:
            continue
        name = tool_key(opt["name"])
        fragments = set(re.findall(r"[a-z]{4,}", norm(opt["name"])))
        fragments -= {"open", "http", "data", "search", "skill", "skills", "cloud",
                      "export", "exporter", "plugin", "tools", "metadata", "python",
                      "world", "daily", "paper", "collection", "server", "public"}
        likely = [x for x in connected if (len(name) >= 4 and name in tool_key(x))
                  or any(f in re.split(r'[^a-z0-9]+', norm(x)) for f in fragments)]
        picks.append(dict(name=opt["name"], types=opt["types"], access=opt["auth"],
                          documentation=opt["url"], host_matches=likely[:3], verified=False))
    return sorted(picks, key=lambda p:not p["host_matches"])[:2]


def candidates(v, access, excluded, tools, text, ctx):
    topics = sourcing.topical_hits(v,text)
    limits=ctx.get("limits",{})
    field=dict(v,frequency="day") if limits.get("daily") and v.get("frequency")!="hour" else v
    def allowed(sid):
        s = index().get(sid)
        return (s and sid not in excluded and accept(s,access) and sourcing.permitted(sid,limits) and field_check.allowed(sid,ctx)
                and sourcing.source_allowed(sid,v,text) and registry.allowed(sid,field,text,ctx["years"])
                and (not s.get("until") or s["until"]>=date.today().isoformat()))

    if sourcing.is_primary(v,topics):
        if v.get("mode")!="manual":
            v["mode"]="collect"
        v.pop("databases",None)
        return dict(name=v["name"],candidates=[],status="collect",
                    field_check={"status":"unchecked","note":"按方案自行采集，不替换为统计汇总。"})
    if v.get("mode")=="collect":
        v["mode"]="lookup"
    if limits.get("outside") and limits.get("include")==[]:
        names=sourcing.safe_names(limits["outside"])[:3]
        v.pop("source",None)
        v["databases"]=names
        return dict(name=v["name"],candidates=[],status="unverified",
                    field_check=dict(status="unchecked",note="按指定资料的原版字典核对字段，未用其他来源代验。"),
                    **({"pending_public_names":names} if access=="public" else {"unverified_names":names}))
    check=field_check.verify(v,ctx)
    prior=sourcing.evidence(v,topics,text,ctx["years"]) if not check else []
    if prior:
        combined=registry.combine(v,text,ctx["years"],dict(prior[0],bySource=prior,alternatives=True),allowed,ctx.get("cohort"))
    else:
        combined=registry.combine(v,text,ctx["years"],check,allowed,ctx.get("cohort"))
    if combined and combined.get("bySource"):
        records=combined["bySource"]
        check=None
    else:
        records=[]
    proofs={p["source"]:p for p in records if allowed(p["source"])}
    proposals = sourcing.safe_names([*limits.get("outside",[]),*v.pop("databases",[])])
    if "include" in limits:
        proposals=[name for name in proposals if name in limits.get("outside",[]) or set(sourcing.parent_sources(name)).intersection(limits["include"])]
    if not check or check.get("alternatives"):
        names = [name for name in proposals if (
            any(allowed(sid) for sid in sourcing.parent_sources(name)) if sourcing.parent_sources(name)
            else access=="all" and not excluded and not check and not any(q["status"]!="unchecked" for q in proofs.values()))]
        if names:
            v["databases"] = names
    choices, why = sourcing.score(v,topics,text,allowed)
    if check:
        sid=check.get("source")
        if sid and check["status"]=="gap" and not allowed(sid):
            check={"status":"gap","note":check["note"]}
            sid=None
        if not check.get("alternatives") or check["status"]=="gap":
            choices=[]
        if sid and allowed(sid) and check["status"]!="gap":
            choices=[sid]+[k for k in choices if k!=sid][:3]
        elif sid and check["status"]!="gap":
            check=None if choices or not sourcing.permitted(sid,limits) else dict(status="filtered",note="来源不在允许范围内。")
    elif records:
        choices=registry.ordering(v,proofs,choices)
        check=proofs.get(choices[0]) if choices else (dict(status="filtered",note="来源不在允许范围内。") if any(sourcing.permitted(p["source"],limits) for p in records) else None)
    if "xm-book" in choices and sourcing.match(sourcing.policy()["library"],v["name"]+" "+v["measure"]):
        other=list(dict.fromkeys(re.findall(dataset()["terms"]["other"],text)))
        if other or re.search("纸质|电子书|纸本|电子图书",v["name"]+" "+v["measure"]):
            table=local_data()["city"]["books"]
            proof={"source":"xm-book","table":"厦门年鉴 · 表 "+table["tid"]+" · "+table["name"],"status":"incomplete",
                   "note":"仅覆盖厦门市"+("，未覆盖"+"、".join(other) if other else "")+"。需另核纸质与电子图书口径。",
                   "proof":local_data()["base"]+table["tid"]+".html"}
            proofs["xm-book"]=proof
            if choices[0]=="xm-book":
                check=proof
    if limits.get("campus") and not proofs:
        choices.sort(key=lambda sid:index()[sid]["kind"]!="馆藏")
    options=[]
    for sid in choices:
        proof=check if check and check.get("source")==sid else proofs.get(sid)
        entry=dict(**base(index()[sid]), tools=connector_hints(sid,tools),
                   basis=proof["status"] if proof else "candidate",
                   hint=proof["note"] if proof else why.get(sid,"按该来源的原始数据字典核对。"))
        if proof and proof is not check:
            entry["field_check"]=proof
        options.append(entry)
    row = dict(name=v["name"], candidates=options,
               field_check=check or {"status":"unchecked"},
               status="candidate" if choices else "derived" if check and check["status"]=="derived" else "unverified")
    context_fields=registry.review_options(v,[proofs[s] for s in choices if s in proofs],ctx["years"])
    if context_fields:
        row["dictionary"]=context_fields
    if access=="public" and not excluded and not choices:
        pending=[n for n in proposals if not sourcing.parent_sources(n)]
        if pending:
            row["pending_public_names"]=pending[:2]
    if (not check or check.get("status")=="unchecked") and access=="all" and not excluded and sourcing.leads(v):
        row["unverified_names"]=sourcing.leads(v)
    return row


def profile(table, objective=""):
    meta, rows = table["meta"], table["rows"]
    kind = meta["dataset"]
    start = {"world":3, "xiamen":2 if table["columns"][1]=="月份" else 1}.get(kind,1)
    stop = start+1 if kind in ("sea","weather","student") else len(table["columns"])
    names = table["columns"][start:stop]
    valid = lambda n: type(n) in (int,float) and math.isfinite(n)
    complete = [row for row in rows if all(valid(n) for n in row[start:stop])]
    missing = {name:sum(not valid(row[i]) for row in rows) for i,name in enumerate(names,start)}
    result = dict(total_rows=len(rows), complete_rows=len(complete), missing=missing,
                  columns=table["columns"], meta=meta,
                  preview=complete[:2]+(complete[-1:] if len(complete)>2 else []))
    flags = []
    if meta.get("clipped"):
        flags.append("原表只覆盖请求区间的一部分。")
    if len(rows) != len(complete):
        flags.append("存在缺测，统计仅使用目标列同时有值的记录。")
    if not complete:
        result.update(status="unavailable", issues=flags+["没有完整记录。"])
        return result
    by_group = {}
    for row in rows:
        group = row[0] if kind=="world" else "series"
        by_group.setdefault(group, [])
        if all(valid(n) for n in row[start:stop]):
            by_group[group].append(row)
    if kind=="world" and len(by_group)>1:
        common=set.intersection(*(set(r[2] for r in group) for group in by_group.values()))
        result["years_shared_by_all"]=sorted(common)
        if not common:
            flags.append("所有经济体间没有共同完整年份，比较时须缩小样本。")
    timecol = 2 if kind=="world" else start-1
    if kind!="student" and len(by_group)<=6:
        changes = []
        for group, records in by_group.items():
            if len(records)<2:
                continue
            a,b=records[0],records[-1]
            change = dict(group=group, first=a[timecol], last=b[timecol],
                          n=len(records), differences={k:float(f"{b[i]-a[i]:.12g}") for i,k in enumerate(names,start)})
            if (re.search("增幅|增长|增速|快|增量|变化率|growth", objective,re.I)
                    and kind in ("world","xiamen") and meta.get("measure") not in ("visits","urban","house","temp")):
                units = {m["id"]:m["unit"] for m in meta.get("indicators",[])}
                pct = {k:100*(b[i]/a[i]-1) for i,k in enumerate(names,start)
                       if a[i]>0 and b[i]>=0 and units.get(k) not in ("%","‰","°C")}
                if pct:change["cumulative_change_pct"]=pct
            changes.append(change)
        result["last_minus_first"]=changes
    cross = kind=="world" and len({r[2] for r in complete})==1
    if len(names)==2 and len(complete)>=3 and (len(by_group)==1 or cross) and re.search("相关|线性|关系|同步|越.*越|correlat|pearson", objective, re.I):
        xs,ys = (list(v) for v in zip(*(r[start:stop] for r in complete)))
        if len(set(xs))>1 and len(set(ys))>1:
            result["pearson"]=dict(r=correlation(xs,ys),n=len(xs),
                unit="经济体" if cross else table["columns"][timecol],
                warning="完整记录的线性相关，不代表因果。时间序列可能有共同趋势。")
    if kind=="student":
        result["students"]=sum(row[2] for row in rows)
    result.update(status="partial" if flags else "observed",issues=flags)
    return result


def assess(plan, public_only=False, connected_tools=(), exclude=(), sample=None):
    """Return the trial and source routes separately from the user's proposed design."""
    clean = clean_plan(plan)
    text = norm(clean["question"]+" "+clean["unit"])
    if type(public_only) is not bool:
        raise ValueError("public_only 必须是布尔值。")
    limits=sourcing.restrictions(text)
    from_user=clean.get("constraints",{})
    if "include" in limits and "include" in from_user:
        limits["include"]=[sid for sid in limits["include"] if sid in from_user["include"]]
    for k,value in from_user.items():
        if k=="exclude":
            limits[k]=list(dict.fromkeys([*limits.get(k,[]),*value]))
        elif k!="include" or k not in limits:
            limits[k]=value
    public_only=public_only or bool(limits.get("publicOnly"))
    access = "public" if public_only else "all"
    if limits.get("region"):text+=" 州级"
    if limits.get("daily"):
        text+=" 逐日"
        for v in clean["variables"]:
            if v.get("frequency") in ("month","year"):
                v["frequency"]="day"
    tools = [short(t, 140) for t in connected_tools[:50]]
    if any(re.search(r"[:=/\\\s@]", t) for t in tools):
        raise ValueError("只传入当前宿主工具名，请勿传入配置、URL 或凭证。")
    excluded = set(exclude)
    ctx=field_check.context(clean)
    ctx["limits"]=limits
    ctx["cohort"]=registry.cohort(clean["variables"])
    routes = [candidates(v, access, excluded, tools, text, ctx) for v in clean["variables"]]
    checked=[row["field_check"] for row in routes if "years" in row["field_check"] and not row["field_check"].get("transform")]
    if len(checked)>1:
        common=sorted(set.intersection(*(set(e.pop("years")) for e in checked)))
        for e in checked:
            e["joint_years"]=common
    for v,row in zip(clean["variables"],routes):
        if row["field_check"]["status"] in ("proxy","choose","incomplete","gap","filtered") or v.get("source") not in {s["id"] for s in row["candidates"]}:
            v.pop("source",None)
    out = dict(format=specification()["format"], snapshot=dataset()["date"],
               public_only=public_only, plan=clean, routes=routes,
               evidence={"status":"not_requested"},
               note="按 field_check 核对表名、字段和匹配键。代码本不证明个人权限，未匹配不代表原库缺失。")
    joint=sourcing.overlap([r["field_check"] for r in routes],text)
    if joint:
        out["joint_coverage"]=joint
    if sample is not None:
        out["sample_check"]=sample_check.summarize(routes,sample)
    table = None
    if plan.get("request") is not None:
        try:
            req = verified_request(plan["request"], text+" "+" ".join(v["name"] for v in clean["variables"]))
            ids = source_ids(req)
            if limits.get("daily") and req["dataset"] in ("weather","world","xiamen","sea","museum","planet"):
                raise ValueError("此表未提供所需逐日原值。")
            if excluded.intersection(ids) or any(not sourcing.permitted(sid,limits) for sid in ids):
                raise ValueError("取数请求使用了已排除的来源。")
            table = query_data(**req)
            out["evidence"] = profile(table, clean["question"]+" "+clean["method"])
            out["evidence"]["sources"]=[base(index()[k]) for k in ids]
            clean["request"] = req
        except ValueError as e:
            out["evidence"] = dict(status="unavailable", issues=[str(e)])
    status = out["evidence"]["status"]
    out["next_action"] = {
        "observed":"复核样本与研究对象一致后，按 request 取全表并计算。说明观察结果和无法回答的部分。",
        "partial":"明确缺失及覆盖差异，按完整共同样本重新计算。若更改研究范围，在结论中写出。",
        "unavailable":"不要报告结果。依据具体缺口采用备选方案，匹配替代来源后重新小样本验证。",
        "not_requested":"按变量核对来源，从宿主可用且已授权的工具中试读少量记录。无合适来源时交付采集方案。"
    }[status]
    return out, table


def assess_message(**args):
    return assess(**args)[0]


def markdown(report):
    def safe(v):
        if isinstance(v,dict):return {k:safe(x) for k,x in v.items()}
        if isinstance(v,list):return [safe(x) for x in v]
        if isinstance(v,str):return re.sub(r"([\\`*_{}\[\]()<>!|#])",r"\\\1",v)
        return v
    plan, evidence = safe(report["plan"]), report["evidence"]
    lines=["# "+plan["question"], "", plan["unit"], "", plan["method"], "", "## 变量和候选来源", ""]
    if joint:=report.get("joint_coverage"):
        age=str(joint["min_age"])+" 岁及以上" if joint["min_age"] else "全体"
        lines.extend([f'NHANES {joint["cycle"]}–{joint["end"]} 年，{age}，{len(joint["codes"])} 列同时有效 {joint["valid"]}/{joint["total"]} 人。'+joint["note"],""])
    for v, route in zip(plan["variables"],report["routes"]):
        sources="、".join(f'[{s["name"]}]({s["url"]})' for s in route["candidates"])
        if not sources:
            sources={"collect":"自行采集","derived":"按原表构造"}.get(route["status"],"需进一步查证")
        if route.get("unverified_names"):
            sources+="；目录外线索（未核实）："+"、".join(safe(route["unverified_names"]))
        info=route["field_check"]
        if route.get("pending_public_names"):
            sources+=" · 公开性待核 "+ "、".join(safe(route["pending_public_names"]))
        label={"columns":"原表字段","observed":"有数据","partial":"部分缺失","schema":"已核字段","proxy":"仅作代理",
               "documented":"已定位资料","extract":"需从原文提取","choose":"需确定口径","incomplete":"仍缺依据",
               "derived":"需计算","gap":"范围不符","filtered":"筛选已排除","unchecked":"待核实"}.get(info["status"],"待核实")
        fields=[label]+[str(info[k]) for k in ("table","code","sample","warning","note","join") if k in info]
        if probe:=info.get("probe"):
            counts="、".join(f'{k} 非空 {n}/{probe["rows"]}' for k,n in probe["counts"].items())
            fields.append(f'抽查 {probe["label"]}，{counts}（{probe["date"]}）。仅限该样本。')
        if info.get("period"):
            fields.append("–".join(map(str, info["period"])))
        for k in ("sample_counts", "counts"):
            for group, count in info.get(k, {}).items():
                if isinstance(count, dict):
                    fields.append(group+" "+"、".join(f"{a} {b}" for a,b in count.items()))
                else:
                    fields.append(f"{group} {count}")
        if info.get("joint_years") is not None:
            fields.append(f"共同有效 {len(info['joint_years'])} 年")
        for rec in info.get("records",[]):
            fields.append("[原始记录 "+safe(rec["code"])+"]("+rec["url"]+")")
        proofs=list(dict.fromkeys([info.get("proof")]+[p["proof"] for p in info.get("parts",[])]))
        for i,url in enumerate(filter(None,proofs)):
            fields.append("[字段依据"+(str(i+1) if len(proofs)>1 else "")+"]("+url+")")
        detail=" · ".join(fields)
        prefix=ROLES[v["role"]]+"　" if v.get("role") else ""
        lines.append(f'- {prefix}{v["name"]}　{v["measure"]}　{sources}　{detail}')
    lines.extend(["","## 研究步骤","",*(f"{i}. {s}" for i,s in enumerate(plan["steps"],1)),
                  "",plan["limitation"],"",plan["fallback"],"","## 核对结果",""])
    if "complete_rows" in evidence:
        lines += [f'完整记录 {evidence["complete_rows"]} 行，共 {evidence["total_rows"]} 行。',""]
        if "pearson" in evidence:
            p=evidence["pearson"]
            lines.append(f'以{p["unit"]}为单位，n = {p["n"]}，Pearson r = {p["r"]:.4f}。{p["warning"]}')
        for c in evidence.get("last_minus_first",[]):
            if len(c["differences"])<=3:
                changes="、".join(f'{k} {v:+.5g}' for k,v in c["differences"].items())
                group="" if c["group"]=="series" else c["group"]+" "
                unit=evidence["meta"].get("unit","")
                lines += ["",f'{group}{c["first"]}–{c["last"]} 末值减首值为 {changes}'+(f"（{unit}）" if unit else "")+"。"]
                if c.get("cumulative_change_pct"):
                    rates="、".join(f'{k} {v:+.2f}%' for k,v in c["cumulative_change_pct"].items())
                    lines.append(f'累计变化率为 {rates}。')
        url=evidence["meta"].get("source")
        if isinstance(url,str) and url.startswith("https://"):lines += ["",f"[核对原表]({url})"]
        lines += ["", evidence["meta"].get("note",""),
                  *(f'[{s["name"]}]({s["url"]})' for s in evidence.get("sources",[]))]
    if sample:=report.get("sample_check"):
        lines.extend(["","## 样本核对","",f'已匹配 {sample["matched"]}/{len(sample["fields"])} 项。'+
                     (f'所选列同时通过检查 {sample["joint_valid"]}/{sample["rows"]} 行。' if sample["joint_valid"] is not None else ""),
                     sample["note"]])
        for item in sample["fields"]:
            name=safe(item["name"])
            if item["matched"] and sample["rows"]:
                lines.append(f'- {name}　通过 {item["valid"]} 行，空值 {item["empty"]} 行，缺失码 {item["sentinel"]} 行，异常 {item["invalid"]} 行。')
            else:
                lines.append(f'- {name}　'+("已匹配表头" if item["matched"] else "未匹配"))
    lines.extend([*evidence.get("issues",[])])
    if evidence["status"] not in ("observed","partial"):lines.extend(["",report["next_action"]])
    lines.extend(["",f'鹭问 · {report["snapshot"]}'])
    if report.get("user_sources"):
        lines.extend(["","## 自行提供的出处与原值（待核对）","",
                      *("    "+x for x in report["user_sources"].splitlines())])
    return "\n".join(lines)+"\n"


def main():
    parser=argparse.ArgumentParser(description="复核鹭问方案，使用内置数据重现试取和数据表")
    parser.add_argument("input",type=Path,help="从鹭问导出的研究方案 JSON")
    parser.add_argument("--sample",type=Path,help="在本机核对 CSV 或 TSV，只输出汇总计数")
    parser.add_argument("--out",type=Path,help="创建新目录，写入研究方案、核验 JSON 和可用的数据表")
    args=parser.parse_args()
    if args.input.stat().st_size>256*1024:
        raise ValueError("研究方案不能超过 256 KB。")
    data=json.loads(args.input.read_text(encoding="utf-8-sig"))
    if not isinstance(data,dict) or data.get("format")!=specification()["format"]:
        raise ValueError("请使用鹭问导出的研究方案。")
    report,table=assess(data.get("plan"),data.get("public_only",False),
                        sample=sample_check.read_table(args.sample) if args.sample else None)
    if "user_sources" in data:
        from course_review import author_note
        if note:=author_note(data["user_sources"]):
            report["user_sources"]=note
    if args.out:
        args.out.mkdir(exist_ok=False)
        (args.out/"evidence.json").write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False),encoding="utf-8")
        (args.out/"study.md").write_text(markdown(report),encoding="utf-8")
        if table is not None and report["evidence"]["status"]!="unavailable":
            export(table,args.out/"data.csv")
        print(json.dumps({"status":report["evidence"]["status"],"outputs":sorted(f.name for f in args.out.iterdir())}))
    else:
        print(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False))


if __name__=="__main__":
    try:
        main()
    except (OSError,ValueError,TypeError,RecursionError) as error:
        print(str(error) if isinstance(error,ValueError) else "请检查文件格式及输出目录。",file=sys.stderr)
        raise SystemExit(2)
