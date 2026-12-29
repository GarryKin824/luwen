"""Audit a host-written course proposal against its brief and bundled evidence.

The first draft is written by the host before this module is called. Input is
untrusted text, never a script, a network request or an instruction to open files.
"""
from functools import lru_cache
from datetime import date, timedelta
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
def _contact(match):
    # 组长 is also a role heading. Preserve instructions, not a person's name.
    if re.match(r'组长\s*[：:]\s*(?:负责|提交|核对|核验|按时|收集|整理|汇总|上传|检查|分配|主持|协调|撰写|撰稿|汇报|'
                r'开场|制作|统计|复核|推进|组织|完成|跟进|审核|整合|交付|统筹|计算|编写|安排)', match[0]):
        return match[0]
    return '[个人信息]'


def _number(match):
    value = match[0]
    left = match.string[max(0, match.start() - 16):match.start()]
    right = match.string[match.end():match.end() + 18]
    if (not re.fullmatch(r'[0-9]{8,13}', value) or re.fullmatch(r'1[3-9][0-9]{9}', value)
            or re.search(r'(?:账号|账户|学号|证件|号码|电话|手机|编号|编码|身份|QQ|联系|姓名|工号|住址|订单|ID)\s*[:：]?\s*$', left, re.I)):
        return '[号码]'
    if (re.fullmatch(r'(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])', value)
            and re.search(r'日期|到|至|期间|年末|开始|结束|截止|起止|[-~—]', left + right)):
        return value
    if re.match(r'\s*(?:千元|亿元|万元|人民币|美元|元|万人|人次|人(?!员|姓名)|万册|册|次|件|套|户|家|吨|千瓦时|兆瓦时|'
                r'MWh|kWh|平方公里|平方千米|公里|千米|公顷|辆|条记录|笔|份)', right, re.I):
        return value
    return '[号码]'


_REDACTIONS = [
    (r'[a-z][\w+.-]{0,30}://[^\s，。；]+|www\.[^\s，。；]+', '[链接]'),
    (r'(?<![A-Z0-9._%+-])[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b', '[邮箱]'),
    (r'\b(?:bearer\s+|sk-|ak-|ghp_|github_pat_|ms-)[a-z0-9_.-]{5,}', '[密钥]'),
    (r'(?:API\s*(?:key|密钥)|口令|密码|令牌|\btoken\b)\s*[:：=]?\s*[\w-]{4,}', '[密钥]'),
    (r'(?:姓名|学生姓名|组长|成员姓名|联系人|主讲教师|授课教师|微信号?|QQ|学号|手机号?|电话|邮箱|电子邮件|姓名拼音)'
     r'\s*[：:]\s*[^ \r\n，；。,;]+', _contact),
    (r'(?<!\d)(?:\+?86[\s-]?)?1[3-9](?:[\s-]?\d){9}(?!\d)|[0-9]{8,}[Xx]?', _number),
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


_MACHINE = re.compile(
    r'\b(?:members|days|minutes|availability|sourceBrief|review_json|sampleCounts|reviewNote|use_data|public_only|'
    r'field_edits|checkedUTC|joinKeys)\b.{0,65}(?:\bnull\b|undefined|为空|未填|缺失|待定|参数|字段|[:=])|'
    r'(?:\bnull\b|undefined|字段|参数).{0,35}\b(?:members|days|minutes|availability|sourceBrief)\b|'
    r'\b(?:availability|sourceBrief|review_json|sampleCounts|field_edits|public_only|use_data)\b|'
    r'系统提示词|内部参数|程序字段|输入\s*JSON\s*(?:中|的|缺少)|返回\s*JSON\s*对象', re.ASCII | re.I)


def _student(value):
    """Remove protocol chatter from generated text without dropping a separate finding."""
    parts = []
    for sentence in re.split(r'(?<=[。！？])|\r?\n', scrub(value)):
        if _MACHINE.search(sentence):
            sentence = '，'.join(s for s in re.split('[,，;；]', sentence) if not _MACHINE.search(s)
                                and not re.search(r'(?:^|\s)(?:members|days|minutes|null|undefined)(?:\s|$|均)', s, re.I)).strip()
        parts.append(sentence)
    return ''.join(parts).strip()


def _text(row, *keys):
    return {k: _student(row.get(k)) for k in keys}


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
        return _student(excerpt) if re.search(r'(?<![0-9一二三四五六七八九十])'+re.escape(part)+r'(?!次)',full) else ''
    if len(part) < 4 or part not in full:
        return ''
    return _student(excerpt)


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


def _individual_steps(task, roles):
    """Separate a complete list of actions, preserving shared instructions."""
    pieces = [s.strip() for s in re.split(r'[，,；;、\n]', task['work']) if s.strip()]
    actions, rest = pieces[:len(roles)], pieces[len(roles):]
    outputs = [s.strip() for s in re.split('[、，,；;]', task['output'])]
    label = (r'^(?:组员|成员|队员)?\s*([A-J]|一人|1人)\s*[：:]?\s*'
             r'(?=负责|摘录|核|复核|校对|整理|记录|收集|查|撰写|写|计算|算|做|绘|制|起草|汇总|分析|讲|提交|交给|检查|设计|调研|采访|填写|填表)')
    labels = [m[1] if (m := re.match(label, s)) else None for s in actions]
    propose = all(r in ('一人', '1人') for r in labels)
    if (len(actions) != len(roles) or (not propose and set(labels) != set(roles))
            or any(re.match(r'^(?:组员|成员|队员)?\s*(?:[A-J]|一人|1人)', s) for s in rest)):
        return []
    items = []
    for i, part in enumerate(actions):
        action = re.sub(r'^(?:一人|1人)\s*[：:]?\s*', '', part) if propose else part
        work = ('建议主责（可调整）：' if propose else '') + '，'.join([action, *rest])
        output = task['output']
        period = re.search(r'[0-9]{4}\s*[-—–~至到]\s*[0-9]{4}\s*(?:年卷|卷|年)', part)
        if propose and len(outputs) == len(roles) and all(outputs):
            output = outputs[i]
        elif period and period[0] not in output:
            output += '（' + period[0] + '）'
        items.append(dict(task, people=[i + 1 if propose else roles.index(labels[i]) + 1], work=work, output=output))
    return items


_REFS = {key: re.compile(pattern) for key, pattern in SPEC['taskReferences'].items()}


def _task_references(tasks, members, context, materials):
    """Only clarify generated actions identifying an established teammate."""
    roles = {}
    if (members or 0) > 1 and not _REFS['custom'].search(context):
        for a, b in _REFS['roster'].findall(context):
            key = a or b
            n = ord(key) - 64
            if n <= members:
                roles[key] = n
    columns = any(f[k].lower() in ('first', 'pass') for m in materials
                  for f in m['fields'] for k in ('name', 'column'))

    def actor(match):
        keys = re.findall('[A-J]', match[2])
        if not all(r in roles for r in keys):
            return match[0]
        return match[1] + '组员 ' + '、'.join(str(roles[r]) for r in keys) + ' '

    for task in tasks:
        for key in ('work', 'output'):
            if not columns:
                task[key] = _REFS['pilot'].sub(r'\1试做建议和通过条件', task[key])
            if roles:
                task[key] = _REFS['actor'].sub(actor, task[key])


def _owners(tasks, members, draft, notes):
    """Only a fresh model review can propose owners. Imports have no draft."""
    if not members or members <= 1 or not draft or not tasks:
        return
    roles = 'ABCDEFGHIJ'[:members]
    custom = _REFS['custom'].search(draft)
    grouped = len(tasks) > 1 and all(len(t['people']) == members for t in tasks)
    if not custom:
        rows, next_member, letters = [], 0, False
        for task in tasks:
            desc = task['name'] + task['work']
            if len(task['people']) != members or re.search('全组|全员|共同|一起|每人|人人|各自|人各|试讲|排练|彩排|碰头|集体', desc):
                rows.append(task)
                continue
            split = _individual_steps(task, roles)
            if split and (grouped or not split[0]['work'].startswith('建议主责')):
                letters |= not split[0]['work'].startswith('建议主责')
                rows.extend(split)
            elif not grouped or re.search(r'[A-J](?![A-Za-z])|组员|成员|队员|一人|1人|负责人|组长|互核|互审|互换|交叉|讨论|分头|待分配|待定', desc):
                rows.append(task)
            else:
                rows.append(dict(task, people=[next_member % members + 1], work='建议主责（可调整）：' + task['work']))
                next_member += 1
        if len(rows) <= 100:
            tasks[:] = rows
            if letters:
                notes.append(f"分工按{'、'.join(roles)}依次对应组员 1 至 {members} 拟排，请核对。")
    def owner(t):
        if re.search('全组|全员|共同|一起|每人|人人|集体', t['name'] + t['work']):
            return None
        return (re.match(r'^(?:队长|队员|组长|组员|成员|同学)?\s*([A-J])(?![A-Za-z0-9]|\s*[组类区站点方案超])', t['name'])
                or re.match(r'^(?:队长|队员|组长|组员|成员|同学)?\s*([A-J])\s*(?:负责|主责|牵头)(?!.*[，,、；;]\s*[A-J])', t['work']))

    names = [owner(t) for t in tasks]
    tagged = [(m[1], task) for m, task in zip(names, tasks) if m and m[1] in roles]
    if {r for r, _ in tagged} != set(roles):
        return
    if not all(len(t['people']) == members for _, t in tagged) and (
            not all(len(t['people']) == 1 for _, t in tagged) or len({t['people'][0] for _, t in tagged}) != 1):
        return
    if not all(re.search(rf'(?:队长|队员|组长|组员|成员|同学)\s*{r}(?![A-Za-z])|(?<![A-Za-z]){r}\s*(?:同学|负责|担任|队长|组长)', draft) for r in roles):
        return
    if custom:
        notes.append('分工中角色与编号重复，请按已约定的编号核对每项交付。')
        return
    for role, task in tagged:
        task['people'] = [roles.index(role) + 1]
    notes.append(f"分工按{'、'.join(roles)}依次对应组员 1 至 {members} 拟排，请核对。")


def _schedule(items, params, notes, draft=''):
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
    _owners(tasks, members, draft, notes)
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


def catalog_gate(material):
    """Use a publisher's independent identifiers to resolve shared names."""
    identity = _norm(' '.join(str(material.get(k) or '') for k in ('source','name')))
    context = _norm(' '.join([identity, *(str(material.get(k) or '') for k in ('page','lead','scope')),
                             *(f.get('name','') for f in material.get('fields',[]))]))
    selected = {}
    for word, rule in _catalog()[0].get('homonyms',{}).items():
        if not _explicit(word, context, {word}):
            continue
        hits = [key for key, hints in rule['hints'].items() if any(
            h in context if re.search(r'[\u3400-\u9fff]',h) else _explicit(h,context,{h}) for h in hints)]
        selected[word] = hits[0] if len(hits)==1 else rule['default'] if not hits else ''
    dates = identity + ' ' + ' '.join(str(material.get(k) or '') for k in ('scope','start','end'))
    years = {int(y) for y in re.findall(r'(?<!\d)(?:19|20)\d{2}(?!\d)', _norm(dates))}

    def period(t):
        if not years or t.get('wave'):
            return True
        if t.get('fixedPeriod'):
            return t.get('end') in years and (len(years)==1 or t.get('start') in years)
        return ((not t.get('start') or max(years) >= t['start']) and
                (not t.get('end') or min(years) <= t['end']))

    return (lambda key, word: selected.get(_norm(word),key)==key), period


def _rank(index, material, *, exact_source=False, gate=None):
    if material['kind'] in ('collect', 'make'):
        return []
    source, name = _norm(material['source']), _norm(material['name'])
    allows, period = gate or catalog_gate(material)
    if exact_source:
        index = {k:v for k,v in index.items() if period(_catalog()[3].get(k,{}))}
        exact = sorted(key for key, names in index.items() if source in names and allows(key,source))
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
        rank = max((score(a) for a in names if allows(key,a)), default=0)
        if rank:
            ranked.append((-rank, key))
    return [key for _, key in sorted(ranked)]


def survey(material):
    name = _norm(material['source'] + ' ' + material['name'])
    product = next((p for p in VERIFY_SPEC['surveys'] if re.search(p['match'], name, re.I)), None)
    if not product:
        return None
    years = r'(?<!\d)(?:19|20)\d{2}(?!\d)'
    name += ' ' + re.split(r'[;。]|若|备选|改用|替代|fallback',_norm(material.get('scope', '')),1)[0]
    requested = set(re.findall(years, name))
    sid = product['years'].get(next(iter(requested))) if len(requested)==1 and not re.search(product['exclude'], name, re.I) else None
    routing = _catalog()[0]
    table = next((t for t in routing['tables'] + VERIFY_SPEC['supplement'] if t['source'] == sid), None)
    key = table['books'][0] if table else None
    book = VERIFY_SPEC['supplementBooks'].get(key) or routing['books'].get(key, {})
    return dict(source=sid, table=table, book=book, pattern=product['item'])


def agrees(book, code, name):
    rules = book.get('concepts', {})
    named = [fields for pattern, fields in rules.items() if re.search(pattern, name, re.I)]
    return not named or any(code in cols for cols in named) or not any(code in cols for cols in rules.values())


def _check_items(materials, front, tasks, warnings):
    scoped = [(m, s) for m in materials if (s := survey(m))]
    if not scoped:
        return
    dropped = False

    def clean(value, which, name=''):
        def replace(match):
            nonlocal dropped
            code, book = match[0], which['book']
            if code in book.get('fields', {}) and agrees(book, code, name or value):
                return code
            dropped = True
            return '（按同轮码本核对题号）'
        return re.sub(which['pattern'], replace, value, flags=re.I)

    for m, s in scoped:
        for f in m['fields']:
            if clean(f['column'], s, f['name']) != f['column']:
                f['column'] = ''
        for key in ('lead', 'test'):
            m[key] = clean(m[key], s)
    if len({s['source'] for _, s in scoped}) == 1:
        s = scoped[0][1]
        for key in ('first', 'pass'):
            front[key] = clean(front[key], s)
        for task in tasks:
            for key in ('name', 'work', 'output'):
                task[key] = clean(task[key], s)
    if dropped:
        warnings.append('部分题号缺少同轮码本依据或题义不符，先按变量含义查原题，再选列。')


def evidence(material, days):
    """Resolve explicit sources, then look for exact, case-sensitive column codes."""
    routing, official, names, tables, titles = _catalog()
    gate = catalog_gate(material)
    campus = course.campus(_rank(names, material, gate=gate)[:4], days if days is not None else 1)
    if days is None:
        for hit in campus:
            hit['due'] = None
            if hit['status'] == '试用' and hit['access'] != 'expired':
                hit['access'] = 'unknown'
    if material['kind'] == 'campus' and not campus:
        where = ' '.join(material[k] for k in ('source', 'name', 'lead'))
        material['kind'] = 'collect' if re.search('现场|实地|拦访|当面询问|自行采集', where) else 'course'
    wave = survey(material) if material['kind'] not in ('collect', 'make') else None
    keys = _rank(titles, material, exact_source=True, gate=gate)
    if wave:
        keys = [wave['source']] if wave['table'] else []
        if keys:
            tables = tables | {wave['source']:wave['table']}
    codebook = wave and re.search(r'码本|code[ -]?book|编码手册', material['name'], re.I)
    registry = [dict(source=k, title=tables[k]['title']+(' · 码本' if codebook else ''),
                     url=wave['book']['url'] if codebook else tables[k].get('url') or official[k]['url'], note=tables[k].get('note', ''))
                for k in keys]
    fields = []
    for f in material['fields']:
        column = f['column']
        matches = []
        if column:
            for key in keys:
                table = tables[key]
                for book_id in table.get('books', []):
                    book = VERIFY_SPEC['supplementBooks'].get(book_id) or routing['books'][book_id]
                    if column not in book['fields'] or not agrees(book,column,f['name']):
                        continue
                    hit = dict(source=key, title=table['title'], column=column, label=book['fields'][column],
                               kind=VERIFY_SPEC['kinds'].get(book_id,'field'),
                               url=book['url']+(column if book_id=='nbs'else''), date=book.get('date', ''))
                    if column in book.get('pages', {}):
                        hit['url'] += '#page='+str(book['pages'][column])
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
        if lines and lines[-1] == SPEC.get('consistency'):
            lines.pop()
        if lines and lines[-1].startswith(('已有方向：','自己的想法：')):
            direction = lines.pop().split('：',1)[1].strip()
    return '\n'.join(lines), direction


_DATE = re.compile(r'(?:下周[一二三四五六日天]|(?:\d{4}年)?\d{1,2}月\d{1,2}日|周[一二三四五六日天])'
                   r'(?:上午|中午|下午|晚上)?(?:[012]?\d:[0-5]\d|\d{1,2}时(?:\d{1,2}分)?)?', re.ASCII)


def _submission(brief, draft):
    """Keep typed facts only. A rubric weight must agree with the assignment."""
    source = re.sub(r'[ \t*]', '', unicodedata.normalize('NFKC', brief))
    results = []
    rubric = re.search('评分|分值|赋分|计分', source)
    if rubric:
        table = source[rubric.start():]
        scores = []
        for name, score in re.findall(r'(?:^|[|，。；\n、：*])\s*([\u4e00-\u9fff]{2,14})\s*([0-9]{1,3})\s*分(?!钟)', draft):
            if int(score) > 100 or re.search('个人|姓名|成员|组长|老师|总计|合计', name):
                continue
            # A PDF row may end with the points after a description.
            if re.search(name + r'(?:[：:|（(]*' + score + r'分(?!钟)|[^\n0-9]{0,90}[。|]' +
                         score + r'分?\|?(?:\n|$))', table):
                scores.append(f'{name} {score} 分')
        if scores:
            results.append('评分　' + '、'.join(dict.fromkeys(scores)))
    for clause in re.split('[。\n；]', source):
        matches = _DATE.findall(clause)
        if len(matches) != 1:
            continue
        if re.search('截止|提交|上交|上传|交稿', clause):
            results.append('提交　' + matches[0] + ('（北京时间）' if '北京时间' in clause else ''))
        elif re.search('展示|答辩|汇报|演讲', clause):
            results.append('展示　' + matches[0])
    talk = re.search(r'(?:讲述|汇报|演讲|展示)(\d{1,3})分钟[,，]?(?:另有|另加|另)?(\d{1,3})分钟答疑', source, re.ASCII)
    if talk:
        results.append(f'讲述 {talk[1]} 分钟，答疑 {talk[2]} 分钟')
    return list(dict.fromkeys(results))[:10]


def _cutoffs(stop, passed):
    """Extract only coverage criteria from the separate verification plan."""
    values = re.findall(r'(?:连续\s*(?:至少|不少于|≥|>=)?|至少连续|至少|不少于|≥|>=)\s*[0-9]{1,6}\s*'
                        r'(?:个?月|天|年|期|行|条|份|周)', unicodedata.normalize('NFKC', _student(stop)))
    known = _anchor(passed)
    return [v for v in list(dict.fromkeys(values))[:5] if _anchor(v) not in known]


def _rehearsal(body, brief, notes):
    """Keep the buffer and separately timed questions outside the speaking budget."""
    talk = re.search(r'(?:讲述|汇报|演讲|展示)([0-9]{1,3})分钟[,，]?(?:另有|另加|另)?([0-9]{1,3})分钟答疑', brief)
    for block in re.split(r'\r?\n\s*\r?\n', body):
        heading = re.search(r'([0-9]{1,3})分钟(?:讲述|展示|汇报|演讲)(?:时间)?(?:分配|安排|结构)', block)
        if not heading or re.search('含(?:提问|答疑)|答疑计入', block + brief):
            continue
        limit = int(talk[1] if talk else heading[1])
        parts, spare, ambiguous = [], 0, False
        for line in block[heading.start():].splitlines()[1:]:
            if not re.match(r'(?:[-•]|[0-9]+[.、])', line) or re.search(r'总计|合计|答疑[：:]?[0-9]|[0-9](?:分钟|秒)答疑', line):
                continue
            hits = re.findall(r'([0-9]{1,3}(?:\.[0-9]{1,2})?)(分钟|秒)', line)
            if not hits:
                continue
            if len(hits) > 1 or re.search(r'[0-9][-—至~][0-9]', line):
                ambiguous = True
                break
            seconds = int(float(hits[0][0]) * (60 if hits[0][1] == '分钟' else 1) + 0.5)
            if re.search('机动|预留', line):
                spare += seconds
            else:
                parts.append(seconds)
        spoken = sum(parts)
        total, budget = spoken + spare, limit * 60 - spare
        if ambiguous or not spare or not parts or total <= limit * 60:
            continue
        adjusted, elapsed, end = [], 0, 0
        for seconds in parts:
            elapsed += seconds
            start, end = end, int(elapsed * budget / spoken + 0.5) if spoken else 0
            adjusted.append(end - start)
        fix = '请重新安排机动时间。'
        if min(adjusted) > 0:
            fix = f"建议各段按原顺序改为 {'、'.join(map(str, adjusted))} 秒，机动 {spare} 秒，合计 {limit * 60} 秒。"
        qa = f'答疑另计 {int(talk[2]) * 60} 秒。' if talk else ''
        notes.append(f'讲述各段含机动共 {total} 秒，超出 {limit} 分钟上限 {total - limit * 60} 秒。' + fix + qa)


def _calendar(body, brief, notes):
    release = re.search(r'发布日[：:]?([0-9]{4})年([0-9]{1,2})月([0-9]{1,2})日', brief)
    if not release or '发布日后第1天' not in body or re.search(r'发布日(?:当天)?(?:为|算|是|=)第1天', body):
        return
    try:
        start = date(*map(int, release.groups()))
    except ValueError:
        return
    week = '一二三四五六日'

    def label(day):
        return f'{day} 周{week[day.weekday()]}'

    for number, prefix, dow in re.findall(r'第([0-9]{1,3})天[（(](下周|周)([一二三四五六日天])[）)]', body):
        if start.year > 9996:
            return
        day = start + timedelta(days=int(number))
        target = week.index(dow.replace('天', '日'))
        if day.weekday() == target:
            continue
        following = start + timedelta(days=7 - start.weekday() + target)
        extra = f'，下周{dow}是 {label(following)}' if prefix == '下周' else ''
        notes.append(f'按发布日次日为第 1 天，第 {number} 天是 {label(day)}{extra}，请核对排期。')
        break


def _collection_conflict(draft, tasks, materials):
    """Compare explicit totals for the same collection activity, never replace a reported count."""
    partial = re.compile(r'实际|实收|回收|已采|已收|有效|缺失|缺测|剔除|去重|抽查|试记|试扫|试采|试点|预试|子样本|其中|配额|'
                         r'每人|每组|各组|各自|人均|分批|第[一二三四五六七八九十0-9]+(?:批|组|轮|阶段)|至少|最多|不超过')
    count = re.compile(r'(计划(?:合计|共计?|采集|记录)?|合计|总计|共计?)约?([1-9][0-9]{0,7})'
                       r'(次(扫描|巡查|观察|观测|测量|采集|访谈)|[条行](?:(扫描|巡查|观察|观测|测量|采集|访谈)?记录)?)'
                       r'(?=$|[，,。；;、：:（(）)])')

    def claims(value, scope=''):
        for line in re.split(r'[。；;\n]', re.sub(r'[* \t]', '', value)):
            if partial.search(scope + line):
                continue
            for match in count.finditer(line):
                yield match[1].startswith('计划'), match[2], match[3], match[4] or match[5] or ''

    plans = [(n, unit, kind) for planned, n, unit, kind in claims(draft) if planned]
    kinds = {kind for _, _, kind in plans if kind}
    if len({n for n, _, _ in plans}) != 1 or len(kinds) != 1:
        return ''
    target, target_unit, kind = next(row for row in plans if row[2])
    per_row = any(kind in line and re.search(r'每(?:行|条记录).{0,32}(?:一次|一个.{0,6}时点)|每次.{0,18}一(?:行|条记录)', line)
                  for line in re.split(r'[。；;\n]', re.sub(r'[* \t]', '', draft)))
    checks = [('任务', t['name'] + t['work'], t['work'] + '；' + t['output']) for t in tasks]
    checks.extend(('采集表', m['name'], m['test']) for m in materials if m['kind'] == 'collect')
    for where, name, value in checks:
        for _, n, unit, activity in claims(value, name):
            if (n != target and (activity == kind if activity else kind in name)
                    and (per_row or unit.startswith('次') == target_unit.startswith('次'))):
                return (f'采集总量冲突。方案计划 {target} {target_unit}，分工中的{where}写了 {n} {unit}。'
                        '请先统一全组交付总量，实际回收数另记。')
    return ''


def _survey_limits(front, tasks, draft, instructions, warnings):
    """Carry the population and ordinal analysis forward without rewriting quotes or tasks."""
    if not re.search(r'问卷|调查', instructions + draft):
        return
    restricted = (re.search(r'本班|同班|同一班|单班|一个班', instructions)
                  or re.search(r'(?:只|仅)调查(?:本班|同班|一个班)|扩班.{0,8}(?:许可|同意)', draft))
    single = restricted and not re.search(
        r'不同班|多班|各班|不限(?:于)?(?:本班|同班|一个班)|(?<!不)(?:允许|可(?:以)?)(?:扩班|跨班|换班|扩到)', instructions)

    def expands(text):
        return (re.search(r'[2-9两二三四五六七八九]个(?:同年级)?班|其他班|另一个班|多个?班|扩班|换班|跨班', text)
                and not re.search(r'许可|同意|获批|不扩|禁止|不得|不跨|不换', text))

    assignments = [t['work'] + ' ' + t['output'] for t in tasks]
    outside = single and (expands(front['fallback']) or any(
        expands(s) and re.search(r'调查|招募|发放|抽样|扩班|换班', s) for s in assignments))
    midpoint = (re.search(r'秩相关|Spearman', draft, re.I) and re.search(r'按(?:档位顺序|等级)编码', draft)
                and not re.search(r'(?:指定|要求|必须|改用).{0,6}(?:组中值|中点)', instructions)
                and any(re.search(r'组中值.{0,24}(?:折算|换算)', s)
                        and not re.search(r'不用|不按|不取|避免|敏感性|稳健性', s) for s in assignments))
    if not outside and not midpoint:
        return
    fixed = re.search(r'禁止扩班|不得扩班|不允许扩班', instructions)
    if single and expands(front['fallback']):
        front['fallback'] = '先按本班实际回收数报告，样本不足时只列频数。' + (
            '' if fixed else '以下扩班办法须经许可后再采用。' + front['fallback'])
    scope = ('只调查本班。' if fixed else '只调查本班，扩班须先获许可。') if single else ''
    method = '秩相关按档位顺序编码，不把组中值当作实测值。' if midpoint else ''
    warnings.insert(0, '分工与方案冲突。' + scope + method)


def _study_checks(draft, params, conditions, brief=''):
    body = re.sub(r'[* \t]', '', draft)
    source = re.sub(r'[* \t]', '', brief)
    notes = []
    _rehearsal(body, source, notes)
    _calendar(body, source, notes)
    supplied = re.sub(r'[* \t]', '', conditions)
    combined = supplied + '\n' + body
    windows = re.search(r'(?:共|合计|覆盖|[需须]排|安排|=)([0-9]{1,3})个?(?:可能的|可用的?|观察)?(?:窗(?:口)?|时段|班次)', combined)
    limit = re.compile(r'每人(?:最多|不超过?|至多|≤)([0-9]{1,3})个?(?:观察)?(?:窗(?:口)?|时段|班次)')
    given = limit.search(supplied)
    cap = given or limit.search(body)
    if params['members'] and windows and cap:
        demand, supply = int(windows[1]), params['members'] * int(cap[1])
        if demand > supply:
            premise = f'按题面每人最多 {cap[1]} 个时段' if given else f'若采用草稿中每人最多 {cap[1]} 个时段的假设'
            confirm = '' if given else '请先确认个人上限。'
            notes.append(f"{premise}，{params['members']} 人至多覆盖 {supply} 个，距 {demand} 个还缺 "
                         f"{demand - supply} 个。{confirm}试记和正式观察分开计数。")
    if (re.search(r'停收[^\n。]{0,16}仍在', body) and re.search(r'(?:离场|收工)[^\n。]{0,16}仍在', body)
            and not re.search(r'停收.{0,10}(?:终止观察|判定为|不再跟踪)', supplied)):
        queue = re.search('排队|等待|等候', body) and re.search('开始服务|服务开始|上机|开始办理|开始使用', body)
        if queue:
            notes.append('停收后不再纳入新到者，已入组者跟到离场，每人只记一次。已知到达和开始服务的时刻，就能计算等待时长。'
                         '离场时服务未完，服务时长留空。放弃者单列，仍在排队者只记等待下限。')
        else:
            notes.append('停收新到者和结束观察有两个时点。先统一在途记录的最终判定时点，同一人只归一类，再算分母。')
    if re.search(r'剔除[^。\n]{0,10}时段记录', body) and re.search(r'剔除[^。\n]{0,10}时段[A-Z]/[A-Z]', body):
        notes.append('剔除整个时段与只剔除部分状态会改变分母。请先统一采集表和分析规则。')
    for label, formula in re.findall(r'(?:^|[，、；：\n])([\u4e00-\u9fff]{1,8}率)[（(=]([A-Z]/\([A-Z](?:\+[A-Z]){1,10}\))', body):
        notes.append(f'核对{label}的分母和纳入范围，方案中的算式为 {formula}。')
    return notes


def _missing_design(fields, required):
    def matches(field, index, name):
        value = field['name'] + ' ' + field['column']
        if index == 0:
            return re.search(r'(?:匿名|配对|受访者|问卷|被试)(?:编号|代码|ID)', value, re.I)
        return name[:-2] in value and (index == 3 or re.search('情景|情境|条件|分组|水平|档位', value))

    return [name for i, name in enumerate(required) if not any(matches(field, i, name) for field in fields)]


def _design_fields(draft, materials):
    """Propose paired observations only for an explicit, unambiguous design."""
    text = re.sub(r'[* \t]', '', draft)
    if (not re.search(r'(?:情景|情境|场景|析因)实验', text)
            or re.search(r'(?:取消|不做|不用|放弃|删除)(?:情景|情境|场景|析因)实验', text)):
        return []
    level = '[高低早晚大小长短强弱新旧]'
    factor = rf'([\u4e00-\u9fff]{{1,8}})({level}/{level})'
    factors = re.search(r'[（(]' + factor + '×' + factor + r'[）)]', text)
    outcome = re.search(r'(?:每个|每种|各)(?:情景|情境|场景|条件)(?:给|下的?|的)?([\u4e00-\u9fff]{2,9})(?:打分|评分)', text)
    if not factors or not outcome or not re.search('受访者|被试|参与者|每人', text):
        return []
    required = ['匿名编号', factors[1] + '条件', factors[3] + '条件', outcome[1] + '评分']
    units = ['同一人使用同一匿名编号', factors[2], factors[4], '每人每个所评情景单独一行，量表以问卷为准']
    surveys = [m for m in materials if m['kind'] == 'collect' and re.search('问卷|受访|实验|情景|情境|场景', m['name'])]
    if len(surveys) == 1 and len(surveys[0]['fields']) <= 156:
        fields = surveys[0]['fields']
        for name in _missing_design(fields, required):
            fields.append(dict(name=name, column='', unit=units[required.index(name)]))
    return required


def _handoff_checks(obj, materials, requirements, anchors, warnings):
    """Project typed review results into existing v2 fields. Never accept a verdict."""
    # Web packets already include these as open requirements. A native review
    # may arrive directly, including edits to the proposed collection form.
    date = r'(?:提交|展示)　' + _DATE.pattern + r'(?:（北京时间）)?'
    scores = r'评分　[\u4e00-\u9fff]{2,14} (?:100|[0-9]{1,2}) 分(?:、[\u4e00-\u9fff]{2,14} (?:100|[0-9]{1,2}) 分)*'
    talk = r'讲述 [0-9]{1,3} 分钟，答疑 [0-9]{1,3} 分钟'
    known = {r['rule'] for r in requirements}
    for fact in _items(obj.get('constraints'))[:10]:
        if (isinstance(fact, str) and fact not in known and len(requirements) < 120
                and re.fullmatch('|'.join([date, scores, talk]), fact, re.ASCII)):
            requirements.append(dict(rule=fact, fix='', status='open'))
            anchors.append(dict(quote='', proof=''))
            known.add(fact)
    design = _items(obj.get('design'))
    patterns = ['匿名编号', r'[\u4e00-\u9fff]{1,8}条件', r'[\u4e00-\u9fff]{1,8}条件', r'[\u4e00-\u9fff]{2,9}评分']
    if len(design) == 4 and all(isinstance(s, str) and re.fullmatch(p, s) for p, s in zip(patterns, design)):
        fields = [f for m in materials if m['kind'] == 'collect' for f in m['fields']]
        missing = _missing_design(fields, design)
        if missing:
            warnings.insert(0, '采集表需先补齐每个情景的' + '、'.join(missing) + '，再比较实验结果。')


def _assess(obj, params, brief='', draft='', *, direction='', verification_stop='', imported=False):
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
        if not isinstance(r, dict):
            continue
        item = _text(r, 'rule', 'fix')
        if not item['rule']:
            continue
        quote = _citation(question, r.get('quote')) if not imported else ''
        proof = _citation(answer, r.get('proof')) if not imported else ''
        if not imported and not proof and isinstance(r.get('proof'), str):
            parts = [s.strip() for s in re.split(r'。|；|\n|…{2,}', r['proof']) if s.strip()]
            if 1 < len(parts) <= 6:
                verified = [_citation(answer, s) for s in parts]
                if all(verified):
                    proof = ' …… '.join(verified)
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
    instructions = brief + '\n' + direction
    tasks = _schedule(_items(obj.get('tasks')), params, warnings, '' if _REFS['custom'].search(instructions) else draft)
    if not imported:
        _task_references(tasks, params['members'], instructions + '\n' + draft, materials)
    warnings.extend(_study_checks(draft, params, direction + '\n' + brief, brief))
    design = _design_fields(draft, materials)
    if len(tasks) > 1 and (params['members'] or 0) > 1 and all(len(t['people']) == params['members'] for t in tasks):
        warnings.append('分工都列了全组，请按任务说明确认每人交哪一份、交给谁。')
    def notice(s):
        if not re.search(r'[\u4e00-\u9fff]', s):
            return s
        return re.sub(r'\b[A-Za-z]+\b', lambda m: SPEC['noticeLabels'].get(m[0],m[0]), s, flags=re.ASCII)
    alerts = [notice(s) for s in map(_student, _items(obj.get('alerts'))) if s]
    if not imported and '[个人信息]' not in draft:
        alerts = [s for s in alerts if not ('[个人信息]' in s and '占位' in s)]
    if not imported and params['minutes'] == 0 and not re.search(r'(?:需|须|要求).{0,4}汇报|汇报.{0,4}\d+\s*分钟', brief):
        alerts = [s for s in alerts if not re.search(r'是否需要.{0,4}汇报|汇报时长.{0,8}(?:未定|待确认|未填)', s)]
    if not imported and len(_items(obj.get('alerts'))) > 40:
        warnings.append('只列前 40 条提醒，请对照首稿。')
        alerts = alerts[:40]
    result = _text(obj, 'title', 'first', 'pass', 'fallback')
    result['title'] = result['title'] or '课程作业'
    if not result['first'] or not result['pass']:
        warnings.append('先定好试做步骤和通过条件，再扩大工作量。')
    if not result['fallback']:
        warnings.append('缺少受阻时的备选，请确认是否需要向老师说明。')
    _check_items(materials, result, tasks, warnings)
    if not imported:
        _survey_limits(result, tasks, draft, instructions, warnings)
    conflict = _collection_conflict(draft, tasks, materials)
    if conflict:
        warnings.insert(0, conflict)
    if imported:
        _handoff_checks(obj, materials, requirements, anchors, warnings)
    else:
        gates = _cutoffs(verification_stop, result['pass'])
        if gates:
            extra = '正式样本另按核验计划检查覆盖条件（' + '、'.join(gates) + '）。试样通过后还要核对全量数据。'
            result['pass'] = '　'.join(filter(bool, [result['pass'], extra]))
        result.update(design=design, constraints=_submission(brief, draft))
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


def review(brief, draft, mode='auto', members=None, days=None, minutes=None, review_json=None, direction='',
           feedback='', stage='organize', verification_stop=''):
    """Build a direct conversation, prepare an optional checklist, or check submitted JSON locally."""
    params = _params(mode, members, days, minutes)
    if any(not isinstance(v, str) or len(v) > MAX_TEXT for v in (brief, draft, direction, feedback)):
        raise ValueError('作业说明和首稿请各控制在 64000 字内。')
    if not isinstance(verification_stop, str) or len(verification_stop) > 2048:
        raise ValueError('核验计划的覆盖条件请控制在 2048 字内。')
    if stage not in ('followup', 'organize'):
        raise ValueError('无法识别课程步骤。')
    original = draft
    brief, draft = _private_text(brief), _private_text(draft)
    brief, inherited = _separate(brief)
    direction = _private_text(direction) or inherited
    # Keep the user's availability separate from hints extracted from the brief.
    # Only the local schedule check / conversational follow-up needs inferred bounds.
    if ((review_json is not None or stage == 'followup') and None in (members, days, minutes)
            and (Path(__file__).parent / 'course-evidence.cjs').is_file()):
        import course_proof
        if course_proof.shutil.which('node'):
            hint=course_proof._call(dict(mode='conditions',brief=brief))
            params=_params(mode,**{k:params[k] if params[k] is not None else hint.get(k)
                                  for k in ('members','days','minutes')})
    if (not brief and not direction) or not draft:
        raise ValueError('请先提供脱敏的作业说明和独立完成的首稿。')
    if stage == 'followup':
        if review_json is not None or feedback or verification_stop:
            raise ValueError('复查首稿阶段只需提供题面、首稿和小组条件。')
        return _followup(brief, direction, original, params)
    if review_json is None:
        payload = dict(brief=brief, direction=direction, availability=dict(members=members,days=days,minutes=minutes), draft=draft)
        if feedback:
            payload['feedback'] = _private_text(feedback)
        return dict(system=SYSTEM, input=json.dumps(payload, ensure_ascii=False, separators=(',', ':')))
    # Preserve paragraph boundaries so an unrelated section cannot inflate the talk time.
    paragraphs = '\n'.join(scrub(line) for line in original.splitlines())
    return _assess(_decode(review_json), params, brief, paragraphs, direction=direction, verification_stop=verification_stop)


def author_note(value):
    """Retain explicitly supplied, non-executable reference notes outside all evidence."""
    if not isinstance(value,str) or not 0 < len(value) <= 6000:
        return ''
    import urllib.parse
    if re.search(r'[\x00-\x09\x0b-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]|(?:javascript|file|data|ftp|blob|mailto):|(?:^|\s)(?:[a-z]:[\\/]|\\\\)',value,re.I):
        return ''
    pattern=r'''https?://[^\s<>"“”‘’'（）【】《》，。；、！？]+'''
    links=re.findall(pattern,value,re.I)
    if len(links)>20:
        return ''
    for raw in links:
        try:
            url=urllib.parse.urlsplit(raw.rstrip('.,:;!'))
            hostname=url.hostname or ''
            if (len(raw)>1200 or not re.fullmatch(r'[a-z0-9.-]+\.[a-z]{2,32}',hostname,re.I)
                    or hostname.rsplit('.',1)[-1] in {'example','invalid','test','localhost','local','internal','onion','home','lan'}
                    or '?' in raw or url.username or url.password or url.port or '@' in raw or '\\' in raw
                    or url.fragment and not re.fullmatch(r'page=[1-9][0-9]{0,4}',url.fragment)):
                return ''
            path=urllib.parse.unquote(url.path,errors='strict')
            if (re.search(r'''[\x00-\x1f\\?&#@=<>"]|%[0-9a-f]{2}|(?:^|/)\.\.?(?:/|$)|(?:^|/)(?:share|private|personal|user|users|account|invite|auth|login|oauth|signin|register|reset|profile|session|token|secret|密钥)(?:/|$)|(?:^|/)[a-z0-9_-]{38,}(?=$|[./])''',path,re.I)
                    or re.search(r'(?:^|\D)(?:1[3-9]\d{9}|\d{17}[\dXx])(?:\D|$)',path)
                    or '[密钥]' in scrub(path)):
                return ''
        except (TypeError,ValueError,UnicodeError):
            return ''
    cleaned=re.sub(pattern,'',value,flags=re.I)
    if any(scrub(s)!=s.strip() for s in cleaned.splitlines()):
        return ''
    return value.strip()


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
    checked=_assess(plan, _params(**params), imported=True)
    if note:=author_note(plan.get('user_sources')):
        checked['user_sources']=note
        checked['warnings'].append('附带的出处和原值来自交接人，需核对原件。')
    return checked
