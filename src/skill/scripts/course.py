"""Local, read-only course evidence and group planner. No model, file path or network in the MCP API."""
from collections import Counter
from pathlib import Path
import argparse
import csv
import json
import math
import re
import sys

SPEC=json.loads((Path(__file__).resolve().parents[1]/'assets/course.json').read_text('utf-8'))
MODES=SPEC['modes']
TOPICS=SPEC['topics']
FIELDS=SPEC['fields']
LIMITS={'members':(1,10),'minutes':(0,180),'days':(1,180),'minimum':(0,9999999),'start':(1800,2200),'end':(1800,2200)}
STATES=['unknown','ready','blocked']


def validate(params):
    if not isinstance(params,dict) or set(params)-{'topic','mode','material','resources','field_ids'}-LIMITS.keys():
        raise ValueError('只接受已定义的课程参数。')
    for k,(lo,hi) in LIMITS.items():
        if k in params and (type(params[k])!=int or not lo<=params[k]<=hi):
            raise ValueError(k+' 数值超出范围。')
    if params.get('mode','data') not in MODES or params.get('material','unknown') not in STATES:
        raise ValueError('请确认任务与材料状态。')
    if 'topic' in params and (params['topic'] not in TOPICS or params.get('mode','data')!='data'):
        raise ValueError('样本选题只适用于数据分析。')
    if 'field_ids' in params:
        if 'topic' in params or params.get('mode','data')!='data':raise ValueError('只能选择固定样本或自选同一粒度的字段。')
        field_view(params['field_ids'])
    if 'topic' not in params and 'field_ids' not in params and ('start' in params or 'end' in params):
        raise ValueError('请先选择样本。')
    if ('topic' in params or 'field_ids' in params) and params.get('material','unknown')!='unknown':
        raise ValueError('内置数据应重新计算，不能人工标记。')
    if params.get('minimum') and params.get('mode','data')!='data':
        raise ValueError('最低记录数仅用于数据分析。')


def field_view(ids):
    if not isinstance(ids,list) or not 1<=len(ids)<=5 or any(not isinstance(x,str) or x not in FIELDS for x in ids) or len(set(ids))!=len(ids):
        raise ValueError('请选 1 到 5 个互不重复的原表字段。')
    return {'title':'自选字段','fields':ids,'main':ids[0],'metric':'custom',
            'chart':'先按研究对象和时间逐项核对。用一行原值试算目标指标，再检查分母、单位与缺失。',
            'caution':'只核对所选原表和共同记录。指标能否代表研究概念、是否满足作业要求，仍需自行确认。',
            'fallback':'先核对所选时间和共同键，必要时补另一份符合相同口径的材料。'}


def field_catalog():
    return {k:{'name':v['label'],'unit':v['unit'],'keys':v['keys'],'scope':v['grain'],'table':v['source'],
               'first':min(r[0] for r in v['rows']),'last':max(r[0] for r in v['rows'])}for k,v in FIELDS.items()}


def menu():
    return {'version':SPEC['version'],'modes':{k:v['name'] for k,v in MODES.items()},'fields':field_catalog(),
            'topics':{k:{'title':v['title'],'area':v['area'],'fields':v['fields'],'scope':FIELDS[v['main']]['grain'],
                         'years':sorted({r[0] for r in FIELDS[v['main']]['rows']}),'caution':v['caution']}for k,v in TOPICS.items()}}


def evidence(topic,start=None,end=None,minimum=0,field_ids=None):
    q=field_view(field_ids) if field_ids else TOPICS[topic]
    fields=[FIELDS[f] for f in q['fields']]
    main=fields[0]
    if not all((f['grain'],f['keys'])==(main['grain'],main['keys']) for f in fields):
        raise ValueError('对象或粒度不一致。')
    start=min(r[0] for r in main['rows']) if start is None else start
    end=max(r[0] for r in main['rows']) if end is None else end
    if start>end:raise ValueError('起始年份不能晚于结束年份。')
    data=[]; meta=[]
    for f in fields:
        pairs=[(tuple(r[:-1]),r[-1]) for r in f['rows'] if start<=r[0]<=end]
        d=dict(pairs)
        if len(d)!=len(pairs):raise ValueError('存在重复键。')
        data.append(d)
        meta.append({k:f[k] for k in ('label','unit','source')}|{'filled':sum(v is not None for v in d.values())})
    keys=sorted(set().union(*(d.keys() for d in data)),key=lambda k:(k[0],k[1] if len(k)>1 else ''))
    rows=[];complete=[];missing=[]
    for k in keys:
        vals=[d.get(k) for d in data]
        rows.append(list(k)+vals)
        if None in vals:missing.append({'key':list(k),'fields':[f['label'] for v,f in zip(vals,meta) if v is None]})
        else:complete.append(list(k)+vals)
    years=sorted(set(r[0] for r in complete))
    groups=Counter(r[1] for r in complete) if len(main['keys'])==2 else {}
    balanced=sum(v==end-start+1 for v in groups.values()) if groups else 0
    gaps=[y for y in range(start,end+1) if y not in years]
    errors=[]
    if not complete:errors.append('no_records')
    if gaps:errors.append('years')
    if q['metric'] not in ('custom','peaks','below') and end==start:errors.append('contrast')
    if q['metric'] in ['peaks','below'] and len(complete)<2:errors.append('contrast')
    if q['metric']!='custom' and len(main['keys'])==2 and balanced<2:errors.append('groups')
    if len(complete)<minimum:errors.append('minimum')
    header=main['keys']+[f['label']+'（'+f['unit']+'）' for f in fields]
    return dict(title=q['title'],keys=main['keys'],scope=main['grain'],start=start,end=end,columns=header,fields=meta,
                records=len(rows),complete=len(complete),balanced=balanced,missing=missing,gaps=gaps,blocked=errors,
                sources={f['source']:SPEC['sources'][f['source']] for f in fields},publisher=SPEC['title'],rows=rows,
                chart=q['chart'],caution=q['caution'],change=q['reduce'] if 'contrast' in errors else q['fallback'])


def divide(mode,members,minutes,days):
    v=MODES[mode]; items=[]
    for i,(name,job) in enumerate(v['steps']):
        owners=[n+1 for n in range(members) if n%len(v['steps'])==i] or [1+i%members]
        items.append({'day':1+(days-1)*i//(len(v['steps'])-1),'people':owners,'name':name,'work':job})
    parts=[]
    if minutes:
        unit=30 if minutes>=4 else (15 if minutes>=2 else 5)
        seconds=minutes*60; total=sum(SPEC['weights']);t=0
        for i,name in enumerate(v['slides']):
            cut=unit*((seconds//unit*sum(SPEC['weights'][:i+1])*2+total)//(2*total))
            parts.append({'label':name,'seconds':cut-t})
            t=cut
    return {'tasks':items,'slides':parts}



def library_matches(raw):
    import unicodedata
    from atlas_data import dataset
    def norm(x):
        return ' '.join(unicodedata.normalize('NFKC',str(x)).lower().split())
    q=norm(raw)
    if not q or len(q)>240:return []
    def fits(text):
        terms=set(re.split('[^a-z0-9]+',text))
        return all((w in terms if re.fullmatch('[a-z0-9]+',w) else w in text) for w in q.split())
    ranked=[]
    for s in dataset()['sources']:
        if s['kind']!='馆藏': continue
        parts=list(map(norm,[s['id'],s['name'],s.get('full',''),*s.get('tags',[])]))
        title=' '.join(parts)
        extra=' '.join([title,norm(s.get('subject','')),norm(s.get('scope',''))])
        score=4 if q in parts[:3] else 3 if q in parts else 2 if fits(title) else 1 if fits(extra) else 0
        if score:ranked.append((-score,s['id']))
    return [sid for _,sid in sorted(ranked)]


def campus(resources,days,today=None):
    if not resources:return []
    if not isinstance(resources,list) or len(resources)>4 or len(set(resources))!=len(resources):
        raise ValueError('可选 1 到 4 个不同的馆藏入口。')
    from datetime import date,timedelta
    from atlas_data import dataset
    today=today or date.today()
    due=(today+timedelta(days=days-1)).isoformat()
    data={r['id']:r for r in dataset()['sources'] if r['kind']=='馆藏'}
    out=[]
    for key in resources:
        if key not in data:raise ValueError('请选用馆方目录中的编号。')
        s=data[key];until=s.get('until','')
        access='listed' if s['status']!='试用' else ('unknown' if not until else
                'expired' if until<today.isoformat() else 'early' if until<due else 'same_day' if until==due else 'through')
        out.append(dict(id=key,name=s['name'],url=s['url'],status=s['status'],until=until,due=due,access=access,
                        requirement=s.get('requirement'),cautions=[n[0]for n in s.get('notes',[])]))
    return out


def plan(**params):
    if 'catalog_query' in params:
        raw=params.pop('catalog_query');validate(params)
        if set(params)-{'days'} or not isinstance(raw,str):raise ValueError('查目录只能附加计划天数。')
        ids=library_matches(raw)
        return {'count':len(ids),'matches':[s for i in range(0,min(len(ids),14),4)
                for s in campus(ids[i:min(i+4,14)],params.get('days',7))]}
    validate(params)
    if not params:return menu()
    p=dict(mode='data',members=4,days=7,minutes=0,material='unknown',minimum=0)|params
    v=MODES[p['mode']]
    ev=None
    if 'topic' in p or 'field_ids' in p:
        ev=evidence(p.get('topic'),p.get('start'),p.get('end'),p['minimum'],p.get('field_ids'))
        ev['values']=calculate(p['topic'],ev) if 'topic' in p else None
        p.update(start=ev['start'],end=ev['end'])
        state='gap' if ev['blocked'] else ('fields_checked' if 'field_ids' in p else 'table_checked')
    else:state={'unknown':'unverified','ready':'user_reported','blocked':'gap'}[p['material']]
    work=divide(p['mode'],p['members'],p['minutes'],p['days'])
    if ev:
        tasks=work['tasks']
        tasks[1]['work']='查表 '+'、'.join(ev['sources'])+'，按'+'和'.join(ev['keys'])+'核对'+'、'.join(f['label'] for f in ev['fields'])+'。'
        tasks[2]['work']='把样本缺口和补充办法交给组员核实，先不作比较。' if ev['blocked'] else ev['chart']
        tasks[3]['work']='回到原表复算一组数字。'+ev['caution']
    return {'version':SPEC['version'],'params':p,'state':state,'evidence':ev,'campus':campus(p.get('resources',[]),p['days']),
            'need':v['requires'],'check':v['check'],'backup':v['backup'],'template':v['cols'],
            'library_entries':[] if ev else [SPEC['library'][k] for k in v['lib']],
            **work}


def calculate(topic,ev):
    if ev['blocked']:return None
    q=TOPICS[topic]; op=q['metric']
    rows=[r for r in ev['rows'] if None not in r]
    if op in ('delta','pct','parallel'):
        endpoints={}
        for r in rows:endpoints.setdefault(r[1],{})[r[0]]=r[2:]
        result=[]
        for name,d in endpoints.items():
            if len(d)!=ev['end']-ev['start']+1:continue
            a,b=d[ev['start']],d[ev['end']]
            if op=='delta': values=[b[0]-a[0]]
            elif a[0]==0 or (op=='parallel' and a[1]==0):continue
            else:values=[(b[i]/a[i]-1)*100 for i in range(2 if op=='parallel' else 1)]
            result.append([name,*values])
        return sorted(result,key=lambda r:-r[1])
    if op=='peaks':return [[f['label'],max(r[j+2] for r in rows),[r[1] for r in rows if r[j+2]==max(x[j+2] for x in rows)]]for j,f in enumerate(ev['fields'])]
    if op=='below':return [[f['label'],sum(r[j+2]<100 for r in rows)]for j,f in enumerate(ev['fields'])]
    if op in ('ratio','share'):
        return [[r[0],r[1]/r[2]*(100 if op=='share' else q['factor'])] for r in rows if r[2]!=0]
    raise ValueError('不支持的指标。')


HIDDEN=re.compile(r'[\t\n\r\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]')
MISSING={'','na','n/a','nan','null','#n/a','缺失','…','...','—','--','.'}
NUMBER=re.compile(r'^[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$')


def audit(tables,minimum=0,start=None,end=None):
    """Count actual one-to-one complete cases. Never infer joins or return row content."""
    if type(minimum) is not int or not 0<=minimum<=9999999 or any(y is not None and (type(y) is not int or not 1800<=y<=2200) for y in (start,end)):
        raise ValueError('请核对年份和最少行数。')
    if not 1<=len(tables)<=2:raise ValueError('需要一到两张表。')
    if (start is None)!=(end is None) or (start is not None and start>end):raise ValueError('请同时填写起止年份。')
    if len(set(len(t['keys']) for t in tables))!=1:raise ValueError('两张表的键数量不一致。')
    stats=[];complete=[];index=[]; observed=[]
    for t in tables:
        cols=t['columns'];keys=t['keys'];fs=t['fields'];numeric=t.get('numeric',[])
        if not (cols and 1<=len(keys)<=4 and fs and len(set(cols))==len(cols) and all(c.strip() for c in cols)
                and set(keys+fs)<=set(cols) and len(set(keys+fs))==len(keys+fs) and set(numeric)<=set(fs)):
            raise ValueError('请检查表头、合并键与字段。')
        year=t.get('year')
        if start is not None and year not in keys:raise ValueError('检查时段时，每张表的键需包含年份。')
        if year is not None and year not in keys:raise ValueError('年份应为键之一。')
        ids=[cols.index(k) for k in keys]; indexes=[cols.index(f) for f in fs]
        counts=Counter();valid=set();miss=[0]*len(fs);invalid=[0]*len(fs);empty=outside=0
        for r in t['rows']:
            if len(r)!=len(cols):raise ValueError('列数不一致。')
            k=tuple(str(r[i]).strip() for i in ids)
            if any(x.lower() in MISSING or HIDDEN.search(x) for x in k):empty+=1;continue
            if year:
                y=k[keys.index(year)]
                if not re.fullmatch('[1-9][0-9]{3}',y):empty+=1;continue
                if start is not None and not start<=int(y)<=end:outside+=1;continue
            counts[k]+=1
            good=True
            for j,ix in enumerate(indexes):
                x=str(r[ix]).strip()
                if x.lower() in MISSING or not HIDDEN.sub('',x).strip():miss[j]+=1;good=False
                elif fs[j] in numeric and (not NUMBER.fullmatch(x) or not math.isfinite(float(x))):invalid[j]+=1;good=False
            if good:valid.add(k)
        duplicates={k for k,n in counts.items() if n>1}
        stats.append(dict(rows=len(t['rows']),badKey=empty,outside=outside,duplicateKeys=len(duplicates),
                          incomplete=miss,invalid=invalid,unique=len(counts)-len(duplicates),complete=len(valid-duplicates)))
        complete.append(valid-duplicates);index.append(set(counts))
        if year:observed.append(keys.index(year))
    if observed and len(observed)!=len(tables):raise ValueError('两张表需同时选择年份列，或都留空。')
    if len(set(observed))>1:raise ValueError('两表的年份键位置必须一致。')
    common=set.intersection(*complete)
    gaps=[] if start is None else sorted(set(range(start,end+1))-{int(k[observed[0]]) for k in common})
    flags=[]
    if any(x['badKey'] for x in stats):flags.append('keys')
    if any(x['duplicateKeys'] for x in stats):flags.append('duplicates')
    if not common:flags.append('no_records')
    if gaps:flags.append('years')
    if len(common)<minimum:flags.append('minimum')
    return {'tables':stats,'commonKeys':len(set.intersection(*index)),'complete':len(common),'gaps':gaps,'blocked':flags,
            'unmatched':[len(items-set.intersection(*index)) for items in index]}


def _config(path, limit):
    if (str(path).startswith(('\\\\', '//')) or path.is_symlink() or not path.is_file()
            or path.stat().st_size > limit):
        raise ValueError('请选择大小合适的本地 JSON 文件。')
    text = path.read_text('utf-8-sig')
    data = json.loads(text)
    if not isinstance(data, dict):
        raise ValueError('请提供一份 JSON 对象。')
    return text, data


def _inspect(config, plan=None):
    import course_sheet
    _, data = _config(config, 512 * 1024)
    if set(data) - {'file', 'sheet', 'options', 'material' if plan else 'fields'}:
        raise ValueError('请核对验表设置。独立验表用 fields，配合 --plan 时用 material。')
    if plan:
        index = data.get('material')
        if type(index) is not int or not 1 <= index <= len(plan['materials']):
            raise ValueError('请在配置中用 material 指定第几份材料，从 1 开始。')
        fields = plan['materials'][index - 1]['fields']
    else:
        fields = data.get('fields', [])
    raw = data.get('file')
    if not isinstance(raw, str) or not re.fullmatch(r'[^/:\\\x00-\x1f]+\.(?:csv|tsv|json|xlsx)', raw, re.I):
        raise ValueError('请在配置同一目录使用 CSV、TSV、JSON 或 XLSX 文件名。')
    path = config.parent / raw
    if path.is_symlink() or path.is_reserved() or path.resolve().parent != config.parent.resolve():
        raise ValueError('请选择配置同一目录的本地文件。')
    table = course_sheet.load(path, data.get('sheet', ''))
    meta = dict(sheets=table['sheets'], sheet=table['sheet'])
    if not table['columns']:
        return dict(**meta, complete=None, issues=table['warnings'])
    result = course_sheet.inspect(table, fields, data.get('options'))
    if plan:
        meta['material'] = index
    return result | meta


def cli():
    p=argparse.ArgumentParser(description='鹭问 · 课程项目实验工具。只读本地数据。')
    p.add_argument('--plan',type=Path,help='网页导出的交接 JSON')
    p.add_argument('--review', type=Path, help='宿主首稿和审阅设置 JSON，字段与 luwen_course_review 一致')
    p.add_argument('--inspect', type=Path, help='核对同目录本地表的设置 JSON，可配合 --plan 逐材料检查')
    p.add_argument('--topic',choices=TOPICS)
    p.add_argument('--mode',choices=MODES)
    p.add_argument('--csv',action='store_true',help='向标准输出写内置原表 CSV')
    p.add_argument('--audit',type=Path,help='本机 CSV 检查配置 JSON，不经模型传递原表')
    for k in LIMITS:p.add_argument('--'+k,type=int)
    args=vars(p.parse_args()); config=args.pop('plan');check=args.pop('audit');output=args.pop('csv')
    review, inspection = args.pop('review'), args.pop('inspect')
    options = {k: v for k, v in args.items() if v is not None}
    if review or inspection or config:
        import course_review
        if (review or inspection) and (check or output or options or (review and (config or inspection))):
            p.error('请单独使用 --review 或 --inspect。--inspect 仅可同时指定 --plan。')
        if review:
            _, data = _config(review, course_review.MAX_INPUT_BYTES)
            if (not {'brief', 'draft'} <= data.keys()
                    or set(data) - {'brief', 'draft', 'mode', 'members', 'days', 'minutes', 'review_json',
                                    'direction', 'verification_stop'}):
                raise ValueError('请按 luwen_course_review 参数提供作业说明和首稿。')
            print(json.dumps(course_review.review(**data), ensure_ascii=False, indent=2))
            return
        current = None
        if config:
            text, handoff = _config(config, course_review.MAX_PLAN_BYTES)
            if handoff.get('version') == course_review.VERSION:
                if options or check or output:
                    p.error('v2 使用交接文件中的排期参数，验表时可附加 --inspect。')
                current = course_review.handoff(text)
            elif inspection:
                p.error('配合 --inspect 时请提供 v2 交接文件。')
        if inspection or current:
            result = _inspect(inspection, current) if inspection else current
            print(json.dumps(result, ensure_ascii=False, indent=2))
            return
    if check:
        if check.stat().st_size>65536:raise ValueError('请仅提供本地核查设置。')
        data=json.loads(check.read_text('utf-8-sig'))
        if not 1<=len(data['tables'])<=2:raise ValueError('仅支持一到两张表。')
        for t in data['tables']:
            raw=t.pop('file')
            if not isinstance(raw,str) or not re.fullmatch(r'[^/:\\\0]+\.(?:csv|tsv)',raw,flags=re.I):
                raise ValueError('请在配置同一目录使用 CSV 或 TSV 文件名。')
            path=(check.parent/raw).resolve()
            if path.parent!=check.parent.resolve() or not path.is_file():raise ValueError('请选择同目录的本地数据文件。')
            if path.stat().st_size>8*1024*1024:raise ValueError('单表请控制在 8 MB 内。')
            with path.open('r',encoding='utf-8-sig',newline='') as f:
                it=csv.reader(f,delimiter='\t' if path.suffix.lower()=='.tsv' else ',',strict=True)
                t['columns']=next(it);t['rows']=[r for r in it if r]
        print(json.dumps(audit(**data),ensure_ascii=False,indent=2))
        return
    external={}
    if config:
        if config.stat().st_size>131072:raise ValueError('交接文件过大。')
        if handoff['version']!=SPEC['version']:raise ValueError('交接版本不匹配。')
        external=handoff['params']
        validate(external)
    result=plan(**(external|options))
    if config and 'tasks' in handoff and handoff['tasks']!=result.get('tasks'):
        tasks=handoff['tasks']
        people=set();prev=1
        if not isinstance(tasks,list) or len(tasks)!=5:raise ValueError('请检查任务数量。')
        for row in tasks:
            if (not isinstance(row,dict) or set(row)!={'day','people','name','work'} or
                type(row['day']) is not int or not prev<=row['day']<=external.get('days',7)
                or not isinstance(row['people'],list) or not row['people']
                or any(type(i)is not int or not 1<=i<=external.get('members',4) for i in row['people'])
                or not all(isinstance(row[k],str) and 0<len(row[k])<=400 and not re.search(r'[\x00-\x08\x0b-\x1f\x7f]',row[k]) for k in ('name','work'))):
                raise ValueError('交接文件里的任务安排不完整。')
            prev=row['day'];people.update(row['people'])
        if len(people)!=external.get('members',4):raise ValueError('仍有组员未被分配任务。')
        result['user_tasks_for_review']=tasks
    if output:
        ev=result.get('evidence')
        if ev is None:raise ValueError('需指定内置选题。')
        writer=csv.writer(sys.stdout,lineterminator='\n')
        writer.writerow(ev['columns']);writer.writerows(ev['rows'])
    else:print(json.dumps(result,ensure_ascii=False,indent=2))


if __name__=='__main__':
    try:
        cli()
    except (OSError, KeyError, TypeError, RecursionError, UnicodeError, json.JSONDecodeError, csv.Error):
        sys.exit('无法读取本地文件。请检查文件名、格式及 UTF-8 编码。')
    except ValueError as error:
        sys.exit(str(error))

