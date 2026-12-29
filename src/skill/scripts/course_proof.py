"""One portable evidence engine for public requests. The AI belongs to the host.

stdin is JSON. No expression, script, file name, header, proxy or secret is taken
from a tool argument. Public addresses must be individually previewed and approved.
"""
from __future__ import annotations
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

import course_review as review

HERE=Path(__file__).resolve().parent
BUNDLE=HERE/'course-evidence.cjs'
FIELDS=HERE.parent/'assets/course_public_fields.json'

def _index(proposal):
    db,official,*_=review._catalog()
    campus={}
    q=proposal if isinstance(proposal,dict) else {}
    if isinstance(proposal,str):
        try:q=json.loads(proposal[proposal.index('{'):proposal.rindex('}')+1])
        except (ValueError,TypeError,RecursionError):q={}
    checks=q.get('checks',[])if isinstance(q,dict)else []
    for n,c in enumerate(checks if isinstance(checks,list)and len(checks)<=8 else [],1):
        if not isinstance(c,dict):continue
        name=review.scrub(c.get('source'))[:170]
        rows=review.evidence(dict(source=name,name=name,kind='data',lead='',fields=[]),1)['campus'] if name else []
        campus['S'+str(n)]=[dict(name=t['name'],url=t['url'],status=t.get('status',''),asof=(t.get('requirement')or{}).get('asof',''),
                                 access=(t.get('requirement')or{}).get('text',''))for t in rows]
    spec=review.VERIFY_SPEC
    return dict(tables=db['tables']+spec['supplement'],books=db['books']|spec['supplementBooks'],
                aliases=db['aliases'],kinds=spec['kinds'],surveys=spec['surveys'],
                links={t['source']:official[t['source']]['url'] for t in db['tables'] if t.get('wave')},
                official=json.loads(FIELDS.read_text('utf8')),campus=campus)

def _call(request):
    binary=shutil.which('node')
    if not binary:raise ValueError('自动试读需要 Node.js 20 或更新版本。可直接用 luwen_course_verify、luwen_course_read 和 luwen_course_inspect 核对数据。')
    if not BUNDLE.is_file():raise ValueError('请在完整插件目录使用，源码版先运行 python src/build.py。')
    # No inherited model/API variables, Python hooks, external modules or node flags.
    allowed=('systemroot','windir','comspec','tmp','temp','tmpdir','lang','lc_all','path','no_proxy','https_proxy','http_proxy')
    env={k:v for k,v in os.environ.items()if k.lower() in allowed and (not k.lower().endswith('_proxy')or '@'not in v)}
    env['PYTHONDONTWRITEBYTECODE']='1'
    raw=json.dumps(request,ensure_ascii=False,separators=(',',':')).encode('utf8')
    local=request.get('mode')=='local-file'
    if len(raw)>(34 if local else 12)*1024*1024:raise ValueError('核验内容过长。')
    try:
        proc=subprocess.run([binary,str(BUNDLE),sys.executable]+(['--local-file'] if local else []),input=raw,capture_output=True,env=env,cwd=HERE,timeout=126,
                            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    except (OSError,subprocess.TimeoutExpired):
        raise ValueError('核验进程无法启动或超时。可以减少本轮地址数量。')from None
    if proc.returncode!=0:raise ValueError('请检查 Node.js 版本及插件文件。')
    try:result=json.loads(proc.stdout)
    except (ValueError,UnicodeError):raise ValueError('未能读取核验记录。')from None
    if result.get('error'):raise ValueError(str(result['error'])[:190])
    return result

def _bounds(scope,draft,feedback,next_step='none'):
    if scope not in ('project','sources'):raise ValueError('未知核查范围。')
    if scope=='sources' and (draft or feedback or next_step=='final'):
        raise ValueError('只查公开资料时不传首稿、复查稿，不生成方案。')

def _references(brief):
    # The dictionary maps identifiers, not available samples.
    from registry import suggest
    from discovery import parse_query
    q=review.scrub(brief)[:5000]
    return [dict(title=title,join=join,fields=fields[:6],type='字段目录，不能证明样本可用')
            for _,title,join,fields in suggest(q,parse_query(q)) if fields][:5]

def prepare(brief='',draft='',feedback='',proposal_json='',scope='project',final_text='',final_input='',changes_json=''):
    _bounds(scope,draft,feedback)
    if final_text or final_input or changes_json:
        if scope!='project' or any((brief,draft,feedback,proposal_json)) or not final_text or bool(final_input)==bool(changes_json):
            raise ValueError('复查方案请单独提交正文与上一轮输入或勘误清单。')
        if any(not isinstance(q,str) or len(q)>n for q,n in [(final_text,64000),(final_input,160000),(changes_json,64000)]):
            raise ValueError('复查材料超过上限。')
        return _call(dict(mode='check',scope=scope,answer=final_text,original=final_input,edits=changes_json))
    if proposal_json:
        return _call(dict(mode='preview',proposal=proposal_json,catalog=_index(proposal_json)))
    if scope=='sources' and not brief.strip():raise ValueError('请用 brief 说明需要的公开资料。')
    if scope=='project' and (not brief.strip()or not draft.strip()):raise ValueError('请先独立设计方案，再提供任务和首稿。')
    return _call(dict(mode='plan',scope=scope,brief=brief,draft=draft,feedback=feedback,catalogFields=_references(brief)))

def trial(proposal_json,confirmed_urls,brief='',draft='',feedback='',next_step='none',scope='project',prior_json=''):
    _bounds(scope,draft,feedback,next_step)
    if not isinstance(prior_json,str) or len(prior_json)>9600 or (prior_json and (next_step!='final' or scope!='project')):
        raise ValueError('上次的公开表头摘要仅用于整理同一任务的最终方案。')
    if next_step not in ('none','repair','final'):raise ValueError('未知整理方式。')
    if next_step!='none' and (not brief.strip() or (scope=='project' and not draft.strip())):raise ValueError('请提供资料查询，完整方案模式还需首稿。')
    if not isinstance(confirmed_urls,list)or any(not isinstance(q,str)for q in confirmed_urls):raise ValueError('请逐一核对链接。')
    return _call(dict(mode='read',scope=scope,proposal=proposal_json,catalog=_index(proposal_json),confirmed=confirmed_urls,brief=brief,draft=draft,feedback=feedback,next=next_step,prior=prior_json,catalogFields=_references(brief) if next_step!='none' else []))

def local_file(path,sheet='',keys=None,required=None,numeric=None,groups=None,include_notes=False,
               year=None,start=None,end=None,targets=None):
    """Local command only. Never a remote/MCP path parameter."""
    import base64,stat
    if not isinstance(path,str) or path.startswith(('\\\\','//')) or not path or any(x in path for x in ('\x00','://')):
        raise ValueError('只可在本机处理选定的表格。')
    f=Path(path)
    ext=f.suffix.casefold()
    if ext not in ('.xlsx','.ods','.csv','.tsv') or any(':' in part for part in f.parts[1:]) or f.is_symlink():
        raise ValueError('请选择本机的 XLSX、ODS、CSV 或 TSV 表格。')
    if not isinstance(sheet,str) or len(sheet)>200 or (sheet and ext not in ('.xlsx','.ods')):
        raise ValueError('请使用工作簿上的可见工作表名。')
    limit=(24 if ext=='.xlsx' else 8)*1048576
    try:
        target=f.resolve(strict=True)
        if str(target).startswith(('\\\\','//')) or target.suffix.casefold()!=ext:
            raise ValueError('请选择原表文件。')
        info=target.stat()
        if not stat.S_ISREG(info.st_mode) or not 0<info.st_size<=limit:raise ValueError('XLSX 限 24 MB，其他表格限 8 MB。')
        with target.open('rb') as fh:
            data=fh.read(limit+1)
        if not 0<len(data)<=limit:raise ValueError('请选择大小合适的非空文件。')
    except (OSError,OverflowError,RuntimeError):
        raise ValueError('请检查本机文件和读取权限。')from None
    choice=dict(keys=keys or [],numeric=numeric or [],required=required or [],groups=groups or [],
                includeNotes=include_notes,targets=targets or [])
    if any(v is not None for v in (year,start,end)):
        choice.update(year=year,start=start,end=end)
    return _call(dict(mode='local-file',sheet=sheet,choice=choice,
                      content=base64.b64encode(data).decode('ascii')))

def local_cli():
    import argparse
    p=argparse.ArgumentParser(description='在本机核对表头、缺失、数值和重复。列号从 1 开始。')
    p.add_argument('--file',dest='path',required=True)
    p.add_argument('--sheet',default='')
    for k in ('keys','numeric','required','groups'):
        p.add_argument('--'+k,type=int,nargs='+',default=[])
    p.add_argument('--include-notes',action='store_true',help='把单列的疑似尾注也计入核对')
    for k in ('year','start','end'):
        p.add_argument('--'+k,type=int)
    p.add_argument('--target',action='append',nargs='+',default=[],help='目标列名及其各个目标值，可重复指定多列')
    try:
        args=vars(p.parse_args(sys.argv[2:]))
        args['targets']=[dict(column=x[0],values=x[1:]) for x in args.pop('target')]
        result=local_file(**args)
        print(json.dumps(result,ensure_ascii=False))
    except (ValueError,TypeError)as e:
        print(json.dumps({'error':str(e)[:160]},ensure_ascii=False))
        sys.exit(2)

if __name__=='__main__':
    if sys.argv[1:2]==['local']:
        local_cli();sys.exit(0)
    if sys.argv[1:]not in (['prepare'],['trial']):raise SystemExit('用法：course_proof.py prepare 或 trial，标准输入传 JSON。')
    args=json.loads(sys.stdin.read(1024*1024))
    try:
        result=(prepare if sys.argv[1]=='prepare'else trial)(**args)
        print(json.dumps(result,ensure_ascii=False))
    except (ValueError,TypeError)as e:
        print(json.dumps({'error':str(e)[:180]},ensure_ascii=False));sys.exit(2)
