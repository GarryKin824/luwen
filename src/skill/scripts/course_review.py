"""Audit a host-written course proposal against its brief and bundled evidence.

The first draft is written by the host before this module is called. Input is
untrusted text, never a script, a network request or an instruction to open files.
"""
from functools import lru_cache
import json
from pathlib import Path
import re
import unicodedata

from atlas_data import dataset
import course


SPEC = json.loads((Path(__file__).resolve().parents[1] / 'assets/course_review.json').read_text('utf-8'))
VERIFY_SPEC = json.loads((Path(__file__).resolve().parents[1] / 'assets/course_verify.json').read_text('utf-8'))
VERSION = SPEC['version']
SYSTEM = '\n'.join(SPEC['audit'])
MAX_TEXT = 64000
MAX_REVIEW = 320000
MAX_PLAN_BYTES = 512 * 1024
MAX_INPUT_BYTES = 1024 * 1024

# Also applied to the model reply and imported plans. Never extract identity from
# free text or treat this filter as permission to submit confidential documents.
_REDACTIONS = [
    (r'[a-z][\w+.-]{0,30}://[^\s，。；]+|www\.[^\s，。；]+', '[链接]'),
    (r'(?<![A-Z0-9._%+-])[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b', '[邮箱]'),
    (r'\b(?:bearer\s+|sk-|ak-|ghp_|github_pat_|ms-)[a-z0-9_.-]{5,}', '[密钥]'),
    (r'(?:API\s*(?:key|密钥)|口令|密码|令牌|\btoken)(?:\s*[:：=]\s*|\s+)[\w-]{4,}', '[密钥]'),
    (r'(?:姓名|学生姓名|组长|成员姓名|联系人|主讲教师|授课教师|微信号?|QQ|学号|手机号?|电话|邮箱|电子邮件|姓名拼音)'
     r'\s*[：:]\s*[^ \r\n，；。,;]+', '[个人信息]'),
    (r'(?<!\d)(?:\+?86[\s-]?)?1[3-9](?:[\s-]?\d){9}(?!\d)|[0-9]{8,}[Xx]?', '[号码]'),
]
_REDACTIONS = [(re.compile(pattern, re.ASCII | re.I), mask) for pattern, mask in _REDACTIONS]


def scrub(value):
    if not isinstance(value, str):
        return ''
    value = re.sub(r'[\x00-\x08\x0b-\x1f\x7f\u200b-\u200f\u202a-\u202e\ud800-\udfff\u2066-\u2069\ufeff]', ' ', value)
    for pattern, replacement in _REDACTIONS:
        value = pattern.sub(replacement, value)
    return value.strip()


def _private_text(value):
    return '\n'.join(s for line in re.split(r'\r?\n', value) if (s := scrub(line)))


def _text(row, *keys):
    return {k: scrub(row.get(k)) for k in keys}


def _items(value):
    return value if isinstance(value, list) else []


def _norm(value):
    return ' '.join(unicodedata.normalize('NFKC', value).lower().split())


def _anchor(value):
    return re.sub(r'[\s*\x60_#]', '', _norm(value))


def _citation(full, excerpt):
    if not isinstance(excerpt, str):
        return ''
    part = _anchor(excerpt)
    if re.fullmatch(r'(?:[1-9]\d?|[一二两三四五六七八九十]+)(?:个人|人|天|分钟)',part):
        return scrub(excerpt) if re.search(r'(?<![0-9一二三四五六七八九十])'+re.escape(part)+r'(?!次)',full) else ''
    if len(part) < 4 or part not in full:
        return ''
    return scrub(excerpt)


def _params(mode='data', members=None, days=None, minutes=None):
    params = dict(mode=mode, members=members, days=days, minutes=minutes)
    if not isinstance(mode, str):
        raise ValueError('请核对作业类型。')
    supplied = {k: v for k, v in params.items() if v is not None}
    course.validate(dict(supplied, mode="data" if mode=="auto" else mode))
    return params


def _decode(reply):
    if not isinstance(reply, str) or len(reply) > MAX_REVIEW:
        raise ValueError('请提供不超过 32 万字的核对结果。')
    # Recover a fenced or prefaced answer without interpreting any markup.
    start, end = reply.find('{'), reply.rfind('}')
    if 0 <= start < end:
        try:
            return json.loads(reply[start:end + 1])
        except (ValueError, RecursionError):
            pass
    raise ValueError('核对结果应包含一份完整的 JSON 对象。保留首稿，只需重新核对。')


def _schedule(items, params, notes):
    members, days = params['members'], params['days']

    def valid(n):
        return type(n) is int and 1 <= n <= (days if days is not None else course.LIMITS['days'][1])

    tasks = []
    incomplete = False
    for i, task in enumerate(items[:100]):
        data = _text(task, 'name', 'work', 'output') if isinstance(task, dict) else {}
        if not (data.get('work') or data.get('output')):
            incomplete = True
            continue
        a = task.get('startDay', task.get('start'))
        b = task.get('endDay', task.get('day'))
        start = a if valid(a) else None
        day = b if valid(b) and (start is None or b >= start) else None
        max_people = members if members is not None else course.LIMITS['members'][1]
        people = sorted({n for n in _items(task.get('people')) if type(n) is int and 1 <= n <= max_people})
        if (start is None or day is None or not people or len(people) != len(task['people'])
                or not data['output'] or not data['work']):
            incomplete = True
        tasks.append(dict(name=data['name'] or f'任务 {i + 1}', start=start, day=day,
                          people=people, work=data['work'], output=data['output']))
    if all(t['start'] is not None for t in tasks):
        tasks.sort(key=lambda t: t['start'])
    assigned = {n for t in tasks for n in t['people']}
    if not tasks:
        notes.append('未收到可执行的分工，请补充任务。')
    elif members is not None and len(assigned) != members:
        notes.append('分工未覆盖所有人，请确认剩余组员的任务。')
    if len(items) > 100:
        notes.append('只列前 100 项任务，请对照首稿。')
    if incomplete:
        notes.append('分工有日期冲突或缺项，请在安排中补齐后再交接。')
    # Other dates may refer to prerequisites. Compare only stated durations.
    for task in tasks:
        if task['start'] is None or task['day'] is None:
            continue
        span = task['day'] - task['start'] + 1
        duration = re.search(r'(?:^|[，,。；;：:\n])\s*(?:须持续|至少用|至少需要|需持续|连续|持续)\s*([0-9]{1,3})\s*(?:个工作日|天)', task['work'])
        if duration and int(duration[1]) > span:
            notes.append(f"{task['name']}的说明中有 {int(duration[1])} 天的工期，超出排期的 {span} 天，请核对日期。")
    return tasks


def _materials(items, notes):
    result = []
    for row in items[:60]:
        if not isinstance(row, dict):
            continue
        m = _text(row, 'name', 'source', 'lead', 'scope', 'test', 'backup')
        m['name'] = m['name'] or m['source']
        if not m['name']:
            continue
        kind = row.get('kind')
        m['kind'] = kind if isinstance(kind, str) and kind in SPEC['kinds'] else 'course'
        m['fields'] = []
        fields = _items(row.get('fields'))
        for field in fields[:160]:
            if isinstance(field, dict):
                f = _text(field, 'name', 'column', 'unit')
                f['name'] = f['name'] or f['column']
                if f['name']:
                    m['fields'].append(f)
        if len(fields) != len(m['fields']):
            notes.append(m['name'] + '有字段说明不完整，请查看首稿。')
        result.append(m)
    if not result:
        notes.append('未能提取材料清单，请检查首稿中的出处。')
    return result


@lru_cache(maxsize=1)
def _catalog():
    data = dataset()
    routing = data['routing']
    official = {s['id']: s for s in data['sources']}
    aliases = routing['aliases']
    campus = [s for s in data['sources'] if s['kind'] == '馆藏']
    claimed = {_norm(a) for s in campus for a in aliases.get(s['id'], [])}
    names = {}
    for s in campus:
        key = s['id']
        # Subject tags also include ordinary words and country names. Only use
        # unclaimed uppercase acronyms as additional aliases.
        acronyms = [v for v in s.get('tags', []) if re.fullmatch('[A-Z]{3,}', v) and _norm(v) not in claimed]
        names[key] = {_norm(a) for a in [s['name'], s.get('full'), *aliases.get(key, []), *acronyms] if a}
    tables = {t['source']: t for t in routing['tables']}
    titles = {key: {_norm(a) for a in [key, t['title'], *t.get('aliases', []), *aliases.get(key, [])] if a}
              for key, t in tables.items()}
    return routing, official, names, tables, titles


def _acronyms(text):
    # A word in a sentence can also be a registered source name. Only rely on
    # its acronym casing there. Entire source and material names still match.
    raw = unicodedata.normalize('NFKC', text)
    words = re.findall(r'(?<![A-Za-z0-9])[A-Za-z]{3,}(?![A-Za-z0-9])', raw)
    return {w.lower() for w in words if re.search('[A-Z].*[A-Z]', w)}


def _explicit(alias, text, acronyms):
    if len(alias) < 3 or alias not in text:
        return False
    if re.fullmatch('[a-z]+', alias) and alias not in acronyms:
        return False
    if re.fullmatch(r'[a-z0-9][a-z0-9+ .:_/-]*', alias):
        return bool(re.search(r'(?<![a-z0-9])' + re.escape(alias) + r'(?![a-z0-9])', text))
    return bool(re.search(r'[\u3400-\u9fff]', alias))


def _rank(index, material, *, exact_source=False):
    if material['kind'] in ('collect', 'make'):
        return []
    source, name = _norm(material['source']), _norm(material['name'])
    if exact_source:
        exact = sorted(key for key, names in index.items() if source in names)
        if exact:
            return exact
    context = material['source'] + ' ' + material['name']
    if material['kind'] in ('campus', 'publication'):
        context += ' ' + material['lead']
    where = _norm(context)
    context_words = _acronyms(context)

    def score(alias):
        if alias in (source, name):
            return 4
        if _explicit(alias, source, context_words):
            return 3
        return 1 if _explicit(alias, where, context_words) else 0

    ranked = []
    for key, names in index.items():
        rank = max(map(score, names), default=0)
        if rank:
            ranked.append((-rank, key))
    return [key for _, key in sorted(ranked)]


def evidence(material, days):
    """Resolve explicit sources, then look for exact, case-sensitive column codes."""
    routing, official, names, tables, titles = _catalog()
    campus = course.campus(_rank(names, material)[:4], days if days is not None else 1)
    if days is None:
        for hit in campus:
            hit['due'] = None
            if hit['status'] == '试用' and hit['access'] != 'expired':
                hit['access'] = 'unknown'
    keys = _rank(titles, material, exact_source=True)
    registry = [dict(source=k, title=tables[k]['title'], url=official[k]['url'], note=tables[k].get('note', ''))
                for k in keys]
    fields = []
    for f in material['fields']:
        column = f['column']
        matches = []
        if column:
            for key in keys:
                table = tables[key]
                for book_id in table.get('books', []):
                    book = routing['books'][book_id]
                    if column not in book['fields']:
                        continue
                    hit = dict(source=key, title=table['title'], column=column, label=book['fields'][column],
                               kind=VERIFY_SPEC['kinds'].get(book_id,'field'),
                               url=book['url']+(column if book_id=='nbs'else''), date=book.get('date', ''))
                    sample = routing['samples'].get(key)
                    if sample and column in sample['counts']:
                        hit['sample'] = {k: sample[k] for k in ('rows', 'url', 'label', 'date')}
                        hit['sample']['filled'] = sample['counts'][column]
                    matches.append(hit)
        status = 'unverified' if column else 'unspecified'
        if matches:
            status = 'ambiguous' if len({m['source'] for m in matches}) > 1 else 'dictionary'
        fields.append(dict(name=f['name'], column=column, status=status, matches=matches))
    return dict(campus=campus, registry=registry, fields=fields)


def _reported_samples(samples, materials):
    """Retain only bounded summaries that still refer to the same material."""
    def counts(row, names):
        return {k: row[k] for k in names if k in row
                and (row[k] is None or type(row[k]) is int and 0 <= row[k] <= 9_999_999)}

    results = []
    for row in _items(samples)[:60]:
        if not isinstance(row, dict):
            continue
        index = row.get('material')
        if type(index) is not int or not 1 <= index <= len(materials):
            continue
        summary = counts(row, ('rows', 'columns', 'complete', 'duplicateKeys', 'badKeys', 'minimum',
                               'scopedRows', 'invalidYears'))
        if not summary.get('rows') or not summary.get('columns'):
            continue
        fields = []
        expected = materials[index - 1]['fields']
        for fact, target in zip(_items(row.get('fields')), expected):
            if not isinstance(fact, dict):
                break
            item = _text(fact, 'name', 'column', 'actual', 'status')
            if item['name'] != target['name'] or item['column'] != target['column']:
                break
            if item['status'] not in ('exact', 'mapped', 'missing', 'suggest', 'unspecified'):
                break
            fields.append(item | counts(fact, ('valid', 'missing', 'numeric')))
        if len(fields) == len(expected):
            results.append(dict(**summary, origin='reported', material=index, fields=fields))
    return results


def _separate(brief):
    lines = brief.strip().splitlines()
    direction = ''
    suffix = 2 if lines and lines[-1].startswith(('作业类型：','可用条件：')) else 1
    if len(lines)>=suffix and lines[-suffix] in [SPEC['prepare'], *SPEC.get('previousPrepare', [])]:
        del lines[-suffix:]
        if lines and lines[-1].startswith(('已有方向：','自己的想法：')):
            direction = lines.pop().split('：',1)[1].strip()
    return '\n'.join(lines), direction


def _assess(obj, params, brief='', draft='', *, imported=False):
    if not any(isinstance(item, dict) for key in ('requirements', 'materials', 'tasks')
               for item in _items(obj.get(key))):
        raise ValueError('没有读到核对明细，请保留首稿并检查核对格式。')
    warnings = []
    if imported:
        warnings.append('交接文件未附原题和首稿。条款对应关系待复核，补充作为建议。资料证据已按本机目录重查。')
    question, answer = _anchor(brief), _anchor(draft)
    requirements, anchors = [], []
    rules = _items(obj.get('requirements'))
    for r in rules[:120]:
        if not isinstance(r, dict) or not scrub(r.get('rule')):
            continue
        item = _text(r, 'rule', 'fix')
        quote = _citation(question, r.get('quote')) if not imported else ''
        proof = _citation(answer, r.get('proof')) if not imported else ''
        if item['fix'] and (quote or imported and r.get('status') == 'amend'):
            item['status'] = 'amend'
        elif quote and proof:
            item['status'] = 'linked'
        else:
            item['status'] = 'open'
        requirements.append(item)
        anchors.append(dict(quote=quote, proof=proof))
    if not requirements:
        warnings.append('未能逐项提取作业要求，请对照原文。')
    raw = _items(obj.get('materials'))
    materials = _materials(raw, warnings)
    if len(rules) != len(requirements) or len(raw) != len(materials):
        warnings.append('部分条目无法解析，请对照首稿。')
    tasks = _schedule(_items(obj.get('tasks')), params, warnings)
    protocol = re.compile(r'\b(?:availability|sourceBrief|review_json|field_edits|use_data|public_only|sampleCounts)\b|\b(?:members|days|minutes)\b.{0,60}(?:null|undefined|为空|未填|[:=])',re.I)
    def notice(s):
        if not re.search(r'[\u4e00-\u9fff]', s):
            return s
        return re.sub(r'\b[A-Za-z]+\b', lambda m: SPEC['noticeLabels'].get(m[0],m[0]), s, flags=re.ASCII)
    alerts = [notice(s) for s in map(scrub, _items(obj.get('alerts'))) if s and not protocol.search(s)]
    if not imported and len(_items(obj.get('alerts'))) > 40:
        warnings.append('只列前 40 条提醒，请对照首稿。')
        alerts = alerts[:40]
    result = _text(obj, 'title', 'first', 'pass', 'fallback')
    result['title'] = result['title'] or '课程作业'
    if not result['first'] or not result['pass']:
        warnings.append('先定好试做步骤和通过条件，再扩大工作量。')
    if not result['fallback']:
        warnings.append('缺少受阻时的备选，请确认是否需要向老师说明。')
    result['samples'] = []
    if imported and obj.get('samples'):
        warnings.append('随附样本统计来自提交人。请用原表重新核对，未用作已验证结果。')
        result['samples'] = _reported_samples(obj['samples'], materials) if len(raw) == len(materials) else []
    return dict(version=VERSION, params=params, **result, requirements=requirements, materials=materials,
                tasks=tasks, alerts=alerts, anchors=anchors, warnings=list(dict.fromkeys(warnings)),
                evidence=[evidence(m, params['days']) for m in materials])


def _followup(brief, direction, draft, params):
    # Preserve a clean first reply byte-for-byte. Only redact the affected lines.
    lines = [line if scrub(line)==line.strip() else scrub(line) for line in draft.strip().split('\n')]
    minutes = params['minutes']
    given = []
    if params['members'] is not None:
        given.append(f"{params['members']}人")
    if params['days'] is not None:
        given.append(f"{params['days']}天")
    if minutes is not None:
        given.append(f'汇报{minutes}分钟' if minutes else '无需汇报')
    prompt = '\n'.join(x for x in (brief, '自己的想法：'+direction if direction else '', SPEC['prepare'],
                      '可用条件：'+'，'.join(given)+'。' if given else '') if x)
    return dict(messages=[dict(role="user",content=prompt),dict(role="assistant",content='\n'.join(lines)),
                          dict(role="user",content=SPEC['followup'])])


def review(brief, draft, mode='auto', members=None, days=None, minutes=None, review_json=None, direction='', feedback='', stage='organize'):
    """Build a direct conversation, prepare an optional checklist, or check submitted JSON locally."""
    params = _params(mode, members, days, minutes)
    if any(not isinstance(v, str) or len(v) > MAX_TEXT for v in (brief, draft, direction, feedback)):
        raise ValueError('作业说明和首稿请各控制在 64000 字内。')
    if stage not in ('followup', 'organize'):
        raise ValueError('无法识别课程步骤。')
    original = draft
    brief, draft = _private_text(brief), _private_text(draft)
    brief, inherited = _separate(brief)
    direction = _private_text(direction) or inherited
    if None in (members,days,minutes) and (Path(__file__).parent/'course-evidence.cjs').is_file():
        import course_proof
        if course_proof.shutil.which('node'):
            hint=course_proof._call(dict(mode='conditions',brief=brief))
            params=_params(mode,**{k:params[k] if params[k] is not None else hint.get(k)
                                  for k in ('members','days','minutes')})
            members,days,minutes=(params[k] for k in ('members','days','minutes'))
    if (not brief and not direction) or not draft:
        raise ValueError('请先提供脱敏的作业说明和独立完成的首稿。')
    if stage == 'followup':
        if review_json is not None or feedback:
            raise ValueError('复查首稿阶段只需提供题面、首稿和小组条件。')
        return _followup(brief, direction, original, params)
    if review_json is None:
        payload = dict(brief=brief, direction=direction, availability=dict(members=members,days=days,minutes=minutes), draft=draft)
        if feedback:
            payload['feedback'] = _private_text(feedback)
        return dict(system=SYSTEM, input=json.dumps(payload, ensure_ascii=False, separators=(',', ':')))
    return _assess(_decode(review_json), params, brief, draft)


def handoff(plan_json):
    """Allowlist the v2 core. Recompute evidence and ignore the sender's verdicts."""
    if not isinstance(plan_json, str) or len(plan_json.encode('utf-8')) > MAX_PLAN_BYTES:
        raise ValueError('请提供 512 KiB 内的课程交接 JSON。')
    try:
        plan = json.loads(plan_json)
    except (ValueError, RecursionError):
        raise ValueError('无法读取交接 JSON。') from None
    if not isinstance(plan, dict) or plan.get('version') != VERSION:
        raise ValueError('请提供 luwen.course.v2 交接文件。旧版可使用 course.py --plan。')
    params = plan.get('params')
    if not isinstance(params, dict) or set(params) != {'mode', 'members', 'days', 'minutes'}:
        raise ValueError('请检查交接文件的作业类型、人数、天数和汇报时长。')
    return _assess(plan, _params(**params), imported=True)
