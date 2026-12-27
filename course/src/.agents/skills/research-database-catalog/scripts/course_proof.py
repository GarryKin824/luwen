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
    db=review._catalog()[0]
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
    return {**{k:db[k]for k in ('tables','books','aliases')},'kinds':review.VERIFY_SPEC['kinds'],'official':json.loads(FIELDS.read_text('utf8')),'campus':campus}

def _call(request):
    binary=shutil.which('node')
    if not binary:raise ValueError('自动试读需要 Node.js 20 或更新版本。可直接用 luwen_course_verify、luwen_course_read 和 luwen_course_inspect 核对数据。')
    if not BUNDLE.is_file():raise ValueError('请在完整插件目录使用，源码版先运行 make_lab.py。')
    # No inherited model/API variables, Python hooks, external modules or node flags.
    allowed=('systemroot','windir','comspec','tmp','temp','tmpdir','lang','lc_all','path','no_proxy','https_proxy','http_proxy')
    env={k:v for k,v in os.environ.items()if k.lower() in allowed and (not k.lower().endswith('_proxy')or '@'not in v)}
    env['PYTHONDONTWRITEBYTECODE']='1'
    raw=json.dumps(request,ensure_ascii=False,separators=(',',':')).encode('utf8')
    if len(raw)>12*1024*1024:raise ValueError('核验内容过长。')
    try:
        proc=subprocess.run([binary,str(BUNDLE),sys.executable],input=raw,capture_output=True,env=env,cwd=HERE,timeout=126,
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

def prepare(brief='',draft='',feedback='',proposal_json='',scope='project'):
    _bounds(scope,draft,feedback)
    if proposal_json:
        return _call(dict(mode='preview',proposal=proposal_json,catalog=_index(proposal_json)))
    if scope=='sources' and not brief.strip():raise ValueError('请用 brief 说明需要的公开资料。')
    if scope=='project' and (not brief.strip()or not draft.strip()):raise ValueError('请先独立设计方案，再提供任务和首稿。')
    return _call(dict(mode='plan',scope=scope,brief=brief,draft=draft,feedback=feedback))

def trial(proposal_json,confirmed_urls,brief='',draft='',feedback='',next_step='none',scope='project'):
    _bounds(scope,draft,feedback,next_step)
    if next_step not in ('none','repair','final'):raise ValueError('未知整理方式。')
    if next_step!='none' and (not brief.strip() or (scope=='project' and not draft.strip())):raise ValueError('请提供资料查询，完整方案模式还需首稿。')
    if not isinstance(confirmed_urls,list)or any(not isinstance(q,str)for q in confirmed_urls):raise ValueError('请逐一核对链接。')
    return _call(dict(mode='read',scope=scope,proposal=proposal_json,catalog=_index(proposal_json),confirmed=confirmed_urls,brief=brief,draft=draft,feedback=feedback,next=next_step))

if __name__=='__main__':
    if sys.argv[1:]not in (['prepare'],['trial']):raise SystemExit('用法：course_proof.py prepare 或 trial，标准输入传 JSON。')
    args=json.loads(sys.stdin.read(1024*1024))
    try:
        result=(prepare if sys.argv[1]=='prepare'else trial)(**args)
        print(json.dumps(result,ensure_ascii=False))
    except (ValueError,TypeError)as e:
        print(json.dumps({'error':str(e)[:180]},ensure_ascii=False));sys.exit(2)
