"""Compare item-level, independently graded outputs. Offline, no course-specific rules.
Run: python checks/failure_audit.py grades.json --out findings.json
Optional --gate returns status 2 for any uninvestigated deficit or regression.
"""
import argparse
import json
from collections import Counter
from pathlib import Path

def audit(items):
    if not isinstance(items,list) or not items: raise ValueError("Provide one or more comparisons")
    ids=set()
    events=[]
    counts=Counter()
    for row in items:
        name=row['id']
        labels=row['criteria']
        if not isinstance(name,str) or not name or name in ids: raise ValueError("ID missing or duplicated")
        if not isinstance(labels,list) or not labels or not all(isinstance(c,str) and c for c in labels):
            raise ValueError(name+": provide the same criteria for each stage")
        ids.add(name)
        for stage in ('reference','draft','model','shown','shared'):
            bits=row.get(stage)
            if bits is None and stage in ('model','shared'):continue
            if not isinstance(bits,str) or len(bits)!=len(labels) or not set(bits)<=set("01?"):
                raise ValueError(name+": invalid "+stage)
        for i,label in enumerate(labels):
            marks={s:(row.get(s) or '?'*len(labels))[i] for s in ('reference','draft','model','shown','shared')}
            base,first,reply,shown,saved=marks.values()
            reasons=[]
            counts['items']+=1
            if '?' in (base,first,shown):reasons.append('主判分缺失')
            if base=='1' and shown=='0':
                if first=='0':reasons.append('参照满足，首稿与交付均遗漏')
                else:reasons.append('参照满足，交付遗漏')
                counts['below_reference']+=1
            if base=='0' and shown=='1':counts['above_reference']+=1
            if first=='0' and shown=='1':counts['repaired']+=1
            if first=='1' and shown=='0':
                counts['damaged']+=1
                if reply=='0':reasons.append('模型复核后已失分')
                if reply=='?':reasons.append('首稿至展示退步，需先核原始回复')
            if reply=='1' and shown=='0':reasons.append('模型回复满足，核查解析和页面')
            if shown=='1' and saved=='0':
                reasons.append('核查导出范围与用户选择')
                counts['export_differences']+=1
            if reasons:
                note=row.get('review',{}).get(str(i+1),'')
                if not isinstance(note,str):raise ValueError(name+": review text required")
                if not note.strip():counts['pending']+=1
                events.append(dict(id=name,item=i+1,criterion=label,marks=marks,signals=reasons,review=note))
    return dict(counts=dict(counts),findings=events)

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('grades',type=Path)
    ap.add_argument('--out',type=Path)
    ap.add_argument('--gate',action='store_true')
    args=ap.parse_args()
    if args.out and args.out.resolve()==args.grades.resolve():ap.error('Use a separate output path')
    report=audit(json.loads(args.grades.read_text(encoding='utf-8-sig')))
    data=json.dumps(report,ensure_ascii=False,indent=2)
    if args.out:args.out.write_text(data+'\n',encoding='utf8')
    else:print(data)
    return 2 if args.gate and report['counts'].get('pending') else 0
if __name__=='__main__':raise SystemExit(main())

