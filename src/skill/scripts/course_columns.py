"""Suggest from a closed list of consented headers. Does not read samples or call services."""
import json
import re
import unicodedata
from collections import Counter
from pathlib import Path

SYSTEM = json.loads((Path(__file__).resolve().parents[1] / 'assets/course_columns.json').read_text('utf8'))['system']
BAD = re.compile(r'[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]|(?:https?://|@|(?:sk-|ak-|ghp_|github_pat_|bearer\s+)[a-z0-9_-]{8,}|\d{11,})',re.I)


def _label(value,size):
    if not isinstance(value,str) or not value.strip() or len(value)>size or BAD.search(value):
        raise ValueError('仅使用已获准分享的简短标签，请去除链接、号码、邮箱及密钥。')
    return value


def _unique(pairs):
    result = dict(pairs)
    if len(result)!=len(pairs):
        raise ValueError('模型回复含重复字段。')
    return result


def suggest(fields, columns, reply_json=None):
    """Return a minimal host request, or validate all indices. Never auto-apply."""
    if not isinstance(fields,list) or not 1<=len(fields)<=160 or not isinstance(columns,list) or not 1<=len(columns)<=300:
        raise ValueError('请选择 1 至 160 项需求和 1 至 300 个表头。')
    names=[_label(c,200) for c in columns]
    if len({unicodedata.normalize('NFKC',c.strip()).lower() for c in names})!=len(names):
        raise ValueError('表头有重名。')
    pack=[]
    for i,f in enumerate(fields,1):
        if not isinstance(f,dict) or set(f)-{'name','unit'}:
            raise ValueError('只接受变量名称和单位。')
        unit=f.get('unit','')
        pack.append([i,_label(f.get('name'),500),_label(unit,2000) if unit!='' else ''])
    prompt=json.dumps(dict(fields=pack,columns=[[i,c] for i,c in enumerate(names,1)]),ensure_ascii=False,separators=(',',':'))
    if len(prompt)>32000:
        raise ValueError('本次表头和字段说明太长，请分批核对。')
    if reply_json is None:
        return dict(system=SYSTEM,input=prompt)
    error='模型回复的需求编号或列编号无法核对，请手动选列。'
    if not isinstance(reply_json,str) or len(reply_json)>16000 or not re.fullmatch(r'\s*\{\s*"pairs"\s*:\s*\[[\s,\[\]0-9-]*\]\s*\}\s*',reply_json):
        raise ValueError(error)
    try:
        data=json.loads(reply_json,object_pairs_hook=_unique)
    except (ValueError,RecursionError):
        raise ValueError(error) from None
    if not isinstance(data,dict) or set(data)!={'pairs'} or not isinstance(data['pairs'],list) or len(data['pairs'])!=len(fields):
        raise ValueError(error)
    positions={}
    for pair in data['pairs']:
        if not isinstance(pair,list) or len(pair)!=2 or any(type(x)!=int for x in pair):
            raise ValueError(error)
        i,j=pair
        if i in positions or not 1<=i<=len(fields) or not -1<=j<=len(names):
            raise ValueError(error)
        positions[i]=j
    used=Counter(positions.values())
    result=[]
    for i in range(1,len(fields)+1):
        j=positions[i]
        state='unknown' if j==0 else 'derived' if j==-1 else 'conflict' if used[j]>1 else 'suggested'
        result.append(dict(field=i,status=state,column=names[j-1] if state=='suggested' else ''))
    return dict(suggestions=result,confirmed=False)
